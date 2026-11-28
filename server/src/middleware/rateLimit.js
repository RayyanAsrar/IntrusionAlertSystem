import { rateLimit } from 'express-rate-limit';

// ~60/min per IP: far above one heartbeat per 30 s, but stops a firmware loop from flooding the DB.
export const deviceLimiter = rateLimit({
  windowMs: 60_000,
  limit: 60,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many requests' },
});
