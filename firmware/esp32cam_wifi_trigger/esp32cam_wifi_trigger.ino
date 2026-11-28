/*
  ESP32-CAM: waits for an HTTP request from the ESP32-S3, takes a photo immediately,
  then uploads it to Google Drive (+ email) through your Apps Script.
  Board: AI Thinker ESP32-CAM, Partition: Huge APP
  Trigger address:  http://espcam.local/trigger?key=TRIGGER_KEY   (or http://<CAM IP>/trigger?key=...)
  Test without the S3: open that address in a browser on the same WiFi, or type 'p' in the Serial Monitor.
*/

#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <WebServer.h>
#include <ESPmDNS.h>
#include "esp_camera.h"
#include "mbedtls/base64.h"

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

// Takes the photo FIRST (so the intruder is in frame), then uploads it
bool sendPhoto(const char* sensor, bool notify) {
  // Throw away one buffered frame so the picture is current, then take the real one
  camera_fb_t* fb = esp_camera_fb_get();
  if (fb) esp_camera_fb_return(fb);
  fb = esp_camera_fb_get();
  if (!fb) { Serial.println("Capture failed"); return false; }

  String prefix = String("{\"key\":\"") + SECRET + "\",\"sensor\":\"" + sensor +
                  "\",\"notify\":" + (notify ? "true" : "false") + ",\"image\":\"";
  const char* suffix = "\"}";

  size_t b64Max = 4 * ((fb->len + 2) / 3) + 1;
  size_t total  = prefix.length() + b64Max + strlen(suffix) + 1;
  char* body = (char*)ps_malloc(total);
  if (!body) { Serial.println("Out of memory"); esp_camera_fb_return(fb); return false; }

  memcpy(body, prefix.c_str(), prefix.length());
  size_t b64Len = 0;
  mbedtls_base64_encode((unsigned char*)body + prefix.length(), b64Max, &b64Len,
                        fb->buf, fb->len);
  memcpy(body + prefix.length() + b64Len, suffix, strlen(suffix));
  size_t bodyLen = prefix.length() + b64Len + strlen(suffix);
  Serial.printf("JPEG %u bytes, body %u bytes\n", (unsigned)fb->len, (unsigned)bodyLen);
  esp_camera_fb_return(fb);

  if (!ensureWifi()) { Serial.println("No WiFi, photo not sent"); free(body); return false; }

  WiFiClientSecure client;
  client.setInsecure();   // skips certificate check: fine for learning
  HTTPClient http;
  http.begin(client, SCRIPT_URL);
  http.addHeader("Content-Type", "application/json");
  http.setTimeout(30000);
  // Apps Script replies with a redirect after it has already run the code,
  // so we do not follow it and treat 302 as success.
  http.setFollowRedirects(HTTPC_DISABLE_FOLLOW_REDIRECTS);

  int code = http.POST((uint8_t*)body, bodyLen);
  Serial.printf("HTTP status: %d\n", code);
  http.end();
  free(body);
  return (code == 200 || code == 302);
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

  Serial.println(sendPhoto("boot-test", false) ? "Boot test uploaded" : "Boot test failed");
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
      bool ok = sendPhoto("laser", true);
      Serial.println(ok ? "Uploaded" : "Upload failed");
      hasShot = true;
      lastShot = millis();
    } else {
      Serial.println("Trigger ignored (cooldown)");
    }
  }

  if (Serial.available() && Serial.read() == 'p') {
    Serial.println(sendPhoto("manual", true) ? "Uploaded" : "Upload failed");
  }
  delay(5);
}