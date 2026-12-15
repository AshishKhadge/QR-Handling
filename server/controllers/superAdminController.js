import crypto from 'crypto';
import Restaurant from '../models/Restaurant.js';
import User from '../models/User.js';
import Branch from '../models/Branch.js';
import Table from '../models/Table.js';
import Subscription, { Plan } from '../models/Subscription.js';
import Payment from '../models/Payment.js';
import Order from '../models/Order.js';
import { ApiError, asyncHandler } from '../middleware/errorHandler.js';
import { createOrRegenerateTableQR } from '../services/qrService.js';

const slugify = (str) =>
  String(str || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

const computeSubscriptionTiming = (sub) => {
  if (!sub) return { daysLeft: 0, expiresAt: null };
  const targetDate =
    sub.status === 'trial'
      ? sub.trialEndsAt || sub.currentPeriodEnd
      : sub.currentPeriodEnd || sub.trialEndsAt;

  if (!targetDate) return { daysLeft: 0, expiresAt: null };
  const msLeft = new Date(targetDate).getTime() - Date.now();
  const daysLeft = Math.ceil(msLeft / (24 * 60 * 60 * 1000));
  return { daysLeft, expiresAt: targetDate };
};

export const getSuperAdminOverview = asyncHandler(async (req, res) => {
  const [restaurants, subscriptionsRaw, plans, payments, totalUsersCount, totalOrders] = await Promise.all([
    Restaurant.find().populate('ownerId', 'name email phone isActive').sort({ createdAt: -1 }),
    Subscription.find().populate('restaurantId', 'name slug status').sort({ createdAt: -1 }),
    Plan.find().sort({ sortOrder: 1 }),
    Payment.find()
      .populate('restaurantId', 'name slug')
      .populate('subscriptionId', 'planName billingCycle status currentPeriodEnd trialEndsAt')
      .sort({ createdAt: -1 })
      .limit(120),
    User.countDocuments({ role: { $ne: 'super_admin' } }),
    Order.countDocuments(),
  ]);

  // Ensure active subscriptions without a historical subscription payment record show accurate billing if seeded earlier
  const hasAnySubPayment = payments.some((p) => p.paymentCategory === 'subscription');
  if (!hasAnySubPayment) {
    for (const s of subscriptionsRaw) {
      if (s.status === 'active' && s.amountINR > 0 && s.restaurantId) {
        const createdPay = await Payment.create({
          restaurantId: s.restaurantId._id || s.restaurantId,
          subscriptionId: s._id,
          paymentCategory: 'subscription',
          amountINR: s.amountINR,
          method: 'razorpay',
          status: 'captured',
          razorpayOrderId: `order_sub_${String(s._id).slice(-6)}`,
          razorpayPaymentId: `pay_sub_${String(s._id).slice(-6)}`,
          receipt: `sub_${s.planName.toLowerCase()}_${String(s._id).slice(-4)}`,
          paidAt: s.lastPaymentDate || s.createdAt,
        });
        const populatedPay = await Payment.findById(createdPay._id)
          .populate('restaurantId', 'name slug')
          .populate('subscriptionId', 'planName billingCycle status currentPeriodEnd trialEndsAt');
        payments.unshift(populatedPay);
      }
    }
  }

  const subscriptions = subscriptionsRaw.map((s) => {
    const obj = s.toObject();
    const { daysLeft, expiresAt } = computeSubscriptionTiming(obj);
    return { ...obj, daysLeft, expiresAt };
  });

  const subByRestId = new Map();
  for (const s of subscriptions) {
    const rid = String(s.restaurantId?._id || s.restaurantId);
    if (!subByRestId.has(rid)) subByRestId.set(rid, s);
  }

  const enrichedPayments = payments.map((p) => {
    const obj = p.toObject();
    const rid = String(obj.restaurantId?._id || obj.restaurantId);
    const matchedSub = obj.subscriptionId || subByRestId.get(rid) || null;
    const timing = computeSubscriptionTiming(matchedSub);
    return {
      ...obj,
      daysLeft: timing.daysLeft,
      expiresAt: timing.expiresAt,
      planName: matchedSub?.planName || null,
      billingCycle: matchedSub?.billingCycle || null,
    };
  });

  const subscriptionPayments = enrichedPayments.filter(
    (p) => p.paymentCategory === 'subscription'
  );
  const orderPayments = enrichedPayments.filter((p) => p.paymentCategory !== 'subscription');

  const activeSubs = subscriptions.filter((s) => s.status === 'active' && s.daysLeft > 0);
  const trialSubs = subscriptions.filter((s) => s.status === 'trial' && s.daysLeft > 0);
  const mrrINR = activeSubs.reduce((acc, s) => acc + (s.amountINR || 0), 0);
  const subscriptionRevenueINR = subscriptionPayments
    .filter((p) => p.status === 'captured')
    .reduce((acc, p) => acc + (p.amountINR || 0), 0);
  const gmvResult = await Order.aggregate([
    { $match: { status: { $ne: 'cancelled' } } },
    { $group: { _id: null, total: { $sum: '$totalAmountINR' } } },
  ]);
  const platformGMV = Math.round(gmvResult[0]?.total || 0);

  const planDistribution = ['Starter', 'Professional', 'Enterprise'].map((pName) => ({
    name: pName,
    count: subscriptions.filter((s) => s.planName === pName).length,
    mrr: subscriptions
      .filter((s) => s.planName === pName && s.status === 'active')
      .reduce((a, s) => a + (s.amountINR || 0), 0),
  }));

  res.json({
    success: true,
    metrics: {
      totalRestaurants: restaurants.length,
      activeSubscriptions: activeSubs.length,
      trialAccounts: trialSubs.length,
      suspendedRestaurants: restaurants.filter((r) => r.status === 'suspended').length,
      mrrINR,
      subscriptionRevenueINR,
      platformGMV,
      totalOrders,
      totalUsers: totalUsersCount,
      expiringSoonCount: subscriptions.filter(
        (s) => ['active', 'trial'].includes(s.status) && s.daysLeft <= 7 && s.daysLeft > 0
      ).length,
    },
    restaurants,
    subscriptions,
    plans,
    payments: enrichedPayments,
    subscriptionPayments,
    orderPayments,
    planDistribution,
  });
});

export const createRestaurantByAdmin = asyncHandler(async (req, res) => {
  const {
    restaurantName,
    ownerName,
    email,
    password = 'Password@123',
    phone = '',
    city = 'Mumbai',
    tagline = 'Fine Dining & Smart Hospitality',
    planName = 'Professional',
    billingCycle = 'monthly',
    status = 'active',
    durationDays,
    initialTablesCount = 4,
  } = req.body;

  if (!restaurantName || !ownerName || !email) {
    throw new ApiError(400, 'Restaurant name, partner name, and email are required');
  }

  const existingUser = await User.findOne({ email: email.toLowerCase() });
  if (existingUser) {
    throw new ApiError(409, 'A partner/user account with this email already exists');
  }

  let baseSlug = slugify(restaurantName) || 'restaurant';
  let slug = baseSlug;
  let counter = 1;
  while (await Restaurant.findOne({ slug })) {
    slug = `${baseSlug}-${counter++}`;
  }

  const owner = await User.create({
    name: ownerName.trim(),
    email: email.toLowerCase().trim(),
    password,
    phone,
    role: 'restaurant_owner',
  });

  const restaurant = await Restaurant.create({
    name: restaurantName.trim(),
    slug,
    tagline,
    email: email.toLowerCase().trim(),
    phone,
    address: { city, country: 'India' },
    ownerId: owner._id,
    status: ['active', 'trial', 'suspended'].includes(status) ? status : 'active',
  });

  const branch = await Branch.create({
    restaurantId: restaurant._id,
    name: `${restaurantName.trim()} - Main Branch`,
    code: 'MAIN',
    city,
    phone,
    managerId: owner._id,
    isMain: true,
  });

  const planDoc = await Plan.findOne({ name: planName });
  const amountINR = planDoc
    ? billingCycle === 'annual'
      ? planDoc.annualPriceINR
      : planDoc.monthlyPriceINR
    : billingCycle === 'annual'
    ? 49990
    : 4999;

  const days =
    Number(durationDays) > 0
      ? Number(durationDays)
      : status === 'trial'
      ? 14
      : billingCycle === 'annual'
      ? 365
      : 30;
  const endDate = new Date(Date.now() + days * 24 * 60 * 60 * 1000);

  const subscription = await Subscription.create({
    restaurantId: restaurant._id,
    planId: planDoc?._id || null,
    planName,
    billingCycle,
    amountINR,
    status: status === 'trial' ? 'trial' : 'active',
    trialEndsAt: status === 'trial' ? endDate : new Date(),
    currentPeriodStart: new Date(),
    currentPeriodEnd: endDate,
    lastPaymentDate: status === 'active' ? new Date() : null,
  });

  restaurant.subscriptionId = subscription._id;
  await restaurant.save();

  owner.restaurantId = restaurant._id;
  owner.branchId = branch._id;
  await owner.save();

  const tablesCount = Math.max(1, Math.min(20, Number(initialTablesCount) || 4));
  for (let i = 1; i <= tablesCount; i++) {
    const tbl = await Table.create({
      restaurantId: restaurant._id,
      branchId: branch._id,
      tableNumber: i,
      label: `Table ${i}`,
      capacity: i % 2 === 0 ? 4 : 2,
      floorZone: 'Main Dining',
    });
    await createOrRegenerateTableQR({ restaurant, table: tbl });
  }

  let payment = null;
  if (status === 'active' && amountINR > 0) {
    payment = await Payment.create({
      restaurantId: restaurant._id,
      subscriptionId: subscription._id,
      paymentCategory: 'subscription',
      amountINR,
      method: 'razorpay',
      status: 'captured',
      razorpayOrderId: `order_sub_${crypto.randomBytes(4).toString('hex')}`,
      razorpayPaymentId: `pay_sub_${crypto.randomBytes(4).toString('hex')}`,
      receipt: `sub_${slug}_${Date.now().toString().slice(-4)}`,
      paidAt: new Date(),
    });
  }

  res.status(201).json({
    success: true,
    restaurant,
    owner: { _id: owner._id, name: owner.name, email: owner.email, role: owner.role },
    subscription,
    payment,
  });
});

export const updateRestaurantAndPartnerByAdmin = asyncHandler(async (req, res) => {
  const { restaurantId } = req.params;
  const {
    restaurantName,
    tagline,
    city,
    phone,
    status,
    ownerName,
    ownerEmail,
    ownerPhone,
    ownerIsActive,
  } = req.body;

  const restaurant = await Restaurant.findById(restaurantId);
  if (!restaurant) throw new ApiError(404, 'Restaurant not found');

  if (restaurantName) restaurant.name = restaurantName.trim();
  if (tagline !== undefined) restaurant.tagline = tagline;
  if (phone !== undefined) restaurant.phone = phone;
  if (city !== undefined) {
    restaurant.address = { ...(restaurant.address || {}), city };
  }
  if (status && ['active', 'trial', 'suspended'].includes(status)) {
    restaurant.status = status;
    await Subscription.findOneAndUpdate(
      { restaurantId },
      { $set: { status: status === 'suspended' ? 'suspended' : status } }
    );
  }
  await restaurant.save();

  if (restaurant.ownerId) {
    const owner = await User.findById(restaurant.ownerId);
    if (owner) {
      if (ownerName) owner.name = ownerName.trim();
      if (ownerEmail && ownerEmail.toLowerCase() !== owner.email) {
        const dup = await User.findOne({ email: ownerEmail.toLowerCase() });
        if (dup) throw new ApiError(409, 'Email is already used by another user');
        owner.email = ownerEmail.toLowerCase().trim();
        restaurant.email = owner.email;
        await restaurant.save();
      }
      if (ownerPhone !== undefined) owner.phone = ownerPhone;
      if (typeof ownerIsActive === 'boolean') owner.isActive = ownerIsActive;
      await owner.save({ validateBeforeSave: false });
    }
  }

  const updated = await Restaurant.findById(restaurantId).populate(
    'ownerId',
    'name email phone isActive'
  );
  res.json({ success: true, restaurant: updated });
});

export const updateRestaurantStatus = asyncHandler(async (req, res) => {
  const { restaurantId } = req.params;
  const { status } = req.body;
  if (!['active', 'trial', 'suspended'].includes(status)) {
    throw new ApiError(400, 'Invalid restaurant status');
  }
  const restaurant = await Restaurant.findByIdAndUpdate(
    restaurantId,
    { $set: { status } },
    { new: true }
  );
  if (!restaurant) throw new ApiError(404, 'Restaurant not found');

  await Subscription.findOneAndUpdate(
    { restaurantId },
    { $set: { status: status === 'suspended' ? 'suspended' : status } }
  );

  res.json({ success: true, restaurant });
});

export const updateSubscriptionPlanForRestaurant = asyncHandler(async (req, res) => {
  const { subscriptionId } = req.params;
  const { planName, status, billingCycle, extendDays } = req.body;

  const sub = await Subscription.findById(subscriptionId);
  if (!sub) throw new ApiError(404, 'Subscription not found');

  if (planName) {
    const planDoc = await Plan.findOne({ name: planName });
    sub.planName = planName;
    if (planDoc) {
      sub.planId = planDoc._id;
      sub.amountINR =
        (billingCycle || sub.billingCycle) === 'annual'
          ? planDoc.annualPriceINR
          : planDoc.monthlyPriceINR;
    }
  }
  if (billingCycle) sub.billingCycle = billingCycle;
  if (status) sub.status = status;

  if (Number(extendDays) > 0) {
    const baseTime = Math.max(
      Date.now(),
      new Date(
        sub.status === 'trial'
          ? sub.trialEndsAt || sub.currentPeriodEnd || Date.now()
          : sub.currentPeriodEnd || Date.now()
      ).getTime()
    );
    const nextEnd = new Date(baseTime + Number(extendDays) * 24 * 60 * 60 * 1000);
    if (sub.status === 'trial') {
      sub.trialEndsAt = nextEnd;
    } else {
      sub.currentPeriodEnd = nextEnd;
    }
  }

  await sub.save();

  if (status === 'active' || status === 'trial' || status === 'suspended') {
    await Restaurant.findByIdAndUpdate(sub.restaurantId, { $set: { status } });
  }

  res.json({ success: true, subscription: sub });
});

export const recordSubscriptionPayment = asyncHandler(async (req, res) => {
  const { subscriptionId } = req.params;
  const { amountINR, method = 'razorpay', billingCycle, extendDays } = req.body;

  const sub = await Subscription.findById(subscriptionId);
  if (!sub) throw new ApiError(404, 'Subscription not found');

  const effectiveCycle = billingCycle || sub.billingCycle || 'monthly';
  const daysToAdd = Number(extendDays) > 0 ? Number(extendDays) : effectiveCycle === 'annual' ? 365 : 30;
  const paidAmount = Number(amountINR) > 0 ? Number(amountINR) : sub.amountINR;

  const baseTime = Math.max(Date.now(), new Date(sub.currentPeriodEnd || Date.now()).getTime());
  sub.billingCycle = effectiveCycle;
  sub.status = 'active';
  sub.lastPaymentDate = new Date();
  sub.currentPeriodEnd = new Date(baseTime + daysToAdd * 24 * 60 * 60 * 1000);
  await sub.save();

  await Restaurant.findByIdAndUpdate(sub.restaurantId, { $set: { status: 'active' } });

  const payment = await Payment.create({
    restaurantId: sub.restaurantId,
    subscriptionId: sub._id,
    paymentCategory: 'subscription',
    amountINR: paidAmount,
    method,
    status: 'captured',
    razorpayOrderId: method === 'razorpay' ? `order_sub_${crypto.randomBytes(4).toString('hex')}` : '',
    razorpayPaymentId: method === 'razorpay' ? `pay_sub_${crypto.randomBytes(4).toString('hex')}` : '',
    receipt: `sub_${sub.planName.toLowerCase()}_${Date.now().toString().slice(-5)}`,
    paidAt: new Date(),
  });

  res.status(201).json({ success: true, subscription: sub, payment });
});

export const upsertPricingPlan = asyncHandler(async (req, res) => {
  const { planId } = req.params;
  const plan = await Plan.findByIdAndUpdate(
    planId,
    { $set: req.body },
    { new: true, runValidators: true }
  );
  if (!plan) throw new ApiError(404, 'Plan not found');
  res.json({ success: true, plan });
});

export const toggleUserStatusByAdmin = asyncHandler(async (req, res) => {
  const user = await User.findById(req.params.userId).select('-password');
  if (!user) throw new ApiError(404, 'User not found');
  user.isActive = typeof req.body.isActive === 'boolean' ? req.body.isActive : !user.isActive;
  await user.save({ validateBeforeSave: false });
  res.json({ success: true, user });
});
