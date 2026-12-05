import crypto from 'crypto';
import { deleteFromStorage, uploadToStorage } from '../config/cloudinary.js';
import { isMailConfigured, sendEmail } from '../config/mail.js';
import User from '../model/User.js';
import { resetPasswordEmailTemplate, welcomeEmailTemplate } from '../utils/emailTemplates.js';
import { getOnlineUserIds } from '../utils/socketEmitter.js';
import {
  clearRefreshCookie,
  setRefreshCookie,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
} from '../utils/token.js';

const sanitizeUser = (u) => ({
  _id: u._id,
  name: u.name,
  email: u.email,
  username: u.username || (u.email ? u.email.split('@')[0] : ''),
  role: u.role,
  department: u.department || '',
  phone: u.phone || '',
  avatarUrl: u.avatarUrl || '',
  isEmailVerified: Boolean(u.isEmailVerified),
  createdAt: u.createdAt,
});

const safeTimingEqual = (a = '', b = '') => {
  const bufA = Buffer.from(String(a));
  const bufB = Buffer.from(String(b));
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
};

export const register = async (req, res, next) => {
  try {
    const { name, email, password, role, department, phone } = req.body;

    if (!name || typeof name !== 'string' || !email || typeof email !== 'string' || !password || typeof password !== 'string') {
      return res.status(400).json({ message: 'Name, email, and password are required.' });
    }
    if (password.length < 6) {
      return res.status(400).json({ message: 'Password must be at least 6 characters.' });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const existing = await User.findOne({ email: normalizedEmail });
    if (existing) {
      return res.status(409).json({ message: 'An account with this email already exists.' });
    }

    // Never allow open signup to self-assign admin role
    const assignedRole = role === 'staff' ? 'staff' : 'student';

    const user = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      username: normalizedEmail.split('@')[0],
      password,
      role: assignedRole,
      department: typeof department === 'string' && department.trim() ? department.trim() : 'Web & Mobile App Development',
      phone: typeof phone === 'string' ? phone.trim() : '',
      isEmailVerified: true,
    });

    const accessToken = signAccessToken(user);
    const refreshToken = signRefreshToken(user);
    setRefreshCookie(res, refreshToken);

    const tpl = welcomeEmailTemplate({ name: user.name, role: user.role });
    sendEmail({ to: user.email, ...tpl }).catch(() => {});

    res.status(201).json({
      user: sanitizeUser(user),
      accessToken,
    });
  } catch (err) {
    next(err);
  }
};

export const login = async (req, res, next) => {
  try {
    const { email, password } = req.body;
    if (!email || typeof email !== 'string' || !password || typeof password !== 'string') {
      return res.status(400).json({ message: 'Email and password are required.' });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const user = await User.findOne({ email: normalizedEmail }).select('+password');
    if (!user) {
      return res.status(401).json({ message: 'Invalid email or password.' });
    }

    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      return res.status(401).json({ message: 'Invalid email or password.' });
    }

    const accessToken = signAccessToken(user);
    const refreshToken = signRefreshToken(user);
    setRefreshCookie(res, refreshToken);

    res.json({
      user: sanitizeUser(user),
      accessToken,
    });
  } catch (err) {
    next(err);
  }
};

export const logout = async (_req, res) => {
  clearRefreshCookie(res);
  res.json({ message: 'Logged out successfully' });
};

export const refresh = async (req, res) => {
  try {
    const token = req.cookies?.saylanihub_refresh;
    if (!token) {
      return res.status(401).json({ message: 'No active session' });
    }

    const decoded = verifyRefreshToken(token);
    const user = await User.findById(decoded.sub);
    if (!user) {
      clearRefreshCookie(res);
      return res.status(401).json({ message: 'User not found' });
    }

    const accessToken = signAccessToken(user);
    res.json({
      user: sanitizeUser(user),
      accessToken,
    });
  } catch {
    clearRefreshCookie(res);
    return res.status(401).json({ message: 'Session expired' });
  }
};

export const getMe = async (req, res) => {
  res.json({ user: sanitizeUser(req.user) });
};

export const updateProfile = async (req, res, next) => {
  try {
    const { name, username, phone, department } = req.body;
    const updates = {};
    if (typeof name === 'string' && name.trim()) updates.name = name.trim();
    if (typeof username === 'string' && username.trim()) updates.username = username.trim();
    if (typeof phone === 'string') updates.phone = phone.trim();
    if (typeof department === 'string' && department.trim()) updates.department = department.trim();

    const updated = await User.findByIdAndUpdate(req.user._id, { $set: updates }, { new: true });
    res.json({ user: sanitizeUser(updated) });
  } catch (err) {
    next(err);
  }
};

export const updateAvatar = async (req, res, next) => {
  try {
    if (!req.file) {
      return res.status(400).json({ message: 'Please select an image file.' });
    }
    if (req.file.mimetype === 'application/pdf') {
      return res.status(400).json({ message: 'Profile avatar must be an image (JPG, PNG, WEBP).' });
    }

    const uploaded = await uploadToStorage(req.file, 'saylanihub/avatars');
    if (req.user.avatarPublicId) {
      await deleteFromStorage(req.user.avatarPublicId, 'image');
    }

    const updated = await User.findByIdAndUpdate(
      req.user._id,
      { $set: { avatarUrl: uploaded.url, avatarPublicId: uploaded.publicId } },
      { new: true }
    );
    res.json({ user: sanitizeUser(updated) });
  } catch (err) {
    next(err);
  }
};

export const updatePassword = async (req, res, next) => {
  try {
    const { oldPassword, newPassword } = req.body;
    if (!oldPassword || !newPassword || typeof newPassword !== 'string' || newPassword.length < 6) {
      return res.status(400).json({ message: 'Current password and new password (min 6 chars) are required.' });
    }

    const user = await User.findById(req.user._id).select('+password');
    const isMatch = await user.comparePassword(oldPassword);
    if (!isMatch) {
      return res.status(400).json({ message: 'Current password is incorrect.' });
    }

    user.password = newPassword;
    await user.save();
    res.json({ message: 'Password updated successfully.' });
  } catch (err) {
    next(err);
  }
};

export const forgotPassword = async (req, res, next) => {
  try {
    const { email } = req.body;
    if (!email || typeof email !== 'string') {
      return res.status(400).json({ message: 'Email address is required.' });
    }

    const user = await User.findOne({ email: email.trim().toLowerCase() });
    if (!user) {
      return res.json({
        message: 'If an account matches that email, a reset code has been dispatched.',
      });
    }

    const resetToken = crypto.randomBytes(3).toString('hex').toUpperCase();
    const hashedToken = crypto.createHash('sha256').update(resetToken).digest('hex');

    await User.findByIdAndUpdate(user._id, {
      $set: {
        resetPasswordToken: hashedToken,
        resetPasswordExpires: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
      },
    });

    const tpl = resetPasswordEmailTemplate({ name: user.name, resetToken });
    const mailResult = await sendEmail({ to: user.email, ...tpl });

    res.json({
      message: mailResult.delivered
        ? 'Reset code sent to your email address.'
        : 'SMTP is not configured in preview mode. Use the verification code logged or configure SMTP.',
      ...(process.env.NODE_ENV !== 'production' && !isMailConfigured()
        ? { previewResetCode: resetToken }
        : {}),
    });
  } catch (err) {
    next(err);
  }
};

export const resetPassword = async (req, res, next) => {
  try {
    const { email, code, newPassword } = req.body;
    if (!email || !code || !newPassword || typeof newPassword !== 'string' || newPassword.length < 6) {
      return res.status(400).json({ message: 'Email, reset code, and new password (min 6 chars) are required.' });
    }

    const hashedToken = crypto.createHash('sha256').update(String(code).trim().toUpperCase()).digest('hex');
    const user = await User.findOne({ email: email.trim().toLowerCase() }).select(
      '+resetPasswordToken +resetPasswordExpires +password'
    );

    if (
      !user ||
      !user.resetPasswordToken ||
      !safeTimingEqual(user.resetPasswordToken, hashedToken) ||
      new Date(user.resetPasswordExpires).getTime() < Date.now()
    ) {
      return res.status(400).json({ message: 'Invalid or expired reset code.' });
    }

    user.password = newPassword;
    user.resetPasswordToken = undefined;
    user.resetPasswordExpires = undefined;
    await user.save();

    res.json({ message: 'Password has been reset. You can now sign in.' });
  } catch (err) {
    next(err);
  }
};

export const getAdminBootstrapStatus = async (_req, res, next) => {
  try {
    const adminCount = await User.countDocuments({ role: 'admin' });
    const envPasscodeConfigured = Boolean(process.env.ADMIN_BOOTSTRAP_PASSCODE?.trim());
    res.json({
      hasAdmin: adminCount > 0,
      canClaimInitialAdmin: adminCount === 0,
      requiresPasscode: envPasscodeConfigured,
    });
  } catch (err) {
    next(err);
  }
};

export const claimAdminBootstrap = async (req, res, next) => {
  try {
    const { name, email, password, passcode } = req.body;
    if (!name || !email || !password || typeof password !== 'string' || password.length < 6) {
      return res.status(400).json({ message: 'Name, email, and password (min 6 chars) are required.' });
    }

    const envPasscode = process.env.ADMIN_BOOTSTRAP_PASSCODE?.trim();
    const adminCount = await User.countDocuments({ role: 'admin' });

    if (envPasscode) {
      if (!passcode || !safeTimingEqual(String(passcode).trim(), envPasscode)) {
        return res.status(403).json({ message: 'Invalid admin setup passcode.' });
      }
    } else if (adminCount > 0) {
      return res.status(403).json({ message: 'Initial admin account has already been claimed.' });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const existing = await User.findOne({ email: normalizedEmail });
    if (existing) {
      return res.status(409).json({ message: 'Email is already registered.' });
    }

    const adminUser = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      username: normalizedEmail.split('@')[0],
      password,
      role: 'admin',
      department: 'Campus Administration',
      isEmailVerified: true,
    });

    const accessToken = signAccessToken(adminUser);
    const refreshToken = signRefreshToken(adminUser);
    setRefreshCookie(res, refreshToken);

    res.status(201).json({
      user: sanitizeUser(adminUser),
      accessToken,
    });
  } catch (err) {
    next(err);
  }
};

export const listUsers = async (req, res, next) => {
  try {
    const users = await User.find({}).sort({ createdAt: -1 }).lean();
    const onlineSet = new Set(getOnlineUserIds());
    res.json({
      users: users.map((u) => ({
        ...sanitizeUser(u),
        isOnline: onlineSet.has(String(u._id)),
      })),
    });
  } catch (err) {
    next(err);
  }
};
