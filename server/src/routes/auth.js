import express from 'express';
import jwt from 'jsonwebtoken';
import { rateLimit } from 'express-rate-limit';
import { config } from '../config.js';
import { User } from '../models/index.js';
import { verifyPassword, hashPassword } from '../auth/password.js';
import { requireUser, COOKIE_NAME } from '../middleware/requireUser.js';

export const authRouter = express.Router();

const SESSION_MS = 7 * 24 * 60 * 60 * 1000;

// 10 attempts per 15 min per IP: enough for typos, far too few for guessing.
const loginLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many login attempts, try again later' },
});

// httpOnly: page scripts can't read it. SameSite=Strict: other sites can't make the browser send it.
// Not `secure`: the LAN dashboard is plain HTTP, and a secure cookie would never be sent back.
const cookieOptions = { httpOnly: true, sameSite: 'strict', path: '/', maxAge: SESSION_MS };

// A real hash to compare against when the username doesn't exist, so a wrong username
// takes as long as a wrong password and can't be told apart by timing.
const DUMMY_HASH = await hashPassword('not-a-real-password');

authRouter.post('/login', loginLimiter, express.json({ limit: '2kb' }), async (req, res, next) => {
  try {
    const { username, password } = req.body && typeof req.body === 'object' ? req.body : {};
    if (typeof username !== 'string' || typeof password !== 'string' || !username || password.length > 256) {
      return res.status(400).json({ error: 'username and password are required' });
    }
    const user = await User.findOne({ username });
    const ok = await verifyPassword(password, user?.passwordHash ?? DUMMY_HASH);
    if (!user || !ok) return res.status(401).json({ error: 'Invalid username or password' });

    const token = jwt.sign({}, config.JWT_SECRET, { algorithm: 'HS256', subject: String(user._id), expiresIn: '7d' });
    res.cookie(COOKIE_NAME, token, cookieOptions).json({ username: user.username });
  } catch (e) {
    next(e);
  }
});

authRouter.post('/logout', (req, res) => {
  res.clearCookie(COOKIE_NAME, { httpOnly: true, sameSite: 'strict', path: '/' }).json({ ok: true });
});

authRouter.get('/me', requireUser, async (req, res, next) => {
  try {
    const user = await User.findById(req.userId);
    // A valid token for a deleted user is not a session.
    if (!user) return res.status(401).json({ error: 'Not logged in' });
    res.json({ username: user.username });
  } catch (e) {
    next(e);
  }
});
