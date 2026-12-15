import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import Restaurant from '../models/Restaurant.js';
import { ApiError, asyncHandler } from './errorHandler.js';
import { evaluateSubscriptionAccess } from '../utils/subscriptionGuard.js';

export const signToken = (user) => {
  const payload = {
    id: user._id,
    role: user.role,
    restaurantId: user.restaurantId || null,
  };
  const secret = process.env.JWT_SECRET || 'tableflow_super_secret_jwt_key_change_in_production_2026';
  const expiresIn = (process.env.JWT_EXPIRES_IN || 'never').trim();
  return expiresIn.toLowerCase() === 'never'
    ? jwt.sign(payload, secret)
    : jwt.sign(payload, secret, { expiresIn });
};

export const protect = asyncHandler(async (req, res, next) => {
  let token = null;
  if (req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
    token = req.headers.authorization.split(' ')[1];
  } else if (req.query?.token) {
    token = req.query.token;
  }

  if (!token) {
    throw new ApiError(401, 'Authentication required. Please sign in.');
  }

  const decoded = jwt.verify(
    token,
    process.env.JWT_SECRET || 'tableflow_super_secret_jwt_key_change_in_production_2026'
  );

  const user = await User.findById(decoded.id).select('-password');
  if (!user) {
    throw new ApiError(401, 'User account no longer exists.');
  }
  if (!user.isActive) {
    throw new ApiError(403, 'Your staff account has been deactivated. Contact your administrator.');
  }

  if (user.role !== 'super_admin' && user.restaurantId) {
    const restaurant = await Restaurant.findById(user.restaurantId).select('status name slug');
    if (!restaurant) {
      throw new ApiError(403, 'Associated restaurant was not found.');
    }
    if (restaurant.status === 'suspended') {
      throw new ApiError(403, 'This restaurant account is currently suspended. Please contact TABLEFLOW support.');
    }
    req.restaurant = restaurant;
    req.subscriptionAccess = await evaluateSubscriptionAccess(user.restaurantId);
  }

  req.user = user;
  next();
});

export const authorize = (...roles) => (req, res, next) => {
  if (!req.user) {
    return next(new ApiError(401, 'Authentication required'));
  }
  if (!roles.includes(req.user.role)) {
    return next(
      new ApiError(403, `Access denied. Required role: ${roles.join(' or ')}`)
    );
  }
  next();
};

/**
 * Enforces strict multi-tenant data isolation.
 * Non-super-admin users can ONLY access resources matching their own req.user.restaurantId.
 */
export const requireTenantScope = (req, res, next) => {
  if (!req.user) {
    return next(new ApiError(401, 'Authentication required'));
  }
  if (req.user.role === 'super_admin') {
    req.tenantId = req.query.restaurantId || req.body?.restaurantId || null;
    return next();
  }
  if (!req.user.restaurantId) {
    return next(new ApiError(403, 'No restaurant tenant bound to this account'));
  }

  const requestedTenant =
    req.params.restaurantId || req.query.restaurantId || req.body?.restaurantId;

  if (requestedTenant && String(requestedTenant) !== String(req.user.restaurantId)) {
    return next(new ApiError(403, 'Cross-tenant access denied'));
  }

  req.tenantId = req.user.restaurantId;
  next();
};

export const requireActiveSubscription = asyncHandler(async (req, res, next) => {
  if (!req.user) {
    throw new ApiError(401, 'Authentication required');
  }
  if (req.user.role === 'super_admin') {
    return next();
  }
  const restaurantId = req.tenantId || req.user.restaurantId;
  const access = req.subscriptionAccess || (await evaluateSubscriptionAccess(restaurantId));
  req.subscriptionAccess = access;

  if (!access.isValid) {
    return res.status(402).json({
      success: false,
      code: access.code || 'SUBSCRIPTION_EXPIRED',
      message:
        access.reason ||
        'Your restaurant subscription has ended. Please renew your plan to continue using TABLEFLOW.',
      subscriptionAccess: {
        isValid: false,
        code: access.code,
        daysLeft: access.daysLeft,
        expiresAt: access.expiresAt,
        planName: access.subscription?.planName || null,
        status: access.subscription?.status || 'expired',
      },
    });
  }

  return next();
});

export const requirePlanFeature = (featureKey, featureLabel = '') =>
  asyncHandler(async (req, res, next) => {
    if (req.user?.role === 'super_admin') {
      return next();
    }
    const restaurantId = req.tenantId || req.user?.restaurantId;
    const access = req.subscriptionAccess || (await evaluateSubscriptionAccess(restaurantId));
    req.subscriptionAccess = access;

    if (!access.entitlements?.[featureKey]) {
      const currentPlan = access.plan?.name || access.subscription?.planName || 'Starter';
      return res.status(403).json({
        success: false,
        code: 'PLAN_UPGRADE_REQUIRED',
        feature: featureKey,
        currentPlan,
        message: `${
          featureLabel || featureKey
        } is unavailable on the ${currentPlan} plan. Please upgrade your subscription to unlock it.`,
      });
    }

    return next();
  });
