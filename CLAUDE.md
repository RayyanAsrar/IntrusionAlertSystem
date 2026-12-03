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
- On trip, the S3 starts the buzzer, sends `GET http://espcam.local/trigger?key=<TRIGGER_KEY>` to the camera, then
  POSTs a `tripped` event to the server. It also POSTs `armed` after each successful calibration, `disarmed` when the
  dashboard disarms it, and polls `POST /api/heartbeat` every 3 s from a FreeRTOS task on core 0 (`rssi`, state
  `armed|alarm|not armed|disarmed`, `reset:true` after boot/`r`/safe re-arm until acknowledged). The reply carries
  `desired: armed|disarmed`; `loop()` (core 1) alone drives laser/buzzer/calibration and acts on it. Disarmed = laser
  off, buzzer off, beam ignored; Arm = re-calibrate. Disarmed with no server reply for 30 s -> re-arms itself. Boot is
  always armed. Server calls use short timeouts (1 s connect, 1.5 s total). Phase 4 S3 firmware reported working on the real board.
- ESP32-CAM (AI-Thinker, sits on an MB programmer board): serves `/trigger` (replies at once; the photo is taken in
  `loop()`), captures first, then POSTs the raw JPEG to `http://SERVER_HOST:5000/api/photos?deviceId=cam1&reason=...`
  (`trigger`, `boot` at startup, `manual` on Serial `p`). Heartbeat every 30 s. Cooldown 30 s. The camera uploads to
  the server only; it no longer talks to Apps Script.
- Alert pipeline (`server/src/services/alerts.js`), 5 s after replying to the camera, fire-and-forget: (1) alarm rule:
  the photo's `reason` is `trigger` OR it is linked to a `tripped` event, so one lost S3 event POST can't suppress the
  alert; (2) rate limit 25 s gap / 50 per 24 h, counted from `photos.email.at`; (3) Nodemailer email with the JPEG
  attached and a dashboard link (`photo.email.status`); (4) Drive copy via the Apps Script with `notify:false`, or
  `notify:true` only if the server email failed/isn't configured (then the Apps Script emails, as before). A limited
  alert sends neither. Gmail creds, Apps Script URL and secret live in `server/.env`, not in firmware.
- Local object detection (`server/src/services/recognizer.js`, `recognition.js`): after replying to the camera, every
  photo is analysed on the laptop (Transformers.js + ONNX Runtime, CPU) and the result saved on `photo.recognition`
  and pushed as Socket.IO `photo:recognized`. The model runs in a `worker_thread` because inference blocks its thread
  (measured up to 6 s). Input is shrunk to 480 px short side (~1.7 s per photo with DETR-ResNet-50, the default;
  YOLOS-tiny is selectable). One photo at a time. Photos never leave the laptop. If recognition is done when the alert
  email is sent, the subject and body name what was seen (score >= 0.5); the email never waits for it. The dashboard shows
  label badges / "Analyzing…" per row, boxes on the photo dialog and an Analyze button. A Test recognition page (`#/test`, hash routing, header links) analyses any picture without saving it
  (the browser redraws it as a JPEG, max 1600 px, first). A Model page (`#/models`) switches between the registered models; the choice survives restarts. Checked in
  headless Edge.
  Reported working with the real boards (checklist: README "Testing with
  the boards").
- The alarm and camera trigger work with the laptop/server off. The S3 and CAM log a failed status and carry on.
- Phase 2 verified on the real boards (all checks, including server-off and lost-event tests).
- Server (`server/`): Express + Mongoose on port 5000. `GET /api/health`, device endpoints `POST /api/heartbeat`,
  `/api/events`, `/api/photos` (shared `x-device-key`, deviceId allowlist, 60 req/min limit, 1 MB JPEG cap). Photos go
  to `server/uploads/`. Photos and `tripped` events pair in either order (photo claims an event from the last 10 s;
  event claims a `trigger` photo from the last 10 s).
- Phase 3 dashboard (`client/`: Vite + React + Tailwind + shadcn/ui, black + glowing-white theme with glass cards
  (`.surface`, `.glow*`, `.bg-app` in `index.css`), Geist fonts bundled via Fontsource (no CDN, works offline), `motion`
  for small animations, two columns on desktop, mobile-first; red/green only for alarm/online): one admin user
  (scrypt hash, created with `npm run create-admin`), JWT in an httpOnly SameSite=Strict `session` cookie (not `Secure`:
  the LAN is HTTP). The cookie guards the REST read routes, the photo file route and the Socket.IO handshake. Device
  routes use `x-device-key` per route (rate limit, then auth), not per router. Online/offline is decided by the server
  (no heartbeat for 75 s); a 5 s watcher emits `device:status` when a board goes offline. Express serves `client/dist`
  with an SPA fallback (never `uploads/`); the photo route sends `Cache-Control: private, no-cache` so a signed-out
  browser can't reuse a cached photo. Needs `JWT_SECRET` (32+ chars) in `server/.env`; the server refuses to start without it.
- Firmware sketches live in `firmware/<name>/<name>.ino` and are tracked in git. Real values live only in each
  sketch folder's git-ignored `secrets.h` (template: `secrets.example.h`).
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
  `0.0.0.0` and prints the current LAN URLs at startup; read the IP from there.
  (Windows Mobile Hotspot usually gives the laptop 192.168.137.1.)
- The ESP32 boards only support 2.4 GHz. The server address goes in `SERVER_HOST` (raw IP) in each sketch's
  `firmware/<sketch>/secrets.h` so it is one line to change per network.
- **After EVERY network switch (laptop moves to a different WiFi/hotspot):**
  1. Read the new LAN IP from the server's startup log.
  2. Update `SERVER_HOST` in both `secrets.h` files and re-upload both sketches.
  3. Re-run the phone check: open `http://<ip>:5000/api/health` on the phone (same WiFi).
  4. Re-run the firewall check: the TCP 5000 rule must cover the new network profile (Private/Public, LocalSubnet).
- Firewall: allow inbound TCP 5000 by port, not by program, on Private and Public profiles, `LocalSubnet` only, so it
  works on whichever network is joined (command in README). Cancel Windows' own "allow Node" popup.
- Telegram is blocked in Pakistan. Do not use it. Google services and Gmail work.
- The camera handles one job at a time: upload takes several seconds, and requests wait until it finishes.
- A weak USB supply or poor signal makes the camera's WiFi flaky (upload error -3, brownout resets).
- Photos are private home images. Never serve the uploads folder as public static files.

## Planned API
Device endpoints (header `x-device-key: <key from .env>`):
- `POST /api/events`   body `{ deviceId, sensor, type }` (type: tripped | armed | disarmed | cleared)
- `POST /api/photos`   raw JPEG body, query `?deviceId=cam1&reason=trigger|boot|manual` (default `trigger`).
  Pairs with a `tripped` event in either order: a photo claims the newest unphotographed event from the last 10 s (30 s mis-paired after the CAM's cooldown);
  a `tripped` event claims the newest unpaired `trigger` photo from the last 10 s. Only `trigger` photos pair.
- `POST /api/heartbeat` body `{ deviceId, rssi, state, reset? }` (CAM every 30 s, S3 every 3 s). Reply `{ ok, lastSeen, desired }`;
  `reset:true` sets `desired` back to `armed`. Online: S3 within 15 s, CAM within 75 s.

Dashboard endpoints (JWT cookie, single admin user; implemented):
- `POST /api/auth/login` (10 tries / 15 min / IP), `POST /api/auth/logout`, `GET /api/auth/me`
- `GET /api/devices` (every configured device, `online` decided by the server, `serverTime`)
- `GET /api/timeline?limit&before` (events + unpaired photos, newest first, cursor paging; ids only, never filenames)
- `PUT /api/alarm` body `{ desired: armed|disarmed }` (JSON only; 409 when disarming an offline S3)
- `GET /api/photos/:id/file` (filename comes from the DB, never from the client)

- `POST /api/recognize/test` raw JPEG/PNG body (2 MB, 20/min), not stored, returns the detections
- `POST /api/photos/:id/recognize` (re-)analyse a stored photo (202; result over Socket.IO)
- `GET /api/models`, `PUT /api/models/selected` body `{ id }`

Socket.IO events (same port, same cookie; the payloads have the same shape as the timeline items): `event:new`,
`photo:new`, `device:status`.
`photo:recognized` `{ photoId, eventId, recognition }`. Timeline items also carry `recognition`.

## Data model (Mongoose)
- Event: sensor, type, deviceId, createdAt, photoId?
- Photo: eventId?, filename, size, createdAt, recognition (status pending|done|failed, objects {label, score, box
  x/y/w/h as 0-1 fractions}, labels with score >= 0.5, width, height, model, ms, error)
- Setting: key, value (selected recognition model)
- Device: deviceId, lastSeen, rssi, state, desired (armed|disarmed)
- User: username, passwordHash

## Tech choices
Node LTS (JavaScript, ESM), Express, MongoDB Community running locally (127.0.0.1:27017) with Mongoose, Socket.IO,
React with Vite, Nodemailer. One repo with `server/`, `client/` and `firmware/`. In production Express serves the
built React app, so the whole thing is one port. Alerts: email, plus the dashboard open on a phone on the same WiFi.

## Conventions
- Secrets in `.env` (git-ignored) with a committed `.env.example`. Firmware secrets (WiFi, keys) go in
  `firmware/<sketch>/secrets.h` (git-ignored, one per sketch) with a committed `secrets.example.h`. Never put real keys in code or chat.
- Validate device payloads, cap upload size (about 1 MB), and rate-limit device endpoints.
- Add a `scripts/simulate-device.js` that posts a fake event and a test JPEG, so the server and dashboard can be
  tested without hardware.
- Commit after each working step with a clear message.

## Commands
Run from `server/` (first time: `npm install`, copy `.env.example` to `.env`, set a long random `DEVICE_KEY`):
- `npm run dev`: server with auto-restart (`node --watch --env-file=.env`)
- `npm start`: server without watch
- `npm run sim -- trip`: fake heartbeat + tripped event, then photo. `trip-photo-first`: photo, then event (the likely
  real order). Others: `heartbeat`, `event <type>`, `photo [path] [reason]` (`""` = built-in JPEG; reason
  `trigger|boot|manual`, default `manual` in the simulator so it never sends the alarm email). `s3`: behaves like the
  S3 board (polls every 3 s, follows Disarm/Arm from the dashboard, Ctrl-C to stop).
- Email: set `SMTP_USER`, `SMTP_APP_PASSWORD` (Gmail app password), optional `ALERT_TO`, `DASHBOARD_URL` in `server/.env`,
  then `npm run test-email` sends one test mail. `npm test` (server and client) runs the automated tests; server tests use
  a throwaway `intrusion_test_*` database, temp uploads, a free port, a fake SMTP server and a fake Apps Script.
- Optional `.env`: `APPS_SCRIPT_URL` + `APPS_SCRIPT_SECRET` turn on the Drive/email copy (blank = photos marked `skipped`).
  After editing `Code.gs`, redeploy via Deploy > Manage deployments > edit > New version (the URL stays the same).
- Firmware (Arduino IDE; first time copy each sketch's `secrets.example.h` to `secrets.h` and fill it in):
  - `firmware/laser_alarm_wifi/laser_alarm_wifi.ino` -> ESP32-S3 (COM/CH343 port)
  - `firmware/esp32cam_wifi_trigger/esp32cam_wifi_trigger.ino` -> ESP32-CAM (press RESET after upload)
  - `SERVER_HOST` in both `secrets.h` = the laptop's current IP (read it from the server's startup log); redo it,
    and re-upload both, after every network switch (see the checklist under Network facts)
- Object detection: on by default (`RECOGNITION_ENABLED=false` turns it off; `MODEL_CACHE_DIR`,
  `RECOGNITION_MIN_SCORE` optional). The first start downloads the model (~43 MB) into `server/model-cache/`: do that
  on a network with internet, before moving to the 2.4 GHz hotspot. Startup log shows `recognition: ... ready`.
  `npm run recognize-backfill` analyses older photos.
- Dashboard login: set `JWT_SECRET` in `server/.env`, then `npm run create-admin -- <username>` (hidden password prompt).
  `npm run watch -- <username>` prints the live Socket.IO feed in a terminal.
- Client (from `client/`; first time `npm install`): `npm run build` (then `npm start` in `server/` serves it on
  port 5000), `npm run dev` (localhost:5173 with proxy to 5000, for developing), `npm test` (merge-rule unit tests).
  Rebuild after changing anything in `client/`. Use `npm start` (not `dev`) in `server/` while the boards run.

## Roadmap
- [x] Laser tripwire, buzzer, camera trigger, photo to Drive
- [x] Phase 1: server skeleton, MongoDB models, device endpoints, simulator, README
- [x] Phase 2: firmware changes (CAM posts JPEG to server, S3 posts events and heartbeat), verified on the real boards
  - [x] (a) server: two-way event/photo pairing + delayed Drive forwarding
  - [x] (b) secrets.h per sketch + secrets.example.h; `firmware/` is tracked in git
  - [x] (c) CAM posts raw JPEG to the server (photo first, upload second)
  - [x] (d) S3 posts events and heartbeats (CAM heartbeat too)
- [x] Phase 3: React dashboard (live status, event timeline with photo thumbnails), behind an admin login
  - [x] steps 1-8 built and tested with a headless browser on a throwaway DB; one-port production serving verified
  - [x] real-board + phone check (laptop on the 2.4 GHz network, usual network-switch checklist; no new firmware)
- [ ] Phase 4: arm/disarm from dashboard (S3 pulls desired state in its heartbeat reply), server-sent email alerts (Nodemailer)
  - [x] step 1: mailer + `npm run test-email`
  - [x] step 2: alert pipeline (server email first, Apps Script `notify` only as fallback, rate limit 25 s / 50 per day), tests in `server/test` (`npm test`)
  - [x] step 3: server arm/disarm (`Device.desired`, heartbeat reply + `reset`, `PUT /api/alarm`, S3 online after 15 s, `npm run sim -- s3`)
  - [x] step 4: dashboard Arm/Disarm button on the S3 card (shows the board's reported state, "waiting" until it catches up)
  - [x] step 5: S3 firmware polls every 3 s and follows the dashboard
  - [x] real-board check: S3 arm/disarm, real alarm email with photo
  - [ ] wrong-app-password fallback on the real setup (covered by automated tests only)
- [x] Phase 4b: local object detection on photos
  - [x] step 0: benchmark spike (outside the repo): needs a worker thread and a 480 px input
  - [x] step 1: server recognizer, background recognition, data model, tests
  - [x] step 2: dashboard API (test image, re-analyse, model choice), labels in the alert email, backfill script
  - [x] step 3: timeline badges, boxes in the photo dialog, Analyze button
  - [x] step 4: Test recognition page
  - [x] step 5: Recognition model page
  - [x] step 6: README (object detection, testing without and with hardware)
  - [x] real-board check
- [ ] Phase 5: reed switch, PIR, flame sensor, OLED
