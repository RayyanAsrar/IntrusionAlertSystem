// ESP32-S3 laser tripwire + active buzzer + WiFi trigger for the ESP32-CAM
// Laser S -> GPIO 11 | LDR S -> GPIO 2 | buzzer via 2SC945 on GPIO 10
// No wire to the camera: when the beam breaks, this board sends an HTTP request to it.
// Serial Monitor at 115200. Type 'r' + Enter to re-calibrate and re-arm.
// Arm/disarm comes from the dashboard: a background task (core 0) polls the server every 3 s and the reply says
// "armed" or "disarmed". loop() (core 1) is the only code that touches the laser, buzzer and calibration.

#include <WiFi.h>
#include <ESPmDNS.h>
#include <HTTPClient.h>

#include "secrets.h"   // WiFi, keys, server address: copy secrets.example.h to secrets.h

const int LASER_PIN  = 11;
const int LDR_PIN    = 2;
const int BUZZER_PIN = 10;

const int MIN_GAP    = 300;   // beam must read at least this much above ambient (0-4095 scale)
const int TRIP_COUNT = 3;     // consecutive low readings needed to trip

int threshold = 0;
int lowCount = 0;
// volatile: read by the server-polling task on the other core. Only loop() ever writes these.
volatile bool armed = false;
volatile bool alarmOn = false;
volatile bool disarmed = false;      // true = the dashboard disarmed us: laser off, beam ignored, no alarms
unsigned long lastPrint = 0;

const unsigned long POLL_MS = 3000;            // ask the server for the desired state every 3 s
const unsigned long SAFE_REARM_MS = 30000;     // disarmed and no server reply for this long -> arm again (safe default)

// Shared with the polling task. The task only writes these; loop() reacts to them.
volatile uint8_t serverDesired = 0;            // 0 = unknown, 1 = armed, 2 = disarmed (last valid server reply)
volatile unsigned long lastReplyMs = 0;        // millis() of the last valid server reply
volatile uint32_t resetSeq = 1;                // bumped by loop() on boot / 'r' / safe re-arm: tells the server to forget 'disarmed'


IPAddress camIP;
bool camKnown = false;

int readAvg() {
  long sum = 0;
  for (int i = 0; i < 8; i++) { sum += analogRead(LDR_PIN); delay(1); }
  return sum / 8;
}

void connectWifi() {
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  Serial.print("Connecting to WiFi");
  unsigned long t = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - t < 15000) { Serial.print("."); delay(500); }
  if (WiFi.status() == WL_CONNECTED) {
    Serial.print("\nWiFi connected, IP: "); Serial.println(WiFi.localIP());
    MDNS.begin("s3alarm");
  } else {
    Serial.println("\nWiFi not connected. The alarm still works, but the camera will not be triggered.");
  }
}

bool findCamera() {
  if (strlen(CAM_IP_MANUAL) > 0) {
    camIP.fromString(CAM_IP_MANUAL);
    return true;
  }
  IPAddress ip = MDNS.queryHost("espcam", 1500);
  if ((uint32_t)ip == 0) return false;
  camIP = ip;
  return true;
}

void triggerCamera() {
  if (WiFi.status() != WL_CONNECTED) { Serial.println("No WiFi: camera not triggered"); return; }
  if (!camKnown) {
    if (!findCamera()) { Serial.println("Camera not found (is it powered and on the same WiFi?)"); return; }
    camKnown = true;
    Serial.print("Camera at "); Serial.println(camIP);
  }
  HTTPClient http;
  String url = "http://" + camIP.toString() + "/trigger?key=" + TRIGGER_KEY;
  http.setConnectTimeout(1000);
  http.setTimeout(1500);
  http.begin(url);
  int code = http.GET();
  Serial.printf("Camera trigger HTTP status: %d\n", code);
  http.end();
  if (code != 200) camKnown = false;     // look for the camera again next time
}

// ---- Reporting to the server. The server is only an observer: the alarm and the camera trigger must
// work even if it is down, so every call has short timeouts and a failure is just logged.
int postJson(const char* path, const String& body, String* reply) {
  if (WiFi.status() != WL_CONNECTED) return -1;
  WiFiClient client;
  HTTPClient http;
  http.begin(client, SERVER_HOST, SERVER_PORT, path);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("x-device-key", DEVICE_KEY);
  http.setConnectTimeout(1000);
  http.setTimeout(1500);
  int code = http.POST(body);
  if (reply && code > 0) *reply = http.getString();
  http.end();
  return code;
}

void postEvent(const char* type) {
  String body = String("{\"deviceId\":\"s3\",\"sensor\":\"laser\",\"type\":\"") + type + "\"}";
  Serial.printf("Event %s HTTP status: %d\n", type, postJson("/api/events", body, nullptr));
}

const char* stateName() {
  return alarmOn ? "alarm" : (disarmed ? "disarmed" : (armed ? "armed" : "not armed"));
}

// Runs on core 0, so a slow or dead server can never stall the tripwire in loop(). Each poll reports our real state
// and the reply carries the dashboard's wish. reset:true is repeated until a reply confirms it, so a lost message
// can't leave the server thinking we are still disarmed after a reboot.
void serverTask(void*) {
  uint32_t ackedSeq = 0;
  bool linkUp = false;
  for (;;) {
    vTaskDelay(POLL_MS / portTICK_PERIOD_MS);
    uint32_t seq = resetSeq;
    String body = String("{\"deviceId\":\"s3\",\"rssi\":") + (int)WiFi.RSSI() + ",\"state\":\"" + stateName() + "\"";
    if (seq != ackedSeq) body += ",\"reset\":true";
    body += "}";
    String reply;
    int code = postJson("/api/heartbeat", body, &reply);
    bool gotDesired = (code == 200) && (reply.indexOf("\"desired\":\"") >= 0);
    if (gotDesired && seq == resetSeq) {       // a reply to a request sent before a newer reset is stale: ignore it
      ackedSeq = seq;
      serverDesired = (reply.indexOf("\"desired\":\"disarmed\"") >= 0) ? 2 : 1;
      lastReplyMs = millis();
      if (!linkUp) { linkUp = true; Serial.printf("Server link OK (desired: %s)\n", serverDesired == 2 ? "disarmed" : "armed"); }
    } else if (!gotDesired && linkUp) {
      linkUp = false;
      Serial.printf("Server link lost (HTTP %d). The alarm keeps working.\n", code);
    }
  }
}

void calibrate() {
  disarmed = false;
  alarmOn = false;
  lowCount = 0;
  digitalWrite(BUZZER_PIN, LOW);

  digitalWrite(LASER_PIN, LOW);      // measure room light only
  delay(600);
  int ambient = readAvg();

  digitalWrite(LASER_PIN, HIGH);     // measure with the laser on the LDR
  delay(600);
  int beam = readAvg();

  threshold = (ambient + beam) / 2;  // trip point halfway between the two
  Serial.printf("Ambient=%d  Beam=%d  Threshold=%d\n", ambient, beam, threshold);

  if (beam - ambient < MIN_GAP) {
    armed = false;
    Serial.println("WARNING: beam not detected. Aim the laser at the LDR, shade the LDR from room light, then type r.");
  } else {
    armed = true;
    Serial.println("Armed. Break the beam to test.");
    postEvent("armed");
  }
}

void setup() {
  Serial.begin(115200);
  analogReadResolution(12);          // 0..4095
  pinMode(LASER_PIN, OUTPUT);
  pinMode(BUZZER_PIN, OUTPUT);
  digitalWrite(BUZZER_PIN, LOW);
  delay(1000);
  Serial.println("Laser tripwire starting...");
  connectWifi();                     // connect first so calibration includes WiFi's effect on readings
  calibrate();
  lastReplyMs = millis();
  xTaskCreatePinnedToCore(serverTask, "server", 8192, NULL, 1, NULL, 0);   // core 0: network polling
}

void doDisarm() {
  Serial.println("Dashboard: DISARM (laser off, beam ignored)");
  disarmed = true;
  armed = false;
  alarmOn = false;
  lowCount = 0;
  digitalWrite(LASER_PIN, LOW);
  digitalWrite(BUZZER_PIN, LOW);
  postEvent("disarmed");
}

// Re-arming always re-calibrates: the laser was off, and the room light may have changed.
void doArm() {
  Serial.println("Dashboard: ARM -> re-calibrating");
  calibrate();
}

// Reboot-equivalent: from now on tell the server to forget 'disarmed'.
void armAndTellServer() {
  serverDesired = 0;
  resetSeq = resetSeq + 1;
  calibrate();
}

void loop() {
  if (Serial.available()) {
    char c = Serial.read();
    if (c == 'r') armAndTellServer();
  }

  // Dashboard commands (level-triggered: we compare the wish with what we are doing, so a missed poll costs nothing)
  uint8_t want = serverDesired;
  if (want == 2 && !disarmed) doDisarm();
  else if (want == 1 && disarmed) doArm();

  // Safe default: disarmed but the server has been silent for 30 s -> arm again, without waiting for it.
  if (disarmed && millis() - lastReplyMs > SAFE_REARM_MS) {
    Serial.println("No server reply for 30 s while disarmed -> re-arming");
    armAndTellServer();
  }

  int v = disarmed ? 0 : readAvg();

  if (armed) {
    lowCount = (v < threshold) ? lowCount + 1 : 0;   // debounce: need several low readings in a row
    if (!alarmOn && lowCount >= TRIP_COUNT) {
      alarmOn = true;
      Serial.println("INTRUDER: beam broken!");
      digitalWrite(BUZZER_PIN, HIGH);                // start the buzzer before the network call
      triggerCamera();                               // camera first: the intruder must be in frame
      postEvent("tripped");                          // then tell the server (the server pairs it with the photo)
    }
  }

  // Latched alarm: beeps twice a second until you disarm from the dashboard or re-arm with 'r'
  digitalWrite(BUZZER_PIN, (alarmOn && ((millis() / 250) % 2 == 0)) ? HIGH : LOW);

  if (millis() - lastPrint > 200) {
    lastPrint = millis();
    Serial.printf("value=%4d  threshold=%4d  %s\n", v, threshold,
                  alarmOn ? "ALARM" : stateName());
  }
  delay(5);
}