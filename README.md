# Smart Multi-Zone Intrusion & Hazard Alert System

A laser tripwire (ESP32-S3) trips a buzzer and triggers an ESP32-CAM to take a photo. A local Node/Express +
MongoDB server logs events and stores photos. A React dashboard (Phase 3) will show them. Everything runs on one
laptop on the home WiFi: no cloud.

Status: **Phase 1** (server, models, device endpoints, simulator) is done. Firmware and dashboard come next.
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

## Run
```powershell
cd server
npm run dev
```
Expected output:
```
MongoDB connected
Listening on 0.0.0.0:5000
  http://192.168.0.113:5000  (Wi-Fi)
```
The server listens on every network interface and prints the current LAN URLs. The laptop's IP changes when you
switch networks (for example from the 5 GHz home WiFi to a 2.4 GHz hotspot for the boards), so read it from here.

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

## Test without hardware
From `server/`, with the server running in another terminal:
```powershell
npm run sim -- trip                 # heartbeat, tripped event, 2 s pause, photo
npm run sim -- heartbeat
npm run sim -- event cleared
npm run sim -- photo path\to\x.jpg
```
In Compass, database `intrusion`: the new `events` document has a `photoId`, and the `photos` document has the
matching `eventId`. A photo uploaded with no unclaimed `tripped` event in the last 30 s is stored with `eventId: null`.

## API (device endpoints)
All require the header `x-device-key: <DEVICE_KEY>`, accept `deviceId` values from `DEVICE_IDS` (`s3`, `cam1`), and
are limited to 60 requests/minute per IP. Errors are JSON: `{ "error": "..." }`.

| Endpoint | Body | Success |
|---|---|---|
| `GET /api/health` (no key) | | 200 `{ ok, db }` |
| `POST /api/heartbeat` | JSON `{ deviceId, rssi (-120..0), state (<=32 chars) }` | 200 |
| `POST /api/events` | JSON `{ deviceId, sensor: laser\|reed\|pir\|flame, type: tripped\|armed\|cleared }` | 201 event |
| `POST /api/photos?deviceId=cam1` | raw JPEG, `Content-Type: image/jpeg`, max 1 MB | 201 `{ photoId, eventId }` |

Failures: 400 invalid payload, 401 bad key, 413 over 1 MB, 415 wrong content type, 429 rate limited.

```powershell
curl.exe -X POST http://localhost:5000/api/events -H "x-device-key: YOUR_KEY" -H "Content-Type: application/json" `
  -d '{\"deviceId\":\"s3\",\"sensor\":\"laser\",\"type\":\"tripped\"}'
curl.exe -X POST "http://localhost:5000/api/photos?deviceId=cam1" -H "x-device-key: YOUR_KEY" `
  -H "Content-Type: image/jpeg" --data-binary "@photo.jpg"
```

## Privacy
Photos are saved in `server/uploads/` with random names and are never served as static files. `.env`, `uploads/` and
`firmware/**/secrets.h` are git-ignored.
