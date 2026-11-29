# Smart Multi-Zone Intrusion & Hazard Alert System

A laser tripwire (ESP32-S3) trips a buzzer and triggers an ESP32-CAM to take a photo. A local Node/Express +
MongoDB server logs events and stores photos. A login-protected React dashboard shows devices, events and photos live.
Everything runs on one laptop on the home WiFi: no cloud.

Status: Phases 1-3 are done (server, firmware, live dashboard). Phase 4 (server-sent email alerts, arm/disarm from the
dashboard) is built and tested in software; the S3 firmware part still needs its real-board check.
See [CLAUDE.md](CLAUDE.md) for the full design and roadmap.

## Prerequisites
- Node.js (LTS or newer; uses `--env-file` and `--watch`)
- MongoDB Community running locally on `127.0.0.1:27017` (Windows service "MongoDB")
- MongoDB Compass (optional, to look at the data)

## Setup
```powershell
cd server
npm install
copy .env.example .env
```
Edit `server/.env` and set `DEVICE_KEY` to a long random string:
```powershell
node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"
```
The server refuses to start if `DEVICE_KEY` is missing, still `change-me`, or shorter than 16 characters.

Also set `JWT_SECRET` (at least 32 characters; the server refuses to start without it). It signs dashboard login cookies:
```powershell
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

Then create the single dashboard admin. The password is typed into the terminal (hidden), never passed as an argument:
```powershell
npm run create-admin -- admin
```
Running it again for the same username resets the password.

## Run
**Normal use (one port).** Build the dashboard once (and again after any change in `client/`), then start the server.
Use `npm start`, not `npm run dev`, while the boards are running: watch mode restarts the server and can drop an upload.
```powershell
cd client
npm install        # first time only
npm run build
cd ..\server
npm start
```
Expected output:
```
Serving dashboard from ...\client\dist
MongoDB connected
Listening on 0.0.0.0:5000
  http://192.168.0.113:5000  (Wi-Fi)
```
Open `http://localhost:5000` (or the printed LAN URL on your phone) and sign in. If the build is missing, the server
prints `Dashboard build not found` and serves the API only.

The server listens on every network interface and prints the current LAN URLs. The laptop's IP changes when you
switch networks (for example from the 5 GHz home WiFi to a 2.4 GHz hotspot for the boards), so read it from here.

**Developing the dashboard.** With the server running as above, in a second terminal:
```powershell
cd client
npm run dev        # http://localhost:5173, localhost only, proxies /api and /socket.io to port 5000
npm test           # unit tests for the live-update merge rules
```
**Live feed in a terminal** (prints every Socket.IO message the dashboard receives; password is typed hidden):
`cd server` then `npm run watch -- admin`.

## Email alerts (Gmail)
The server sends the alarm email itself with Nodemailer. In `server/.env` set `SMTP_USER` (your Gmail address) and
`SMTP_APP_PASSWORD` (create it at myaccount.google.com/apppasswords; needs 2-Step Verification; spaces are fine).
Optional: `ALERT_TO` (default: `SMTP_USER`) and `DASHBOARD_URL` (default: the laptop's current LAN address, which
changes with the network and only works on the same WiFi). Send yourself one test mail: `npm run test-email`.

- Sent when a photo's reason is `trigger` or it is linked to a `tripped` event; the JPEG is attached. Result in `photo.email.status`.
- Rate limit: at most one email per 25 s and 50 per rolling 24 h, counted from the database (a restart doesn't reset it).
  A limited alert is also withheld from the Apps Script, so it can't flood you through the fallback either.
- No duplicates: the server emails first, then copies to Drive with `notify: false`. Only if the server's email fails
  (or is not configured) does it send `notify: true`, and the Apps Script emails as it always did.
- Limits: a server restart inside the 5 s forward delay loses that alert's email and Drive copy; no server, no email.

## Arm / disarm
The S3 card on the dashboard has a Disarm / Arm button. The server records the wish (`Device.desired`); the S3 polls
`POST /api/heartbeat` every 3 s and the reply carries `desired`, so the server never needs the S3's IP. The badge shows what
the board last reported (`armed | alarm | not armed | disarmed`), not what was clicked, and says "Waiting for the board..."
until they agree. Disarm: buzzer off, alarm cleared, laser off, beam ignored. Arm: laser on and re-calibrate (about 1.5 s;
if the beam isn't found the card says so).
- Safe defaults: the S3 arms at boot or after `r` (it sends `reset: true`, which sets the server back to armed). If it is
  disarmed and hears nothing from the server for 30 s it re-arms itself. The S3 counts as offline after 15 s of silence.
- Disarm is refused (409) while the S3 is offline. Only a logged-in admin can call `PUT /api/alarm`
  (`{ "desired": "armed" | "disarmed" }`, JSON only).
- Known limit: the LAN is plain HTTP, so someone who can read your WiFi traffic or knows `DEVICE_KEY` could forge
  heartbeat replies or requests and disarm the S3. HTTPS is a later phase.

## Tests
`cd server && npm test` runs the server tests (mailer, alert pipeline, arm/disarm; needs the local MongoDB service). Each test
server gets its own throwaway database `intrusion_test_<random>`, a temp upload folder, a free port, a fake SMTP server and
a fake Apps Script, all removed afterwards. Your real database, `uploads/`, Gmail and Drive are never touched.
`cd client && npm test` runs the dashboard logic tests.

## Network and firewall
ESP32 boards only join 2.4 GHz WiFi, so the laptop must be on the same 2.4 GHz network for hardware tests.

Open the port once, **in an Administrator PowerShell**. The rule is by port (not by program), covers Private and
Public network profiles, and only accepts the local subnet, so it keeps working after a network switch and is not
reachable from the internet:
```powershell
New-NetFirewallRule -DisplayName "IntrusionAlert server (TCP 5000)" -Direction Inbound -Protocol TCP `
  -LocalPort 5000 -Action Allow -Profile Private,Public -RemoteAddress LocalSubnet
```
If Windows shows its own "allow Node.js" popup, cancel it. Check from a phone on the same WiFi:
`http://<printed-ip>:5000/api/health` should return `{"ok":true,"db":"connected"}`.

**After every network switch** (laptop moves to a different WiFi or hotspot):
1. Read the new LAN IP from the server's startup log.
2. Set `SERVER_HOST` to it in `firmware/laser_alarm_wifi/secrets.h` and `firmware/esp32cam_wifi_trigger/secrets.h`,
   then re-upload both sketches (press RESET on the CAM afterwards).
3. Re-run the phone check above.
4. Re-run the firewall check: the rule above must cover the new network's profile (Private or Public).

## Firmware secrets
Each sketch folder has a `secrets.example.h`. Copy it to `secrets.h` (git-ignored) and fill in: `WIFI_SSID`,
`WIFI_PASS`, `TRIGGER_KEY` (same in both sketches), `SERVER_HOST` (the laptop's IP), `SERVER_PORT` and `DEVICE_KEY`
(the same value as `DEVICE_KEY` in `server/.env`). The Google Apps Script URL and secret are **not** in firmware:
they go in `server/.env` (`APPS_SCRIPT_URL`, `APPS_SCRIPT_SECRET`), and the server forwards each photo to Drive.

## Test without hardware
From `server/`, with the server running in another terminal:
```powershell
npm run sim -- trip                 # heartbeat, tripped event, 2 s pause, photo (reason trigger)
npm run sim -- trip-photo-first     # heartbeat, photo, 1 s pause, tripped event (the likely real order)
npm run sim -- heartbeat
npm run sim -- s3                   # acts like the S3 board: polls every 3 s, follows Disarm/Arm (Ctrl-C to stop)
npm run sim -- event cleared
npm run sim -- photo path\to\x.jpg [trigger|boot|manual]   # path "" = built-in JPEG; default reason: manual
```
In Compass, database `intrusion`: the new `events` document has a `photoId`, and the `photos` document has the
matching `eventId`. Pairing works in either order: a photo claims a `tripped` event from the last 10 s, and a
`tripped` event claims a `trigger` photo from the last 10 s. Only `trigger` photos pair; `boot` and `manual` never do.
With `APPS_SCRIPT_URL`/`APPS_SCRIPT_SECRET` set, about 5 s after each photo the server copies it to Drive and
`photos.drive.status` becomes `sent` (or `failed` with a short error). The alarm email goes out when the photo's reason
is `trigger` or it is linked to a `tripped` event.

## API (device endpoints)
All require the header `x-device-key: <DEVICE_KEY>`, accept `deviceId` values from `DEVICE_IDS` (`s3`, `cam1`), and
are limited to 60 requests/minute per IP. Errors are JSON: `{ "error": "..." }`.

| Endpoint | Body | Success |
|---|---|---|
| `GET /api/health` (no key) | | 200 `{ ok, db }` |
| `POST /api/heartbeat` | JSON `{ deviceId, rssi (-120..0), state (<=32 chars), reset? (boolean) }` | 200 `{ ok, lastSeen, desired }` |
| `POST /api/events` | JSON `{ deviceId, sensor: laser\|reed\|pir\|flame, type: tripped\|armed\|disarmed\|cleared }` | 201 event |
| `POST /api/photos?deviceId=cam1&reason=trigger\|boot\|manual` (default `trigger`) | raw JPEG, `Content-Type: image/jpeg`, max 1 MB | 201 `{ photoId, eventId }` |

Failures: 400 invalid payload, 401 bad key, 413 over 1 MB, 415 wrong content type, 429 rate limited.

```powershell
curl.exe -X POST http://localhost:5000/api/events -H "x-device-key: YOUR_KEY" -H "Content-Type: application/json" `
  -d '{\"deviceId\":\"s3\",\"sensor\":\"laser\",\"type\":\"tripped\"}'
curl.exe -X POST "http://localhost:5000/api/photos?deviceId=cam1" -H "x-device-key: YOUR_KEY" `
  -H "Content-Type: image/jpeg" --data-binary "@photo.jpg"
```

## API (dashboard login)
The session is a JWT in an `httpOnly`, `SameSite=Strict` cookie named `session` (7 days). Quick check with `curl.exe`
(use `-c`/`-b` to save and send the cookie; replace the password):
```powershell
curl.exe -i -c cookies.txt -H "Content-Type: application/json" -d '{\"username\":\"admin\",\"password\":\"YOUR-PASSWORD\"}' http://localhost:5000/api/auth/login
curl.exe -b cookies.txt http://localhost:5000/api/auth/me     # 200 {"username":"admin"}
curl.exe http://localhost:5000/api/auth/me                    # 401 without the cookie
```
Login is limited to 10 attempts per 15 minutes per IP. Delete `cookies.txt` afterwards.

## API (dashboard, needs the login cookie)
| Endpoint | Returns |
|---|---|
| `GET /api/devices` | `{ serverTime, devices: [{ deviceId, online, lastSeen, rssi, state, desired, controllable }] }`. `online` is decided by the server: heartbeat within 15 s for the S3, 75 s for the camera |
| `GET /api/timeline?limit=30&before=<ISO>` | `{ items, nextBefore }`: events and unpaired photos merged, newest first, paged by a time cursor |
| `PUT /api/alarm` | body `{ desired: armed\|disarmed }` returns the updated device (409 when disarming an offline board) |
| `GET /api/photos/:id/file` | the JPEG (looked up by id; `Cache-Control: private, no-cache` so a signed-out browser can't reuse it) |

Live updates use Socket.IO on the same port; the handshake needs the same cookie. Messages: `device:status`, `event:new`,
`photo:new`. Without a valid cookie every one of these returns 401 (or the socket connection is refused).

## Privacy
Photos are saved in `server/uploads/` with random names. The folder is never served as static files: the only way to
see a photo is `GET /api/photos/:id/file`, which needs the login cookie. Only `client/dist` (the built dashboard) is
served statically. The session cookie is `httpOnly` and `SameSite=Strict` but not `Secure`, because the LAN uses plain
HTTP: anyone who can sniff your WiFi could read the cookie and the photos, so keep the network trusted (HTTPS is a
known gap, for later). `.env`, `uploads/` and `firmware/**/secrets.h` are git-ignored.
