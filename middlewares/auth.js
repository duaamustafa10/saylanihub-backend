import User from '../model/User.js';
import { verifyAccessToken } from '../utils/token.js';

export const protect = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ message: 'Authentication required' });
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      return res.status(401).json({ message: 'Invalid authentication token' });
    }

    const decoded = verifyAccessToken(token);
    const user = await User.findById(decoded.sub);
    if (!user) {
      return res.status(401).json({ message: 'User account no longer exists' });
    }

    req.user = user;
    next();
  } catch (err) {
    return res.status(401).json({ message: 'Session expired or invalid token' });
  }
};

export const authorize = (...allowedRoles) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ message: 'Authentication required' });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ message: 'You do not have permission for this action' });
    }
    next();
  };
};

export const verifyCsrfOrigin = (req, res, next) => {
  const origin = req.headers.origin;
  const xRequestedWith = req.headers['x-requested-with'];
  const expectedHost = req.headers['x-forwarded-host'] || req.headers.host;

  if (xRequestedWith === 'XMLHttpRequest') {
    return next();
  }

  if (origin && expectedHost) {
    try {
      const originHost = new URL(origin).host;
      if (originHost === expectedHost) {
        return next();
      }
    } catch {
      return res.status(403).json({ message: 'Invalid request origin' });
    }
  }

  return res.status(403).json({ message: 'Cross-origin request verification failed' });
};
