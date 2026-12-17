import Restaurant from '../models/Restaurant.js';
import Branch from '../models/Branch.js';
import Table from '../models/Table.js';
import QRCode from '../models/QRCode.js';
import Category from '../models/Category.js';
import MenuItem from '../models/MenuItem.js';
import AddOn from '../models/AddOn.js';
import Order from '../models/Order.js';
import ServiceRequest from '../models/ServiceRequest.js';
import Payment from '../models/Payment.js';
import Invoice from '../models/Invoice.js';
import Review from '../models/Review.js';
import User, { USER_ROLES } from '../models/User.js';
import StaffAssignment from '../models/StaffAssignment.js';
import Subscription, { Plan } from '../models/Subscription.js';
import { ApiError, asyncHandler } from '../middleware/errorHandler.js';
import { uploadImageBuffer } from '../config/cloudinary.js';
import { createRazorpayOrder, verifyRazorpaySignature } from '../config/razorpay.js';
import { evaluateSubscriptionAccess } from '../utils/subscriptionGuard.js';
import {
  buildFullQrUrl,
  buildPrintableCardPDF,
  createOrRegenerateTableQR,
  generateQrBuffer,
  generateQrDataUrl,
  streamAllQrZip,
} from '../services/qrService.js';
import { emitToRoom } from '../sockets/index.js';

const slugify = (s) =>
  s
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

// 1. Overview & Analytics
export const getOwnerOverview = asyncHandler(async (req, res) => {
  const restaurantId = req.tenantId;
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);

  const [
    restaurant,
    orders,
    todayOrders,
    tables,
    requests,
    payments,
    reviews,
    staff,
  ] = await Promise.all([
    Restaurant.findById(restaurantId),
    Order.find({ restaurantId }).sort({ createdAt: -1 }),
    Order.find({ restaurantId, createdAt: { $gte: startOfToday } }),
    Table.find({ restaurantId, isActive: true }).sort({ tableNumber: 1 }),
    ServiceRequest.find({ restaurantId }).sort({ createdAt: -1 }).limit(100),
    Payment.find({ restaurantId, status: 'captured', paymentCategory: 'order' }).sort({ createdAt: -1 }),
    Review.find({ restaurantId }).sort({ createdAt: -1 }).limit(20),
    User.find({ restaurantId, role: { $ne: 'super_admin' } }).select('-password'),
  ]);

  const validOrders = orders.filter((o) => o.status !== 'cancelled');
  const totalRevenue = validOrders.reduce((acc, o) => acc + (o.totalAmountINR || 0), 0);
  const completedOrdersCount = orders.filter((o) => ['completed', 'served'].includes(o.status)).length;
  const pendingOrdersCount = orders.filter((o) =>
    ['new', 'accepted', 'preparing', 'ready'].includes(o.status)
  ).length;
  const activeTablesCount = tables.filter((t) => t.status === 'occupied').length;
  const avgOrderValue = validOrders.length ? Math.round(totalRevenue / validOrders.length) : 0;

  // Popular food items aggregation
  const dishCounts = {};
  for (const order of validOrders) {
    for (const item of order.items || []) {
      if (!dishCounts[item.name]) {
        dishCounts[item.name] = { name: item.name, quantity: 0, revenue: 0, isVeg: item.isVeg };
      }
      dishCounts[item.name].quantity += item.quantity;
      dishCounts[item.name].revenue += item.lineTotalINR;
    }
  }
  const popularItems = Object.values(dishCounts)
    .sort((a, b) => b.quantity - a.quantity)
    .slice(0, 8);

  // Peak hours chart data
  const hourBuckets = Array.from({ length: 14 }, (_, idx) => {
    const hour = idx + 10; // 10 AM to 11 PM
    const label = hour === 12 ? '12 PM' : hour > 12 ? `${hour - 12} PM` : `${hour} AM`;
    return { hour, label, orders: 0, revenue: 0 };
  });
  for (const o of validOrders) {
    const hr = new Date(o.createdAt).getHours();
    const bucket = hourBuckets.find((b) => b.hour === hr);
    if (bucket) {
      bucket.orders += 1;
      bucket.revenue += Math.round(o.totalAmountINR);
    }
  }

  // Daily revenue (last 7 days)
  const dailyMap = new Map();
  for (let i = 6; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const key = d.toISOString().slice(0, 10);
    dailyMap.set(key, {
      date: d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric' }),
      revenue: 0,
      orders: 0,
    });
  }
  for (const o of validOrders) {
    const key = new Date(o.createdAt).toISOString().slice(0, 10);
    if (dailyMap.has(key)) {
      const entry = dailyMap.get(key);
      entry.revenue += Math.round(o.totalAmountINR);
      entry.orders += 1;
    }
  }

  // Service request stats
  const requestStats = {
    total: requests.length,
    pending: requests.filter((r) => r.status === 'pending').length,
    escalated: requests.filter((r) => r.escalatedToReceptionist).length,
    completed: requests.filter((r) => r.status === 'completed').length,
    byType: ['water', 'waiter', 'bill', 'cleaning', 'other'].map((type) => ({
      type,
      count: requests.filter((r) => r.type === type).length,
    })),
  };

  // Staff performance
  const staffPerformance = staff
    .filter((s) => s.role === 'waiter')
    .map((w) => {
      const handled = requests.filter((r) => String(r.assignedWaiterId) === String(w._id));
      const completed = handled.filter((r) => r.status === 'completed').length;
      return {
        _id: w._id,
        name: w.name,
        handled: handled.length,
        completed,
        isAvailable: w.isAvailable,
      };
    });

  const avgRating = reviews.length
    ? Number((reviews.reduce((a, r) => a + r.rating, 0) / reviews.length).toFixed(1))
    : 4.8;

  const branchesCount = await Branch.countDocuments({ restaurantId });
  const subAccess = req.subscriptionAccess || (await evaluateSubscriptionAccess(restaurantId));

  res.json({
    success: true,
    restaurant,
    subscription: subAccess.subscription
      ? {
          ...subAccess.subscription.toObject(),
          daysLeft: subAccess.daysLeft,
          isExpired: !subAccess.isValid,
          entitlements: subAccess.entitlements,
        }
      : null,
    entitlements: subAccess.entitlements,
    usage: {
      tablesCount: tables.length,
      branchesCount,
      staffCount: staff.length,
    },
    metrics: {
      totalRevenue: Math.round(totalRevenue),
      todaysOrders: todayOrders.length,
      totalOrders: orders.length,
      activeTables: activeTablesCount,
      totalTables: tables.length,
      pendingOrders: pendingOrdersCount,
      completedOrders: completedOrdersCount,
      avgOrderValue,
      avgRating,
      cashPayments: payments.filter((p) => p.method === 'cash').reduce((a, p) => a + p.amountINR, 0),
      onlinePayments: payments.filter((p) => p.method !== 'cash').reduce((a, p) => a + p.amountINR, 0),
    },
    popularItems,
    peakHours: hourBuckets,
    dailyRevenue: Array.from(dailyMap.values()),
    requestStats,
    staffPerformance,
    reviews,
  });
});

// 1B. Self-Service Subscription Renewal & Plan Upgrade
export const initiateSubscriptionRenewal = asyncHandler(async (req, res) => {
  const { planName = 'Professional', billingCycle = 'monthly' } = req.body;
  const plan = await Plan.findOne({ name: planName, isActive: true });
  if (!plan) {
    throw new ApiError(404, `Subscription plan "${planName}" not found`);
  }

  const cycle = billingCycle === 'annual' ? 'annual' : 'monthly';
  const amountINR =
    cycle === 'annual' ? plan.annualPriceINR || plan.monthlyPriceINR * 10 : plan.monthlyPriceINR;
  const receipt = `sub_${String(req.tenantId).slice(-6)}_${Date.now()}`;

  const rzpOrder = await createRazorpayOrder({
    amountINR,
    receipt,
    notes: {
      restaurantId: String(req.tenantId),
      planName: plan.name,
      billingCycle: cycle,
    },
  });

  const payment = await Payment.create({
    restaurantId: req.tenantId,
    paymentCategory: 'subscription',
    amountINR,
    method: 'razorpay',
    status: 'created',
    razorpayOrderId: rzpOrder.id,
    receipt,
    notes: `${plan.name} (${cycle}) subscription renewal`,
  });

  res.json({
    success: true,
    razorpayOrder: rzpOrder,
    paymentId: payment._id,
    plan,
    billingCycle: cycle,
    amountINR,
  });
});

export const verifySubscriptionRenewal = asyncHandler(async (req, res) => {
  const {
    razorpayOrderId,
    razorpayPaymentId,
    razorpaySignature,
    planName = 'Professional',
    billingCycle = 'monthly',
  } = req.body;

  const isValid = verifyRazorpaySignature({
    razorpayOrderId,
    razorpayPaymentId,
    razorpaySignature,
  });
  if (!isValid) {
    throw new ApiError(400, 'Subscription payment signature verification failed');
  }

  const plan = await Plan.findOne({ name: planName });
  if (!plan) {
    throw new ApiError(404, 'Selected subscription plan not found');
  }

  const cycle = billingCycle === 'annual' ? 'annual' : 'monthly';
  const amountINR =
    cycle === 'annual' ? plan.annualPriceINR || plan.monthlyPriceINR * 10 : plan.monthlyPriceINR;

  const payment = await Payment.findOneAndUpdate(
    { restaurantId: req.tenantId, razorpayOrderId },
    {
      $set: {
        status: 'captured',
        razorpayPaymentId,
        razorpaySignature,
        paidAt: new Date(),
        notes: `${plan.name} (${cycle}) subscription active`,
      },
    },
    { new: true }
  );

  const now = new Date();
  const existingSub = await Subscription.findOne({ restaurantId: req.tenantId }).sort({ createdAt: -1 });
  const hasRemainingDays =
    existingSub &&
    existingSub.status === 'active' &&
    existingSub.planName === plan.name &&
    existingSub.currentPeriodEnd &&
    new Date(existingSub.currentPeriodEnd) > now;

  const baseDate = hasRemainingDays ? new Date(existingSub.currentPeriodEnd) : now;
  const daysToAdd = cycle === 'annual' ? 365 : 30;
  const newEnd = new Date(baseDate.getTime() + daysToAdd * 86400000);

  let subscription;
  if (existingSub) {
    existingSub.planId = plan._id;
    existingSub.planName = plan.name;
    existingSub.billingCycle = cycle;
    existingSub.status = 'active';
    existingSub.amountINR = amountINR;
    existingSub.currentPeriodStart = now;
    existingSub.currentPeriodEnd = newEnd;
    existingSub.lastPaymentAt = now;
    subscription = await existingSub.save();
  } else {
    subscription = await Subscription.create({
      restaurantId: req.tenantId,
      planId: plan._id,
      planName: plan.name,
      billingCycle: cycle,
      status: 'active',
      amountINR,
      currentPeriodStart: now,
      currentPeriodEnd: newEnd,
      lastPaymentAt: now,
    });
  }

  await Restaurant.findByIdAndUpdate(req.tenantId, {
    $set: { status: 'active', subscriptionId: subscription._id },
  });

  const access = await evaluateSubscriptionAccess(req.tenantId);

  res.json({
    success: true,
    message: `${plan.name} subscription renewed successfully!`,
    payment,
    subscription: {
      ...subscription.toObject(),
      daysLeft: access.daysLeft,
      expiresAt: access.expiresAt,
      isExpired: !access.isValid,
      entitlements: access.entitlements,
    },
  });
});

// 2. Restaurant Profile & Media Upload
export const updateRestaurantProfile = asyncHandler(async (req, res) => {
  const allowedFields = [
    'name',
    'tagline',
    'description',
    'cuisine',
    'phone',
    'email',
    'address',
    'gstNumber',
    'fssaiLicense',
    'taxRatePercent',
    'serviceChargePercent',
    'themeColor',
    'logo',
    'coverImage',
    'settings',
  ];
  const updates = {};
  for (const key of allowedFields) {
    if (req.body[key] !== undefined) updates[key] = req.body[key];
  }

  const restaurant = await Restaurant.findByIdAndUpdate(
    req.tenantId,
    { $set: updates },
    { new: true, runValidators: true }
  );
  res.json({ success: true, restaurant });
});

export const uploadMedia = asyncHandler(async (req, res) => {
  if (!req.file) {
    throw new ApiError(400, 'No image file provided');
  }
  const folder = req.body.folder || `tableflow/${req.tenantId}`;
  const uploaded = await uploadImageBuffer(req.file, folder);

  if (uploaded?.provider === 'local' && uploaded.url?.startsWith('/')) {
    const forwardedHost = req.headers?.['x-forwarded-host'];
    const host = (forwardedHost ? String(forwardedHost).split(',')[0].trim() : req.get?.('host')) || '';
    if (host && !/localhost|127\.0\.0\.1/i.test(host)) {
      const proto = req.headers?.['x-forwarded-proto']
        ? String(req.headers['x-forwarded-proto']).split(',')[0].trim()
        : req.protocol || 'https';
      uploaded.url = `${proto}://${host}${uploaded.url}`;
    }
  }

  res.json({ success: true, ...uploaded });
});

// 3. Branches CRUD
export const getBranches = asyncHandler(async (req, res) => {
  const branches = await Branch.find({ restaurantId: req.tenantId }).sort({ isMain: -1, createdAt: 1 });
  res.json({ success: true, branches });
});

export const createBranch = asyncHandler(async (req, res) => {
  const { name, code, address, city, phone, isMain = false } = req.body;
  const subAccess = req.subscriptionAccess || (await evaluateSubscriptionAccess(req.tenantId));
  const entitlements = subAccess.entitlements;

  if (!entitlements.multiBranch) {
    throw new ApiError(
      403,
      `Multi-branch management is unavailable on the ${subAccess.subscription?.planName || 'Starter'} plan. Upgrade to Professional or Enterprise.`,
      { code: 'PLAN_UPGRADE_REQUIRED', feature: 'multiBranch' }
    );
  }
  const existingBranches = await Branch.countDocuments({ restaurantId: req.tenantId });
  if (entitlements.maxBranches && existingBranches >= entitlements.maxBranches) {
    throw new ApiError(
      403,
      `Branch limit reached (${entitlements.maxBranches} max on ${subAccess.subscription?.planName || 'Starter'}). Please upgrade your plan.`,
      { code: 'PLAN_LIMIT_REACHED', feature: 'maxBranches' }
    );
  }

  const branch = await Branch.create({
    restaurantId: req.tenantId,
    name,
    code: code || slugify(name).slice(0, 6).toUpperCase(),
    address,
    city,
    phone,
    isMain,
  });
  res.status(201).json({ success: true, branch });
});

export const updateBranch = asyncHandler(async (req, res) => {
  const branch = await Branch.findOneAndUpdate(
    { _id: req.params.branchId, restaurantId: req.tenantId },
    { $set: req.body },
    { new: true }
  );
  if (!branch) throw new ApiError(404, 'Branch not found');
  res.json({ success: true, branch });
});

export const deleteBranch = asyncHandler(async (req, res) => {
  const branch = await Branch.findOneAndDelete({ _id: req.params.branchId, restaurantId: req.tenantId });
  if (!branch) throw new ApiError(404, 'Branch not found');
  res.json({ success: true, message: 'Branch removed' });
});

// 4. Tables & QR Management
export const getTablesAndQRs = asyncHandler(async (req, res) => {
  const [tables, qrs] = await Promise.all([
    Table.find({ restaurantId: req.tenantId })
      .populate('assignedWaiterId', 'name email isAvailable')
      .populate('activeOrderId', 'orderNumber status totalAmountINR paymentStatus')
      .sort({ tableNumber: 1 }),
    QRCode.find({ restaurantId: req.tenantId }).sort({ tableNumber: 1 }),
  ]);

  const qrMap = new Map(qrs.map((q) => [String(q.tableId), q]));
  const enriched = await Promise.all(
    tables.map(async (t) => {
      const qr = qrMap.get(String(t._id)) || null;
      if (!qr) {
        return { ...t.toObject(), qrCode: null };
      }
      const fullUrl = buildFullQrUrl(qr.targetPath, req);
      // Dynamically ensure the displayed QR image matches the live public domain (not a stale localhost URL)
      const qrDataUrl = await generateQrDataUrl(fullUrl);
      return {
        ...t.toObject(),
        qrCode: {
          ...qr.toObject(),
          qrDataUrl,
          fullUrl,
        },
      };
    })
  );

  res.json({ success: true, tables: enriched });
});

export const createTable = asyncHandler(async (req, res) => {
  const { tableNumber, label, capacity = 4, floorZone = 'Main Dining', branchId = null } = req.body;
  const subAccess = req.subscriptionAccess || (await evaluateSubscriptionAccess(req.tenantId));
  const entitlements = subAccess.entitlements;
  const existingTables = await Table.countDocuments({ restaurantId: req.tenantId });

  if (entitlements.maxTables && existingTables >= entitlements.maxTables) {
    throw new ApiError(
      403,
      `Table limit reached (${entitlements.maxTables} tables max on ${subAccess.subscription?.planName || 'Starter'} plan). Upgrade to add more tables.`,
      { code: 'PLAN_LIMIT_REACHED', feature: 'maxTables' }
    );
  }

  const restaurant = await Restaurant.findById(req.tenantId);

  const table = await Table.create({
    restaurantId: req.tenantId,
    branchId,
    tableNumber: Number(tableNumber),
    label: label || `Table ${tableNumber}`,
    capacity: Number(capacity),
    floorZone,
  });

  const qrDoc = await createOrRegenerateTableQR({ restaurant, table, req });
  emitToRoom(`restaurant:${req.tenantId}:receptionist`, 'table:updated', { table });

  res.status(201).json({
    success: true,
    table: {
      ...table.toObject(),
      qrCode: { ...qrDoc.toObject(), fullUrl: buildFullQrUrl(qrDoc.targetPath, req) },
    },
  });
});

export const updateTable = asyncHandler(async (req, res) => {
  const table = await Table.findOneAndUpdate(
    { _id: req.params.tableId, restaurantId: req.tenantId },
    { $set: req.body },
    { new: true }
  );
  if (!table) throw new ApiError(404, 'Table not found');
  emitToRoom(`restaurant:${req.tenantId}:receptionist`, 'table:updated', { table });
  res.json({ success: true, table });
});

export const deleteTable = asyncHandler(async (req, res) => {
  const table = await Table.findOneAndDelete({ _id: req.params.tableId, restaurantId: req.tenantId });
  if (!table) throw new ApiError(404, 'Table not found');
  await QRCode.deleteMany({ tableId: table._id, restaurantId: req.tenantId });
  res.json({ success: true, message: 'Table and QR code deleted' });
});

export const regenerateTableQR = asyncHandler(async (req, res) => {
  const [restaurant, table] = await Promise.all([
    Restaurant.findById(req.tenantId),
    Table.findOne({ _id: req.params.tableId, restaurantId: req.tenantId }),
  ]);
  if (!table) throw new ApiError(404, 'Table not found');

  const qrDoc = await createOrRegenerateTableQR({ restaurant, table, regenerate: true, req });
  res.json({
    success: true,
    qrCode: { ...qrDoc.toObject(), fullUrl: buildFullQrUrl(qrDoc.targetPath, req) },
  });
});

export const downloadSingleQR = asyncHandler(async (req, res) => {
  const { tableId } = req.params;
  const format = (req.query.format || 'png').toLowerCase();

  const [restaurant, table] = await Promise.all([
    Restaurant.findById(req.tenantId),
    Table.findOne({ _id: tableId, restaurantId: req.tenantId }),
  ]);
  if (!table) throw new ApiError(404, 'Table not found');

  const qrDoc = await createOrRegenerateTableQR({ restaurant, table, regenerate: false, req });

  if (format === 'pdf') {
    const subAccess = req.subscriptionAccess || (await evaluateSubscriptionAccess(req.tenantId));
    if (!subAccess.entitlements?.pdfAndZipQr) {
      throw new ApiError(
        403,
        `Printable PDF QR cards require Professional or Enterprise plan.`,
        { code: 'PLAN_UPGRADE_REQUIRED', feature: 'pdfAndZipQr' }
      );
    }
    const pdfBuffer = await buildPrintableCardPDF({ restaurant, table, qrDoc, req });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${restaurant.slug}-table-${table.tableNumber}-card.pdf"`
    );
    return res.send(pdfBuffer);
  }

  const pngBuffer = await generateQrBuffer(buildFullQrUrl(qrDoc.targetPath, req));
  res.setHeader('Content-Type', 'image/png');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="${restaurant.slug}-table-${table.tableNumber}-qr.png"`
  );
  return res.send(pngBuffer);
});

export const downloadAllQRZip = asyncHandler(async (req, res) => {
  const subAccess = req.subscriptionAccess || (await evaluateSubscriptionAccess(req.tenantId));
  if (!subAccess.entitlements?.pdfAndZipQr) {
    throw new ApiError(
      403,
      `Bulk ZIP QR export requires the Professional or Enterprise plan.`,
      { code: 'PLAN_UPGRADE_REQUIRED', feature: 'pdfAndZipQr' }
    );
  }
  const [restaurant, tables] = await Promise.all([
    Restaurant.findById(req.tenantId),
    Table.find({ restaurantId: req.tenantId, isActive: true }).sort({ tableNumber: 1 }),
  ]);

  const tablesWithQr = [];
  for (const table of tables) {
    const qrDoc = await createOrRegenerateTableQR({ restaurant, table, regenerate: false, req });
    tablesWithQr.push({ table, qrDoc });
  }

  await streamAllQrZip({ restaurant, tablesWithQr, res, req });
});

// 5. Menu, Categories & Add-ons CRUD
export const getMenuCatalog = asyncHandler(async (req, res) => {
  const [categories, items, addOns] = await Promise.all([
    Category.find({ restaurantId: req.tenantId }).sort({ sortOrder: 1, name: 1 }),
    MenuItem.find({ restaurantId: req.tenantId }).populate('categoryId', 'name').populate('addOnIds'),
    AddOn.find({ restaurantId: req.tenantId }).sort({ name: 1 }),
  ]);
  res.json({ success: true, categories, items, addOns });
});

export const createCategory = asyncHandler(async (req, res) => {
  const { name, description = '', image = '', sortOrder = 0 } = req.body;
  const slug = slugify(name);
  const category = await Category.create({
    restaurantId: req.tenantId,
    name,
    slug,
    description,
    image,
    sortOrder,
  });
  res.status(201).json({ success: true, category });
});

export const updateCategory = asyncHandler(async (req, res) => {
  const updates = { ...req.body };
  if (updates.name) updates.slug = slugify(updates.name);
  const category = await Category.findOneAndUpdate(
    { _id: req.params.categoryId, restaurantId: req.tenantId },
    { $set: updates },
    { new: true }
  );
  if (!category) throw new ApiError(404, 'Category not found');
  res.json({ success: true, category });
});

export const deleteCategory = asyncHandler(async (req, res) => {
  const category = await Category.findOneAndDelete({
    _id: req.params.categoryId,
    restaurantId: req.tenantId,
  });
  if (!category) throw new ApiError(404, 'Category not found');
  res.json({ success: true, message: 'Category deleted' });
});

export const createMenuItem = asyncHandler(async (req, res) => {
  const item = await MenuItem.create({
    ...req.body,
    restaurantId: req.tenantId,
  });
  const populated = await MenuItem.findById(item._id).populate('categoryId', 'name').populate('addOnIds');
  res.status(201).json({ success: true, item: populated });
});

export const updateMenuItem = asyncHandler(async (req, res) => {
  const item = await MenuItem.findOneAndUpdate(
    { _id: req.params.itemId, restaurantId: req.tenantId },
    { $set: req.body },
    { new: true }
  )
    .populate('categoryId', 'name')
    .populate('addOnIds');
  if (!item) throw new ApiError(404, 'Menu item not found');
  res.json({ success: true, item });
});

export const deleteMenuItem = asyncHandler(async (req, res) => {
  const item = await MenuItem.findOneAndDelete({
    _id: req.params.itemId,
    restaurantId: req.tenantId,
  });
  if (!item) throw new ApiError(404, 'Menu item not found');
  res.json({ success: true, message: 'Menu item deleted' });
});

export const createAddOn = asyncHandler(async (req, res) => {
  const addOn = await AddOn.create({ ...req.body, restaurantId: req.tenantId });
  res.status(201).json({ success: true, addOn });
});

export const updateAddOn = asyncHandler(async (req, res) => {
  const addOn = await AddOn.findOneAndUpdate(
    { _id: req.params.addOnId, restaurantId: req.tenantId },
    { $set: req.body },
    { new: true }
  );
  if (!addOn) throw new ApiError(404, 'Add-on not found');
  res.json({ success: true, addOn });
});

export const deleteAddOn = asyncHandler(async (req, res) => {
  await AddOn.findOneAndDelete({ _id: req.params.addOnId, restaurantId: req.tenantId });
  res.json({ success: true, message: 'Add-on deleted' });
});

// 6. Staff Management
export const getStaffList = asyncHandler(async (req, res) => {
  const [staff, assignments] = await Promise.all([
    User.find({ restaurantId: req.tenantId, role: { $ne: 'super_admin' } })
      .select('-password')
      .sort({ createdAt: -1 }),
    StaffAssignment.find({ restaurantId: req.tenantId }).populate('tableIds', 'tableNumber label'),
  ]);

  const assignMap = new Map(assignments.map((a) => [String(a.waiterId), a]));
  const enriched = staff.map((s) => ({
    ...s.toObject(),
    assignment: assignMap.get(String(s._id)) || null,
  }));

  res.json({ success: true, staff: enriched });
});

export const createStaffMember = asyncHandler(async (req, res) => {
  const { name, email, password, phone, role, shift = 'Full Day', permissions = [], branchId = null } = req.body;
  if (!USER_ROLES.includes(role) || role === 'super_admin') {
    throw new ApiError(400, 'Invalid staff role');
  }
  const subAccess = req.subscriptionAccess || (await evaluateSubscriptionAccess(req.tenantId));
  const entitlements = subAccess.entitlements;

  if (role === 'receptionist' && !entitlements.receptionistDesk) {
    throw new ApiError(
      403,
      `Receptionist Desk role requires the Professional or Enterprise plan.`,
      { code: 'PLAN_UPGRADE_REQUIRED', feature: 'receptionistDesk' }
    );
  }
  const staffCount = await User.countDocuments({
    restaurantId: req.tenantId,
    role: { $ne: 'super_admin' },
  });
  if (entitlements.maxStaff && staffCount >= entitlements.maxStaff) {
    throw new ApiError(
      403,
      `Staff limit reached (${entitlements.maxStaff} accounts max on ${subAccess.subscription?.planName || 'Starter'} plan). Upgrade to add more staff.`,
      { code: 'PLAN_LIMIT_REACHED', feature: 'maxStaff' }
    );
  }

  const existing = await User.findOne({ email: email.toLowerCase() });
  if (existing) throw new ApiError(409, 'Email is already registered');

  const user = await User.create({
    name,
    email: email.toLowerCase(),
    password: password || 'Staff@123',
    phone,
    role,
    shift,
    permissions,
    restaurantId: req.tenantId,
    branchId,
  });

  res.status(201).json({
    success: true,
    staff: {
      _id: user._id,
      name: user.name,
      email: user.email,
      phone: user.phone,
      role: user.role,
      shift: user.shift,
      isActive: user.isActive,
      isAvailable: user.isAvailable,
      permissions: user.permissions,
    },
  });
});

export const updateStaffMember = asyncHandler(async (req, res) => {
  const allowed = ['name', 'phone', 'role', 'isActive', 'isAvailable', 'shift', 'permissions', 'branchId'];
  const updates = {};
  for (const k of allowed) {
    if (req.body[k] !== undefined) updates[k] = req.body[k];
  }
  const user = await User.findOneAndUpdate(
    { _id: req.params.staffId, restaurantId: req.tenantId },
    { $set: updates },
    { new: true }
  ).select('-password');
  if (!user) throw new ApiError(404, 'Staff member not found');
  res.json({ success: true, staff: user });
});

export const assignWaiterTables = asyncHandler(async (req, res) => {
  const { waiterId, tableIds = [], shiftName = 'Main Shift' } = req.body;
  const waiter = await User.findOne({ _id: waiterId, restaurantId: req.tenantId, role: 'waiter' });
  if (!waiter) throw new ApiError(404, 'Waiter not found');

  // Update table.assignedWaiterId pointers
  await Table.updateMany(
    { restaurantId: req.tenantId, assignedWaiterId: waiter._id },
    { $set: { assignedWaiterId: null } }
  );
  if (tableIds.length > 0) {
    await Table.updateMany(
      { restaurantId: req.tenantId, _id: { $in: tableIds } },
      { $set: { assignedWaiterId: waiter._id } }
    );
  }

  const assignment = await StaffAssignment.findOneAndUpdate(
    { restaurantId: req.tenantId, waiterId: waiter._id },
    { $set: { tableIds, shiftName, isActive: true, assignedBy: req.user._id } },
    { upsert: true, new: true }
  ).populate('tableIds', 'tableNumber label');

  res.json({ success: true, assignment });
});

// 7. Financial Management & Date-Range Bills Report
export const getFinancialRecords = asyncHandler(async (req, res) => {
  const { range = '7d', dateFrom, dateTo, method = 'all' } = req.query;

  const now = new Date();
  let startDate = null;
  let endDate = now;

  if (dateFrom || dateTo) {
    if (dateFrom) startDate = new Date(`${dateFrom}T00:00:00.000Z`);
    if (dateTo) endDate = new Date(`${dateTo}T23:59:59.999Z`);
  } else if (range && range !== 'all') {
    const daysMap = {
      '1d': 1,
      '7d': 7,
      '15d': 15,
      '30d': 30,
      '90d': 90,
      '1y': 365,
      '365d': 365,
    };
    const days = daysMap[String(range).toLowerCase()] || Number(range);
    if (Number.isFinite(days) && days > 0) {
      startDate = new Date(now.getTime() - days * 86400000);
    }
  }

  const invoiceDateFilter = {};
  const orderDateFilter = {};
  if (startDate || (dateTo && endDate)) {
    if (startDate) {
      invoiceDateFilter.$gte = startDate;
      orderDateFilter.$gte = startDate;
    }
    if (endDate) {
      invoiceDateFilter.$lte = endDate;
      orderDateFilter.$lte = endDate;
    }
  }

  const invoiceQuery = { restaurantId: req.tenantId };
  if (Object.keys(invoiceDateFilter).length) invoiceQuery.issuedAt = invoiceDateFilter;
  if (method && method !== 'all') invoiceQuery.paymentMethod = method;

  const orderQuery = { restaurantId: req.tenantId, status: { $ne: 'cancelled' } };
  if (Object.keys(orderDateFilter).length) orderQuery.createdAt = orderDateFilter;
  if (method && method !== 'all') orderQuery.paymentMethod = method;

  const [orders, payments, invoices] = await Promise.all([
    Order.find(orderQuery).sort({ createdAt: -1 }).limit(500),
    Payment.find({
      restaurantId: req.tenantId,
      paymentCategory: 'order',
      ...(Object.keys(orderDateFilter).length ? { createdAt: orderDateFilter } : {}),
    })
      .sort({ createdAt: -1 })
      .limit(500),
    Invoice.find(invoiceQuery)
      .populate('orderId', 'orderNumber status paymentStatus')
      .sort({ issuedAt: -1 })
      .limit(500),
  ]);

  let totalBilledINR = 0;
  let onlinePaidINR = 0;
  let cashPaidINR = 0;
  let totalTaxINR = 0;

  for (const inv of invoices) {
    const amt = Number(inv.grandTotalINR || 0);
    totalBilledINR += amt;
    totalTaxINR += Number(inv.cgstINR || 0) + Number(inv.sgstINR || 0);
    if (inv.paymentMethod === 'cash') {
      cashPaidINR += amt;
    } else {
      onlinePaidINR += amt;
    }
  }

  res.json({
    success: true,
    range,
    summary: {
      billCount: invoices.length,
      totalBilledINR: Number(totalBilledINR.toFixed(2)),
      onlinePaidINR: Number(onlinePaidINR.toFixed(2)),
      cashPaidINR: Number(cashPaidINR.toFixed(2)),
      totalTaxINR: Number(totalTaxINR.toFixed(2)),
    },
    orders,
    payments,
    invoices,
  });
});
