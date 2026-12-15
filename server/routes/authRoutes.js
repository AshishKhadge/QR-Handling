import express from 'express';
import {
  forgotPassword,
  getMe,
  login,
  logout,
  registerRestaurant,
  resetPassword,
} from '../controllers/authController.js';
import { protect } from '../middleware/auth.js';
import { requireFields } from '../middleware/validate.js';

const router = express.Router();

router.post(
  '/register-restaurant',
  requireFields(['ownerName', 'email', 'password', 'restaurantName']),
  registerRestaurant
);
router.post('/login', requireFields(['email', 'password']), login);
router.post('/logout', protect, logout);
router.get('/me', protect, getMe);
router.post('/forgot-password', requireFields(['email']), forgotPassword);
router.post('/reset-password', requireFields(['token', 'newPassword']), resetPassword);

export default router;
