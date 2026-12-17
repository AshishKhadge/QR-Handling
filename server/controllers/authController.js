import crypto from 'crypto';
import User from '../models/User.js';
import Restaurant from '../models/Restaurant.js';
import Branch from '../models/Branch.js';
import Subscription, { Plan } from '../models/Subscription.js';
import Table from '../models/Table.js';
import { ApiError, asyncHandler } from '../middleware/errorHandler.js';
import { signToken } from '../middleware/auth.js';
import { createOrRegenerateTableQR } from '../services/qrService.js';
import { evaluateSubscriptionAccess } from '../utils/subscriptionGuard.js';
import {
  buildWaiterAttendanceClientView,
  ensureWaiterLoginAttendanceOtp,
} from '../services/attendanceService.js';

const slugify = (str) =>
  str
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

export const registerRestaurant = asyncHandler(async (req, res) => {
  const {
    ownerName,
    email,
    password,
    phone,
    restaurantName,
    cuisine,
    city,
    planName = 'Starter',
  } = req.body;

  const existing = await User.findOne({ email: email.toLowerCase() });
  if (existing) {
    throw new ApiError(409, 'An account with this email already exists');
  }

  let baseSlug = slugify(restaurantName);
  if (!baseSlug) baseSlug = 'restaurant';
  let slug = baseSlug;
  let counter = 1;
  while (await Restaurant.findOne({ slug })) {
    slug = `${baseSlug}-${counter++}`;
  }

  const owner = await User.create({
    name: ownerName,
    email: email.toLowerCase(),
    password,
    phone: phone || '',
    role: 'restaurant_owner',
  });

  const restaurant = await Restaurant.create({
    name: restaurantName,
    slug,
    email: email.toLowerCase(),
    phone: phone || '',
    cuisine: Array.isArray(cuisine) ? cuisine : cuisine ? [cuisine] : ['Indian'],
    address: { city: city || 'Mumbai', country: 'India' },
    ownerId: owner._id,
    status: 'trial',
  });

  const mainBranch = await Branch.create({
    restaurantId: restaurant._id,
    name: `${restaurantName} - Main Branch`,
    code: 'MAIN',
    city: city || 'Mumbai',
    phone: phone || '',
    managerId: owner._id,
    isMain: true,
  });

  const planDoc = await Plan.findOne({ name: planName });
  const subscription = await Subscription.create({
    restaurantId: restaurant._id,
    planId: planDoc?._id || null,
    planName: planDoc?.name || planName,
    billingCycle: 'monthly',
    amountINR: planDoc?.monthlyPriceINR ?? 1999,
    status: 'trial',
  });

  restaurant.subscriptionId = subscription._id;
  await restaurant.save();

  owner.restaurantId = restaurant._id;
  owner.branchId = mainBranch._id;
  await owner.save();

  // Provision 4 starter tables with unique QR codes automatically
  for (let i = 1; i <= 4; i++) {
    const tbl = await Table.create({
      restaurantId: restaurant._id,
      branchId: mainBranch._id,
      tableNumber: i,
      label: `Table ${i}`,
      capacity: i % 2 === 0 ? 4 : 2,
      floorZone: 'Main Dining',
      position: { x: ((i - 1) % 2) * 180 + 40, y: Math.floor((i - 1) / 2) * 140 + 40 },
    });
    await createOrRegenerateTableQR({ restaurant, table: tbl });
  }

  const token = signToken(owner);

  res.status(201).json({
    success: true,
    token,
    user: {
      _id: owner._id,
      name: owner.name,
      email: owner.email,
      role: owner.role,
      restaurantId: restaurant._id,
      branchId: mainBranch._id,
    },
    restaurant,
    subscription,
  });
});

export const login = asyncHandler(async (req, res) => {
  const { email, password } = req.body;
  const user = await User.findOne({ email: email.toLowerCase() }).select('+password');

  if (!user || !(await user.comparePassword(password))) {
    throw new ApiError(401, 'Invalid email or password');
  }
  if (!user.isActive) {
    throw new ApiError(403, 'Your account has been deactivated');
  }

  let restaurant = null;
  if (user.restaurantId) {
    restaurant = await Restaurant.findById(user.restaurantId);
    if (restaurant?.status === 'suspended' && user.role !== 'super_admin') {
      throw new ApiError(403, 'Restaurant account is suspended. Contact TABLEFLOW support.');
    }
  }

  user.lastActiveAt = new Date();
  await user.save({ validateBeforeSave: false });

  let attendance = null;
  if (user.role === 'waiter' && user.restaurantId) {
    const attResult = await ensureWaiterLoginAttendanceOtp(user);
    attendance = attResult.attendance;
  }

  const token = signToken(user);
  res.json({
    success: true,
    token,
    user: {
      _id: user._id,
      name: user.name,
      email: user.email,
      role: user.role,
      phone: user.phone,
      restaurantId: user.restaurantId,
      branchId: user.branchId,
      isAvailable: user.isAvailable,
      avatar: user.avatar,
      attendance,
    },
    attendance,
    restaurant,
  });
});

export const getMe = asyncHandler(async (req, res) => {
  let restaurant = null;
  let subscription = null;
  let entitlements = null;

  const availablePlans = await Plan.find({ isActive: true }).sort({ sortOrder: 1 });

  if (req.user.restaurantId) {
    restaurant = await Restaurant.findById(req.user.restaurantId);
    const access = await evaluateSubscriptionAccess(req.user.restaurantId);
    entitlements = access.entitlements;
    subscription = access.subscription
      ? {
          ...access.subscription.toObject(),
          daysLeft: access.daysLeft,
          expiresAt: access.expiresAt,
          isExpired: !access.isValid,
          accessCode: access.code,
          accessReason: access.reason,
          entitlements: access.entitlements,
        }
      : {
          planName: 'Starter',
          status: 'expired',
          daysLeft: 0,
          isExpired: true,
          accessCode: access.code,
          accessReason: access.reason,
          entitlements: access.entitlements,
        };
  }

  const safeUser = req.user.toObject ? req.user.toObject() : { ...req.user };
  const attendance =
    safeUser.role === 'waiter' ? buildWaiterAttendanceClientView(req.user) : null;
  if (safeUser.attendanceOtpStatus !== 'sent') {
    safeUser.attendanceOtpCode = '';
  }
  safeUser.attendance = attendance;

  res.json({
    success: true,
    user: safeUser,
    attendance,
    restaurant,
    subscription,
    entitlements,
    availablePlans,
  });
});

export const logout = asyncHandler(async (req, res) => {
  res.json({ success: true, message: 'Signed out successfully' });
});

export const forgotPassword = asyncHandler(async (req, res) => {
  const { email } = req.body;
  const user = await User.findOne({ email: email.toLowerCase() });
  if (!user) {
    return res.json({
      success: true,
      message: 'If that email exists, a password reset token has been generated.',
    });
  }

  const rawToken = user.createPasswordResetToken();
  await user.save({ validateBeforeSave: false });

  res.json({
    success: true,
    message: 'Password reset token generated (demo/dev mode exposes resetToken).',
    resetToken: rawToken,
  });
});

export const resetPassword = asyncHandler(async (req, res) => {
  const { token, newPassword } = req.body;
  const hashed = crypto.createHash('sha256').update(token).digest('hex');

  const user = await User.findOne({
    resetPasswordToken: hashed,
    resetPasswordExpires: { $gt: new Date() },
  }).select('+password');

  if (!user) {
    throw new ApiError(400, 'Invalid or expired reset token');
  }

  user.password = newPassword;
  user.resetPasswordToken = undefined;
  user.resetPasswordExpires = undefined;
  await user.save();

  res.json({ success: true, message: 'Password updated successfully. You can now sign in.' });
});
