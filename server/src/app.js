import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import mongoose from 'mongoose';
import cookieParser from 'cookie-parser';
import { deviceRouter } from './routes/device.js';
import { authRouter } from './routes/auth.js';
import { dashboardRouter } from './routes/dashboard.js';

export const app = express();
app.use(cookieParser());

app.get('/api/health', (req, res) => {
  const db = mongoose.connection.readyState === 1 ? 'connected' : 'disconnected';
  res.status(db === 'connected' ? 200 : 503).json({ ok: db === 'connected', db });
});

app.use('/api/auth', authRouter);
app.use('/api', dashboardRouter);
app.use('/api', deviceRouter);

// ---- Dashboard (production: one port) ------------------------------------------------------------------------------
// If the React app has been built (npm run build in client/), Express serves it. Only client/dist is ever served
// statically; server/uploads is deliberately NOT, so photos stay behind the login-checked /api/photos/:id/file route.
const DIST = path.resolve(import.meta.dirname, '../../client/dist');
if (fs.existsSync(path.join(DIST, 'index.html'))) {
  app.use(express.static(DIST, {
    index: false, // index.html is sent by the fallback below, so it can carry its own cache header
    setHeaders: (res, file) => {
      // Vite fingerprints files in /assets (the name changes with the content), so browsers can keep them forever.
      if (file.includes(`${path.sep}assets${path.sep}`)) res.set('Cache-Control', 'public, max-age=31536000, immutable');
    },
  }));

  // SPA fallback: a reload on any client-side URL still gets the app. It never answers for API/socket/upload paths
  // or for anything that looks like a file (a missing .js or .jpg should be a real 404, not HTML).
  app.use((req, res, next) => {
    const isPage = (req.method === 'GET' || req.method === 'HEAD') &&
      !/^\/(api|socket\.io|uploads)(\/|$)/.test(req.path) && !path.extname(req.path);
    if (!isPage) return next();
    res.set('Cache-Control', 'no-cache').sendFile(path.join(DIST, 'index.html'));
  });
  console.log(`Serving dashboard from ${DIST}`);
} else {
  console.log('Dashboard build not found (run "npm run build" in client/); serving the API only.');
}

app.use((req, res) => res.status(404).json({ error: 'Not found' }));

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  const status = err.status || err.statusCode || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: status >= 500 ? 'Internal server error' : err.message });
});
