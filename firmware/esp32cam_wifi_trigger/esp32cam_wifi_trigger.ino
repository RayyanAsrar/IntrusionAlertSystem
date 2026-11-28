/*
  ESP32-CAM: waits for an HTTP request from the ESP32-S3, takes a photo immediately,
  then POSTs the raw JPEG to the server (http://SERVER_HOST:SERVER_PORT/api/photos).
  The server decides about Drive/email; the camera uploads to ONE place only.
  Board: AI Thinker ESP32-CAM, Partition: Huge APP
  Trigger address:  http://espcam.local/trigger?key=TRIGGER_KEY   (or http://<CAM IP>/trigger?key=...)
  Test without the S3: open that address in a browser on the same WiFi, or type 'p' in the Serial Monitor.
*/

#include <WiFi.h>
#include <HTTPClient.h>
#include <WebServer.h>
#include <ESPmDNS.h>
#include "esp_camera.h"

#include "secrets.h"   // WiFi, keys, server address: copy secrets.example.h to secrets.h

const unsigned long COOLDOWN_MS = 30000;       // at most one photo+email per 30 s

// AI-Thinker camera pins
#define PWDN_GPIO_NUM     32
#define RESET_GPIO_NUM    -1
#define XCLK_GPIO_NUM      0
#define SIOD_GPIO_NUM     26
#define SIOC_GPIO_NUM     27
#define Y9_GPIO_NUM       35
#define Y8_GPIO_NUM       34
#define Y7_GPIO_NUM       39
#define Y6_GPIO_NUM       36
#define Y5_GPIO_NUM       21
#define Y4_GPIO_NUM       19
#define Y3_GPIO_NUM       18
#define Y2_GPIO_NUM        5
#define VSYNC_GPIO_NUM    25
#define HREF_GPIO_NUM     23
#define PCLK_GPIO_NUM     22

WebServer server(80);
volatile bool triggerRequested = false;
bool camReady = false;
unsigned long lastShot = 0;
bool hasShot = false;
const unsigned long HEARTBEAT_MS = 30000;   // tell the server we are alive every 30 s
unsigned long lastHeartbeat = 0;

bool initCamera() {
  camera_config_t config = {};
  config.ledc_channel = LEDC_CHANNEL_0;
  config.ledc_timer   = LEDC_TIMER_0;
  config.pin_d0 = Y2_GPIO_NUM;  config.pin_d1 = Y3_GPIO_NUM;
  config.pin_d2 = Y4_GPIO_NUM;  config.pin_d3 = Y5_GPIO_NUM;
  config.pin_d4 = Y6_GPIO_NUM;  config.pin_d5 = Y7_GPIO_NUM;
  config.pin_d6 = Y8_GPIO_NUM;  config.pin_d7 = Y9_GPIO_NUM;
  config.pin_xclk  = XCLK_GPIO_NUM;
  config.pin_pclk  = PCLK_GPIO_NUM;
  config.pin_vsync = VSYNC_GPIO_NUM;
  config.pin_href  = HREF_GPIO_NUM;
  config.pin_sccb_sda = SIOD_GPIO_NUM;
  config.pin_sccb_scl = SIOC_GPIO_NUM;
  config.pin_pwdn  = PWDN_GPIO_NUM;
  config.pin_reset = RESET_GPIO_NUM;
  config.xclk_freq_hz = 20000000;
  config.pixel_format = PIXFORMAT_JPEG;
  config.grab_mode    = CAMERA_GRAB_LATEST;
  config.fb_location  = CAMERA_FB_IN_PSRAM;
  config.frame_size   = FRAMESIZE_SVGA;   // 800x600 keeps uploads small and fast
  config.jpeg_quality = 12;               // 0-63, lower = better quality
  config.fb_count     = 1;

  esp_err_t err = esp_camera_init(&config);
  if (err != ESP_OK) {
    Serial.printf("Camera init failed: 0x%x (press RESET and try again)\n", err);
    return false;
  }
  return true;
}

bool ensureWifi() {
  if (WiFi.status() == WL_CONNECTED) return true;
  Serial.println("WiFi lost, reconnecting...");
  WiFi.disconnect();
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  unsigned long t = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - t < 10000) delay(250);
  return WiFi.status() == WL_CONNECTED;
}

// Takes the photo FIRST (so the intruder is in frame), then uploads it.
// reason tells the server why: "trigger" (S3 fired us), "boot" (startup test) or "manual" (serial 'p').
// Only "trigger" photos can raise the alarm email; the server decides about Drive and email.
bool sendPhoto(const char* reason) {
  // Throw away one buffered frame so the picture is current, then take the real one
  camera_fb_t* fb = esp_camera_fb_get();
  if (fb) esp_camera_fb_return(fb);
  fb = esp_camera_fb_get();
  if (!fb) { Serial.println("Capture failed"); return false; }
  Serial.printf("JPEG %u bytes\n", (unsigned)fb->len);

  if (!ensureWifi()) {
    Serial.println("No WiFi, photo not sent");
    esp_camera_fb_return(fb);
    return false;
  }

  // Plain HTTP on the LAN: the JPEG bytes in the frame buffer go out as they are (no copy, no base64, no TLS).
  WiFiClient client;
  HTTPClient http;
  String path = String("/api/photos?deviceId=cam1&reason=") + reason;
  http.begin(client, SERVER_HOST, SERVER_PORT, path);
  http.addHeader("Content-Type", "image/jpeg");
  http.addHeader("x-device-key", DEVICE_KEY);
  http.setConnectTimeout(5000);
  http.setTimeout(10000);

  int code = http.POST(fb->buf, fb->len);
  Serial.printf("HTTP status: %d\n", code);
  http.end();
  esp_camera_fb_return(fb);
  return code == 201;
}

// Lets the dashboard show the camera as online/offline. A failure here is only logged.
void sendHeartbeat() {
  if (WiFi.status() != WL_CONNECTED) return;
  WiFiClient client;
  HTTPClient http;
  http.begin(client, SERVER_HOST, SERVER_PORT, "/api/heartbeat");
  http.addHeader("Content-Type", "application/json");
  http.addHeader("x-device-key", DEVICE_KEY);
  http.setConnectTimeout(2000);
  http.setTimeout(3000);
  String body = String("{\"deviceId\":\"cam1\",\"rssi\":") + (int)WiFi.RSSI() + ",\"state\":\"ready\"}";
  Serial.printf("Heartbeat HTTP status: %d\n", http.POST(body));
  http.end();
}

// The S3 calls this address. We only set a flag and answer straight away;
// the photo is taken in loop().
void handleTrigger() {
  if (server.arg("key") != TRIGGER_KEY) {
    server.send(401, "text/plain", "unauthorized");
    return;
  }
  triggerRequested = true;
  server.send(200, "text/plain", "OK");
}

void setup() {
  Serial.begin(115200);
  delay(500);
  camReady = initCamera();
  if (!camReady) return;

  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  Serial.print("Connecting to WiFi");
  while (WiFi.status() != WL_CONNECTED) { Serial.print("."); delay(500); }
  WiFi.setSleep(false);                       // answer incoming requests quickly
  Serial.print("\nIP: "); Serial.println(WiFi.localIP());

  if (MDNS.begin("espcam")) Serial.println("Name: espcam.local");

  server.on("/", []() { server.send(200, "text/plain", "espcam alive"); });
  server.on("/trigger", handleTrigger);
  server.begin();

  Serial.println(sendPhoto("boot") ? "Boot test uploaded" : "Boot test failed");
  sendHeartbeat();
  lastHeartbeat = millis();
  Serial.println("Ready. Waiting for a trigger request (or type 'p' + Enter).");
}

void loop() {
  if (!camReady) { delay(1000); return; }
  server.handleClient();

  if (triggerRequested) {
    triggerRequested = false;
    bool cooledDown = !hasShot || (millis() - lastShot > COOLDOWN_MS);
    if (cooledDown) {
      Serial.println("Trigger received -> taking photo");
      bool ok = sendPhoto("trigger");
      Serial.println(ok ? "Uploaded" : "Upload failed");
      hasShot = true;
      lastShot = millis();
    } else {
      Serial.println("Trigger ignored (cooldown)");
    }
  }

  // Skip while a trigger is waiting: the photo comes first, the heartbeat can wait a loop.
  if (!triggerRequested && millis() - lastHeartbeat > HEARTBEAT_MS) {
    lastHeartbeat = millis();
    sendHeartbeat();
  }

  if (Serial.available() && Serial.read() == 'p') {
    Serial.println(sendPhoto("manual") ? "Uploaded" : "Upload failed");
  }
  delay(5);
}