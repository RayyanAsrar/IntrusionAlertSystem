import crypto from 'node:crypto';
import { config } from '../config.js';

// Hash both sides so the buffers are equal length, then compare in constant time:
// response time can't leak how many leading characters of the key were right.
const digest = (s) => crypto.createHash('sha256').update(String(s)).digest();
const expected = digest(config.DEVICE_KEY);

export function deviceAuth(req, res, next) {
  const given = req.get('x-device-key') ?? '';
  if (!crypto.timingSafeEqual(digest(given), expected)) {
    return res.status(401).json({ error: 'Invalid or missing x-device-key' });
  }
  next();
}
