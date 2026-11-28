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

app.use((req, res) => res.status(404).json({ error: 'Not found' }));

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  const status = err.status || err.statusCode || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: status >= 500 ? 'Internal server error' : err.message });
});
