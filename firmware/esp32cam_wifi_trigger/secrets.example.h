// Copy this file to secrets.h (git-ignored) and fill in your real values.
#pragma once
#define WIFI_SSID    "your-2.4GHz-wifi-name"
#define WIFI_PASS    "your-wifi-password"
#define TRIGGER_KEY  "long-random-string-same-as-in-the-S3-sketch"
#define SERVER_HOST  "192.168.137.1"    // laptop IP: CHANGE after every network switch (see CLAUDE.md)
#define SERVER_PORT  5000
#define DEVICE_KEY   "same-as-DEVICE_KEY-in-server/.env"
// Old Apps Script upload; removed once the CAM posts to the server (step c).
#define SCRIPT_URL   "https://script.google.com/macros/s/PLACEHOLDER/exec"
#define SECRET       "same-as-in-Code.gs"
