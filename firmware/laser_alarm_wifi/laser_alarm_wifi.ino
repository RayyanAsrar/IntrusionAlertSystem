// ESP32-S3 laser tripwire + active buzzer + WiFi trigger for the ESP32-CAM
// Laser S -> GPIO 11 | LDR S -> GPIO 2 | buzzer via 2SC945 on GPIO 10
// No wire to the camera: when the beam breaks, this board sends an HTTP request to it.
// Serial Monitor at 115200. Type 'r' + Enter to re-calibrate and re-arm.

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
bool armed = false;
bool alarmOn = false;
unsigned long lastPrint = 0;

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

void calibrate() {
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
}

void loop() {
  if (Serial.available()) {
    char c = Serial.read();
    if (c == 'r') calibrate();
  }

  int v = readAvg();

  if (armed) {
    lowCount = (v < threshold) ? lowCount + 1 : 0;   // debounce: need several low readings in a row
    if (!alarmOn && lowCount >= TRIP_COUNT) {
      alarmOn = true;
      Serial.println("INTRUDER: beam broken!");
      digitalWrite(BUZZER_PIN, HIGH);                // start the buzzer before the network call
      triggerCamera();
    }
  }

  // Latched alarm: beeps twice a second until you re-arm with 'r'
  digitalWrite(BUZZER_PIN, (alarmOn && ((millis() / 250) % 2 == 0)) ? HIGH : LOW);

  if (millis() - lastPrint > 200) {
    lastPrint = millis();
    Serial.printf("value=%4d  threshold=%4d  %s\n", v, threshold,
                  alarmOn ? "ALARM" : (armed ? "armed" : "not armed"));
  }
  delay(5);
}