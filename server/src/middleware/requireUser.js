import jwt from 'jsonwebtoken';
import { config } from '../config.js';

export const COOKIE_NAME = 'session';

// Returns the userId from a verified token, or null. Pinning the algorithm stops "alg: none" style tricks.
export function userIdFromToken(token) {
  if (!token) return null;
  try {
    return jwt.verify(token, config.JWT_SECRET, { algorithms: ['HS256'] }).sub ?? null;
  } catch {
    return null;
  }
}

export function requireUser(req, res, next) {
  const userId = userIdFromToken(req.cookies?.[COOKIE_NAME]);
  if (!userId) return res.status(401).json({ error: 'Not logged in' });
  req.userId = userId;
  next();
}
