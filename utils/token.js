import crypto from 'crypto';
import jwt from 'jsonwebtoken';

const FALLBACK_ACCESS_SECRET = crypto.randomBytes(32).toString('hex');
const FALLBACK_REFRESH_SECRET = crypto.randomBytes(32).toString('hex');

const getAccessSecret = () => process.env.JWT_SECRET?.trim() || FALLBACK_ACCESS_SECRET;
const getRefreshSecret = () =>
  process.env.JWT_REFRESH_SECRET?.trim() || process.env.JWT_SECRET?.trim() || FALLBACK_REFRESH_SECRET;

export const signAccessToken = (user) => {
  return jwt.sign(
    {
      sub: String(user._id),
      role: user.role,
      email: user.email,
    },
    getAccessSecret(),
    { expiresIn: '15m' }
  );
};

export const signRefreshToken = (user) => {
  return jwt.sign(
    {
      sub: String(user._id),
      type: 'refresh',
    },
    getRefreshSecret(),
    { expiresIn: '7d' }
  );
};

export const verifyAccessToken = (token) => {
  return jwt.verify(token, getAccessSecret());
};

export const verifyRefreshToken = (token) => {
  return jwt.verify(token, getRefreshSecret());
};

export const setRefreshCookie = (res, refreshToken) => {
  const isHttps = Boolean(process.env.APP_URL?.startsWith('https://') || process.env.NODE_ENV === 'production');
  res.cookie('saylanihub_refresh', refreshToken, {
    httpOnly: true,
    secure: isHttps,
    sameSite: isHttps ? 'none' : 'lax',
    partitioned: isHttps,
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: '/api/auth',
  });
};

export const clearRefreshCookie = (res) => {
  const isHttps = Boolean(process.env.APP_URL?.startsWith('https://') || process.env.NODE_ENV === 'production');
  res.clearCookie('saylanihub_refresh', {
    httpOnly: true,
    secure: isHttps,
    sameSite: isHttps ? 'none' : 'lax',
    partitioned: isHttps,
    path: '/api/auth',
  });
};
