import { verifySessionToken } from '../utils/session.js';
import { findUserById } from '../services/userService.js';

export async function requireAuth(req, res, next) {
  try {
    const id = verifySessionToken(req.headers.authorization?.replace(/^Bearer\s+/i, ''));
    const user = id ? await findUserById(id) : null;
    if (!user) return res.status(401).json({ error: 'Sign in again to continue.' });
    req.user = user;
    next();
  } catch (err) { next(err); }
}
