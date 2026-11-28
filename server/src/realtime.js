import { Server } from 'socket.io';
import { COOKIE_NAME, userIdFromToken } from './middleware/requireUser.js';

let io = null;

// Minimal Cookie header parser (we only need one cookie, and the handshake doesn't go through cookie-parser).
function readCookie(header, name) {
  for (const part of String(header ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) {
      try { return decodeURIComponent(part.slice(i + 1).trim()); } catch { return null; }
    }
  }
  return null;
}

export function initRealtime(httpServer) {
  // No CORS config: the dashboard is same-origin (Vite proxies in dev, Express serves the build in production).
  io = new Server(httpServer);

  // Same rule as the REST routes: no valid session cookie, no connection. Without this, anyone on the WiFi
  // could connect and watch every event live.
  io.use((socket, next) => {
    const userId = userIdFromToken(readCookie(socket.handshake.headers.cookie, COOKIE_NAME));
    if (!userId) return next(new Error('unauthorized'));
    socket.data.userId = userId;
    next();
  });
  return io;
}

// Safe to call before init or with nobody connected: the boards' requests must never depend on the dashboard.
export function emit(name, payload) {
  io?.emit(name, payload);
}
