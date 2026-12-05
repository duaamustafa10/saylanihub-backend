import express from 'express';
import {
  claimAdminBootstrap,
  forgotPassword,
  getAdminBootstrapStatus,
  getMe,
  listUsers,
  login,
  logout,
  refresh,
  register,
  resetPassword,
  updateAvatar,
  updatePassword,
  updateProfile,
} from '../controller/authController.js';
import { authorize, protect, verifyCsrfOrigin } from '../middlewares/auth.js';
import { uploadSingleFile } from '../middlewares/upload.js';

const router = express.Router();

router.post('/register', register);
router.post('/login', login);
router.post('/logout', verifyCsrfOrigin, logout);
router.post('/refresh', verifyCsrfOrigin, refresh);
router.post('/forgot-password', forgotPassword);
router.post('/reset-password', resetPassword);

router.get('/admin-bootstrap/status', getAdminBootstrapStatus);
router.post('/admin-bootstrap/claim', claimAdminBootstrap);

router.get('/me', protect, getMe);
router.patch('/profile', protect, updateProfile);
router.post('/avatar', protect, uploadSingleFile('avatar'), updateAvatar);
router.patch('/password', protect, updatePassword);
router.get('/users', protect, authorize('admin'), listUsers);

export default router;
