# Smart Multi-Zone Intrusion & Hazard Alert System

## What this is
A first-semester university project. A laser tripwire detects an intruder. The ESP32-S3 sounds a buzzer and
tells an ESP32-CAM to take a photo. A locally hosted MERN dashboard shows events and photos and alerts me.
Later additions: reed switch (door), PIR (motion), flame sensor, OLED status display.
Everything runs on my Windows laptop on my home WiFi. No cloud, no AWS.

## How to work with me
- I am an experienced software engineer and comfortable with the MERN stack. I am a beginner with hardware
  (ESP32, Arduino IDE). I want to learn the engineering behind each step, so when you make a design choice,
  explain it in 1-3 sentences. Don't over-explain MERN basics.
- Work in small steps. Finish and verify one step before starting the next. Prefer simple over clever.
- You cannot flash the boards. I upload firmware from Arduino IDE. When you change firmware, tell me exactly
  which file to upload to which board, and what Serial Monitor output proves it works.
- Ask before installing system software or running anything destructive.
- Keep this file's "Current state", "Commands" and "Roadmap" sections up to date as we make progress.

## Architecture (target)
```
 ESP32-S3 (laser tripwire, buzzer) --HTTP GET /trigger--> ESP32-CAM (takes photo)
      |                                                      |
      | POST /api/events                                     | POST /api/photos (raw JPEG)
      v                                                      v
              Node/Express server (laptop, port 5000)
                 |- MongoDB (local): events, photos, devices, users
                 |- uploads/ folder: JPEG files (never public)
                 |- Socket.IO: pushes live updates
                 |- Nodemailer: email alert (Gmail app password)
                 v
              React dashboard (phone or laptop on the same WiFi)
```
- The S3 -> CAM trigger stays direct (it works even if the laptop is off). The server is an observer that logs
  and alerts. Revisit later if I want the server to coordinate.
- Photo capture happens first, upload second (the intruder must be in frame).

## Current state (working today)
- S3 laser tripwire: LDR module on GPIO 2, laser on GPIO 11, active buzzer via 2SC945 transistor on GPIO 10.
  At startup it measures ambient light (laser off) and beam (laser on), sets the threshold halfway, and needs
  a gap of at least 300 ADC counts to arm. Three consecutive low readings trip the alarm. The alarm latches
  and the buzzer beeps until I type `r` in the Serial Monitor (re-calibrate and re-arm).
- On trip, the S3 sends `GET http://espcam.local/trigger?key=<TRIGGER_KEY>` to the camera.
- ESP32-CAM (AI-Thinker, sits on an MB programmer board): serves `/trigger`, captures a photo, then uploads
  it as base64 JSON to a Google Apps Script URL, which saves it to Drive and emails me. Cooldown 30 s.
- Firmware files: `laser_alarm_wifi.ino` (S3), `esp32cam_wifi_trigger.ino` (CAM). Both compile and work.
- To replace: the Apps Script upload. The CAM should POST the raw JPEG (`Content-Type: image/jpeg`) to
  `http://<laptop-ip>:5000/api/photos`. Plain HTTP on the LAN needs no TLS and no base64.
- Server (Phase 1 done, `server/`): Express + Mongoose on port 5000. `GET /api/health`, device endpoints
  `POST /api/heartbeat`, `/api/events`, `/api/photos` (shared `x-device-key`, deviceId allowlist, 60 req/min limit,
  1 MB JPEG cap). Photos go to `server/uploads/` and attach to the newest un-photographed `tripped` event within
  30 s. Tested with curl and `scripts/simulate-device.js`. Firmware is not yet pointed at it (Phase 2).
- Firmware sketches live in `firmware/<name>/<name>.ino`. They still contain real WiFi/keys, so `firmware/` is in
  `.git/info/exclude` (local-only ignore) until Phase 2 moves secrets to `secrets.h`; then remove that line.
- Deferred: reed switch (KY-025 on GPIO 4), flame sensor (the module was destroyed in testing; replace it), PIR, OLED.

## Hardware and toolchain
- ESP32-S3 N16R8 dev board: upload through the COM (CH343) USB port. Arduino IDE 2.3.x, board "ESP32S3 Dev Module",
  USB CDC On Boot Disabled, partition 16M Flash, PSRAM OPI, upload speed 115200.
- ESP32-CAM AI-Thinker + MB programmer (CH340). Board "AI Thinker ESP32-CAM", partition Huge APP.
  After an upload, press RESET or the camera may fail to initialise (error 0x105).
- Arduino-ESP32 core 2.0.17 (chosen for camera compatibility).
- Laser: KY-008-style module (S, unused middle pin, -). LDR: KY-018-style module (S, +, -).
- S3 pins to avoid: 0, 3, 45, 46 (boot), 35-37 (PSRAM). ADC2 pins do not work with WiFi; use ADC1 (GPIO 1-10).
- Laser is 5 mW class. Never aim it at eyes.

## Network facts and constraints
- Home router (PTCL) at 192.168.0.1, subnet 192.168.0.0/24. ESP32s need 2.4 GHz WiFi. The laptop must be on the
  same network, and its IP should be reserved in the router (DHCP reservation) so the boards can find it.
- The laptop is normally on SweetHome_5G (5 GHz, Windows profile "Public"), which the boards cannot join. For hardware
  tests the laptop moves to a 2.4 GHz network or hotspot, so its IP and network profile change. The server binds
  `0.0.0.0` and prints the current LAN URLs at startup; read the IP from there. Laptop IP in firmware: Phase 2.
  (Windows Mobile Hotspot usually gives the laptop 192.168.137.1.)
- Firewall: allow inbound TCP 5000 by port, not by program, on Private and Public profiles, `LocalSubnet` only, so it
  works on whichever network is joined (command in README). Cancel Windows' own "allow Node" popup.
- Telegram is blocked in Pakistan. Do not use it. Google services and Gmail work.
- The camera handles one job at a time: upload takes several seconds, and requests wait until it finishes.
- A weak USB supply or poor signal makes the camera's WiFi flaky (upload error -3, brownout resets).
- Photos are private home images. Never serve the uploads folder as public static files.

## Planned API
Device endpoints (header `x-device-key: <key from .env>`):
- `POST /api/events`   body `{ deviceId, sensor, type }` (type: tripped | armed | cleared)
- `POST /api/photos`   raw JPEG body, query `?deviceId=cam1`. Attach to the latest event within 30 s.
- `POST /api/heartbeat` body `{ deviceId, rssi, state }` every 30 s (for online/offline status)

Dashboard endpoints (JWT login, single admin user):
- `POST /api/auth/login`, `GET /api/events`, `GET /api/events/:id`, `GET /api/photos/:id/file`

Socket.IO events: `event:new`, `photo:new`, `device:status`.

## Data model (Mongoose)
- Event: sensor, type, deviceId, createdAt, photoId?
- Photo: eventId?, filename, size, createdAt
- Device: deviceId, lastSeen, rssi, state
- User: username, passwordHash

## Tech choices
Node LTS (JavaScript, ESM), Express, MongoDB Community running locally (127.0.0.1:27017) with Mongoose, Socket.IO,
React with Vite, Nodemailer. One repo with `server/`, `client/` and `firmware/`. In production Express serves the
built React app, so the whole thing is one port. Alerts: email, plus the dashboard open on a phone on the same WiFi.

## Conventions
- Secrets in `.env` (git-ignored) with a committed `.env.example`. Firmware secrets (WiFi, keys) go in
  `firmware/secrets.h` (git-ignored) with a committed `secrets.example.h`. Never put real keys in code or chat.
- Validate device payloads, cap upload size (about 1 MB), and rate-limit device endpoints.
- Add a `scripts/simulate-device.js` that posts a fake event and a test JPEG, so the server and dashboard can be
  tested without hardware.
- Commit after each working step with a clear message.

## Commands
Run from `server/` (first time: `npm install`, copy `.env.example` to `.env`, set a long random `DEVICE_KEY`):
- `npm run dev`: server with auto-restart (`node --watch --env-file=.env`)
- `npm start`: server without watch
- `npm run sim -- trip`: fake heartbeat + tripped event + photo. Others: `heartbeat`, `event <type>`, `photo [path]`
- Client dev / build: not created yet (Phase 3)

## Roadmap
- [x] Laser tripwire, buzzer, camera trigger, photo to Drive
- [x] Phase 1: server skeleton, MongoDB models, device endpoints, simulator, README
- [ ] Phase 2: firmware changes (CAM posts JPEG to server, S3 posts events and heartbeat)
- [ ] Phase 3: React dashboard (live status, event timeline with photo thumbnails)
- [ ] Phase 4: login, arm/disarm from dashboard (S3 gets a small HTTP command endpoint), email alerts
- [ ] Phase 5: reed switch, PIR, flame sensor, OLED
