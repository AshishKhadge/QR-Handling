import crypto from 'crypto';
import Restaurant from '../models/Restaurant.js';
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
import StaffAssignment from '../models/StaffAssignment.js';
import User from '../models/User.js';
import { Plan } from '../models/Subscription.js';
import { ApiError, asyncHandler } from '../middleware/errorHandler.js';
import { dispatchNotification } from '../services/notificationService.js';
import { scheduleRequestEscalation } from '../services/escalationService.js';
import { createRazorpayOrder, verifyRazorpaySignature } from '../config/razorpay.js';
import { createInvoiceForOrder } from '../services/invoiceService.js';
import { emitToRoom } from '../sockets/index.js';
import { evaluateSubscriptionAccess } from '../utils/subscriptionGuard.js';

const assertCustomerSubscriptionActive = async (restaurantOrId) => {
  const restaurantId = restaurantOrId?._id || restaurantOrId;
  const subAccess = await evaluateSubscriptionAccess(restaurantId);
  if (!subAccess.isValid) {
    const err = new ApiError(
      402,
      'Digital ordering is temporarily paused for this restaurant pending subscription renewal.',
      {
        code: subAccess.code || 'SUBSCRIPTION_EXPIRED',
        restaurantName: restaurantOrId?.name || null,
        planName: subAccess.subscription?.planName || null,
        expiresAt: subAccess.expiresAt,
      }
    );
    err.code = subAccess.code || 'SUBSCRIPTION_EXPIRED';
    throw err;
  }
  return subAccess;
};

export const getPublicPlans = asyncHandler(async (req, res) => {
  const plans = await Plan.find({ isActive: true }).sort({ sortOrder: 1 });
  res.json({ success: true, plans });
});

export const getDemoShowcase = asyncHandler(async (req, res) => {
  const restaurant = await Restaurant.findOne({ slug: 'royal-spice' }) || (await Restaurant.findOne({ status: { $ne: 'suspended' } }));
  if (!restaurant) {
    return res.json({ success: true, restaurant: null, tables: [], categories: [], menuItems: [], orders: [] });
  }

  const [tables, categories, menuItems, orders] = await Promise.all([
    Table.find({ restaurantId: restaurant._id, isActive: true }).sort({ tableNumber: 1 }),
    Category.find({ restaurantId: restaurant._id, isActive: true }).sort({ sortOrder: 1 }),
    MenuItem.find({ restaurantId: restaurant._id, isAvailable: true }).populate('addOnIds').limit(18),
    Order.find({ restaurantId: restaurant._id }).sort({ createdAt: -1 }).limit(8),
  ]);

  res.json({
    success: true,
    restaurant,
    tables,
    categories,
    menuItems,
    orders,
  });
});

export const resolveQrToken = asyncHandler(async (req, res) => {
  const { token } = req.params;
  const qrDoc = await QRCode.findOne({ codeToken: token, isActive: true });
  if (!qrDoc) {
    throw new ApiError(404, 'QR code not found or has been deactivated');
  }
  const restaurant = await Restaurant.findById(qrDoc.restaurantId).select('slug name');
  if (!restaurant) {
    throw new ApiError(404, 'Restaurant not found');
  }
  qrDoc.scanCount += 1;
  qrDoc.lastScannedAt = new Date();
  await qrDoc.save();

  res.json({
    success: true,
    restaurantSlug: restaurant.slug,
    tableId: qrDoc.tableId,
    targetPath: qrDoc.targetPath,
  });
});

export const getTableOrderingContext = asyncHandler(async (req, res) => {
  const { restaurantSlug, tableId } = req.params;

  const restaurant = await Restaurant.findOne({ slug: restaurantSlug.toLowerCase() });
  if (!restaurant) {
    throw new ApiError(404, 'Restaurant not found');
  }
  if (restaurant.status === 'suspended') {
    throw new ApiError(403, 'This restaurant is temporarily unavailable');
  }

  const subAccess = await assertCustomerSubscriptionActive(restaurant);

  let table = null;
  if (/^\d+$/.test(tableId)) {
    table = await Table.findOne({ restaurantId: restaurant._id, tableNumber: Number(tableId) });
  } else {
    table = await Table.findOne({ _id: tableId, restaurantId: restaurant._id });
  }
  if (!table) {
    throw new ApiError(404, 'Table not found for this restaurant');
  }

  // Track QR scan if requested
  if (req.query.scan === '1') {
    await QRCode.findOneAndUpdate(
      { restaurantId: restaurant._id, tableId: table._id },
      { $inc: { scanCount: 1 }, $set: { lastScannedAt: new Date() } }
    );
  }

  const [categories, menuItems, addOns, reviews] = await Promise.all([
    Category.find({ restaurantId: restaurant._id, isActive: true }).sort({ sortOrder: 1 }),
    MenuItem.find({ restaurantId: restaurant._id }).populate('addOnIds').sort({ isPopular: -1, name: 1 }),
    AddOn.find({ restaurantId: restaurant._id, isAvailable: true }),
    Review.find({ restaurantId: restaurant._id }).sort({ createdAt: -1 }).limit(10),
  ]);

  res.json({
    success: true,
    restaurant,
    table,
    categories,
    menuItems,
    addOns,
    reviews,
    entitlements: subAccess.entitlements,
  });
});

export const getTableSessionOrdersAndRequests = asyncHandler(async (req, res) => {
  const { restaurantSlug, tableId } = req.params;
  const { sessionId } = req.query;

  const restaurant = await Restaurant.findOne({ slug: restaurantSlug.toLowerCase() });
  if (!restaurant) throw new ApiError(404, 'Restaurant not found');
  await assertCustomerSubscriptionActive(restaurant);

  const table = /^\d+$/.test(tableId)
    ? await Table.findOne({ restaurantId: restaurant._id, tableNumber: Number(tableId) })
    : await Table.findOne({ _id: tableId, restaurantId: restaurant._id });

  if (!table) throw new ApiError(404, 'Table not found');

  const orderQuery = {
    restaurantId: restaurant._id,
    tableId: table._id,
  };
  if (sessionId) {
    orderQuery.sessionId = sessionId;
  }

  const [orders, serviceRequests] = await Promise.all([
    Order.find(orderQuery).sort({ createdAt: -1 }).limit(25),
    ServiceRequest.find({
      restaurantId: restaurant._id,
      tableId: table._id,
    })
      .sort({ createdAt: -1 })
      .limit(15),
  ]);

  const orderIds = orders.map((o) => o._id);
  let invoices = orderIds.length
    ? await Invoice.find({ restaurantId: restaurant._id, orderId: { $in: orderIds } }).sort({
        issuedAt: -1,
      })
    : [];

  // Ensure every paid order has a generated invoice
  const invOrderIds = new Set(invoices.map((inv) => String(inv.orderId)));
  for (const ord of orders) {
    if (ord.paymentStatus === 'paid' && !invOrderIds.has(String(ord._id))) {
      const created = await createInvoiceForOrder({ order: ord });
      invoices.push(created);
    }
  }

  const isTpinActive =
    table.tpinStatus === 'sent' &&
    Boolean(table.tpinCode) &&
    (!table.tpinExpiresAt || new Date(table.tpinExpiresAt) > new Date());

  res.json({
    success: true,
    orders,
    serviceRequests,
    invoices,
    tableTpin: {
      status: table.tpinStatus || 'none',
      code: isTpinActive ? table.tpinCode : '',
      sentAt: table.tpinSentAt || null,
      expiresAt: table.tpinExpiresAt || null,
    },
  });
});

export const requestTableTpin = asyncHandler(async (req, res) => {
  const { restaurantSlug, tableId } = req.params;
  const restaurant = await Restaurant.findOne({ slug: restaurantSlug.toLowerCase() });
  if (!restaurant) throw new ApiError(404, 'Restaurant not found');
  if (restaurant.status === 'suspended') throw new ApiError(403, 'Restaurant is suspended');
  await assertCustomerSubscriptionActive(restaurant);

  const table = /^\d+$/.test(tableId)
    ? await Table.findOne({ restaurantId: restaurant._id, tableNumber: Number(tableId) })
    : await Table.findOne({ _id: tableId, restaurantId: restaurant._id });
  if (!table) throw new ApiError(404, 'Table not found');

  const generatedPin = String(crypto.randomInt(1000, 10000));
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 15 * 60 * 1000);

  table.tpinCode = generatedPin;
  table.tpinStatus = 'requested';
  table.tpinRequestedAt = now;
  table.tpinSentAt = null;
  table.tpinExpiresAt = expiresAt;
  await table.save();

  const payload = {
    table,
    tableId: table._id,
    tableNumber: table.tableNumber,
    tpinCode: generatedPin,
    tpinStatus: 'requested',
    expiresAt,
  };

  await dispatchNotification({
    restaurantId: restaurant._id,
    branchId: table.branchId,
    recipientRole: 'receptionist',
    tableId: table._id,
    tableNumber: table.tableNumber,
    type: 'tpin_requested',
    title: `Table ${table.tableNumber} TPIN Requested: ${generatedPin}`,
    message: `Customer at Table ${table.tableNumber} wants to order. Send TPIN ${generatedPin} to confirm.`,
    payload,
    eventKey: `tpin_req:${table._id}:${now.getTime()}`,
    socketEvent: 'tpin:requested',
  });

  emitToRoom(`restaurant:${restaurant._id}:receptionist`, 'table:updated', { table });
  emitToRoom(`restaurant:${restaurant._id}:owner`, 'table:updated', { table });

  res.json({
    success: true,
    tableNumber: table.tableNumber,
    tpinStatus: 'requested',
    expiresAt,
  });
});

export const submitCustomerOrder = asyncHandler(async (req, res) => {
  const { restaurantSlug, tableId } = req.params;
  const { items, specialInstructions = '', sessionId, tpinCode } = req.body;

  if (!Array.isArray(items) || items.length === 0) {
    throw new ApiError(400, 'Please add at least one dish to place an order');
  }

  const restaurant = await Restaurant.findOne({ slug: restaurantSlug.toLowerCase() });
  if (!restaurant) throw new ApiError(404, 'Restaurant not found');
  if (restaurant.status === 'suspended') throw new ApiError(403, 'Restaurant is suspended');
  await assertCustomerSubscriptionActive(restaurant);

  const table = /^\d+$/.test(tableId)
    ? await Table.findOne({ restaurantId: restaurant._id, tableNumber: Number(tableId) })
    : await Table.findOne({ _id: tableId, restaurantId: restaurant._id });
  if (!table) throw new ApiError(404, 'Table not found');

  const submittedPin = String(tpinCode || '').trim();
  if (!submittedPin || submittedPin.length !== 4) {
    const err = new ApiError(400, 'Please enter the 4-digit TPIN code sent for your table.', {
      code: 'INVALID_TPIN',
    });
    err.code = 'INVALID_TPIN';
    throw err;
  }
  if (!table.tpinCode || !['requested', 'sent'].includes(table.tpinStatus)) {
    const err = new ApiError(400, 'Please request a TPIN from the receptionist before placing an order.', {
      code: 'TPIN_NOT_REQUESTED',
    });
    err.code = 'TPIN_NOT_REQUESTED';
    throw err;
  }
  if (table.tpinExpiresAt && new Date(table.tpinExpiresAt) < new Date()) {
    const err = new ApiError(400, 'Your table TPIN has expired. Please request a fresh TPIN.', {
      code: 'TPIN_EXPIRED',
    });
    err.code = 'TPIN_EXPIRED';
    throw err;
  }
  if (submittedPin !== String(table.tpinCode)) {
    const err = new ApiError(
      400,
      `Wrong TPIN code entered. Please check the 4-digit TPIN sent for Table ${table.tableNumber}.`,
      { code: 'INVALID_TPIN' }
    );
    err.code = 'INVALID_TPIN';
    throw err;
  }

  const menuItemIds = items.map((i) => i.menuItemId);
  const dbMenuItems = await MenuItem.find({
    _id: { $in: menuItemIds },
    restaurantId: restaurant._id,
  });
  const menuMap = new Map(dbMenuItems.map((m) => [String(m._id), m]));

  const addOnIds = items.flatMap((i) => i.addOnIds || []);
  const dbAddOns = addOnIds.length
    ? await AddOn.find({ _id: { $in: addOnIds }, restaurantId: restaurant._id })
    : [];
  const addOnMap = new Map(dbAddOns.map((a) => [String(a._id), a]));

  const builtItems = [];
  let subtotalINR = 0;

  for (const reqItem of items) {
    const dbItem = menuMap.get(String(reqItem.menuItemId));
    if (!dbItem) {
      throw new ApiError(400, `Invalid menu item in cart`);
    }
    if (!dbItem.isAvailable) {
      throw new ApiError(400, `${dbItem.name} is currently unavailable`);
    }

    const qty = Math.max(1, Math.min(99, Number(reqItem.quantity) || 1));
    let basePrice = dbItem.priceINR;
    let selectedVariant = { name: '', priceINR: 0 };

    if (reqItem.variantName && dbItem.variants?.length) {
      const matched = dbItem.variants.find((v) => v.name === reqItem.variantName);
      if (matched) {
        basePrice = matched.priceINR;
        selectedVariant = { name: matched.name, priceINR: matched.priceINR };
      }
    }

    const selectedAddOns = [];
    let addOnSum = 0;
    for (const aId of reqItem.addOnIds || []) {
      const aDoc = addOnMap.get(String(aId));
      if (aDoc) {
        selectedAddOns.push({
          addOnId: aDoc._id,
          name: aDoc.name,
          priceINR: aDoc.priceINR,
        });
        addOnSum += aDoc.priceINR;
      }
    }

    const unitPriceINR = basePrice + addOnSum;
    const lineTotalINR = Number((unitPriceINR * qty).toFixed(2));
    subtotalINR += lineTotalINR;

    builtItems.push({
      restaurantId: restaurant._id,
      menuItemId: dbItem._id,
      name: dbItem.name,
      image: dbItem.image,
      isVeg: dbItem.isVeg,
      unitPriceINR,
      quantity: qty,
      selectedVariant,
      selectedAddOns,
      specialInstructions: reqItem.specialInstructions || '',
      lineTotalINR,
    });
  }

  const taxAmountINR = Number(((subtotalINR * (restaurant.taxRatePercent ?? 5)) / 100).toFixed(2));
  const serviceChargeINR = Number(
    ((subtotalINR * (restaurant.serviceChargePercent ?? 5)) / 100).toFixed(2)
  );
  const totalAmountINR = Number((subtotalINR + taxAmountINR + serviceChargeINR).toFixed(2));

  const orderCount = await Order.countDocuments({ restaurantId: restaurant._id });
  const orderNumber = `TF-${String(orderCount + 101).padStart(4, '0')}-${crypto
    .randomBytes(2)
    .toString('hex')
    .toUpperCase()}`;

  const effectiveSessionId = sessionId || table.currentSessionId || `sess_${table._id}_${Date.now()}`;

  // Determine assigned waiter for this table if any
  let assignedWaiterId = table.assignedWaiterId;
  if (!assignedWaiterId) {
    const assignment = await StaffAssignment.findOne({
      restaurantId: restaurant._id,
      tableIds: table._id,
      isActive: true,
    });
    assignedWaiterId = assignment?.waiterId || null;
  }

  const initialStatus = restaurant.settings?.autoAcceptOrders ? 'accepted' : 'new';

  const order = await Order.create({
    restaurantId: restaurant._id,
    branchId: table.branchId || null,
    tableId: table._id,
    tableNumber: table.tableNumber,
    orderNumber,
    sessionId: effectiveSessionId,
    items: builtItems,
    subtotalINR,
    taxAmountINR,
    serviceChargeINR,
    totalAmountINR,
    status: initialStatus,
    acceptedAt: initialStatus === 'accepted' ? new Date() : undefined,
    specialInstructions,
    assignedWaiterId,
  });

  // Mark table occupied and consume single-use TPIN
  table.status = 'occupied';
  table.activeOrderId = order._id;
  table.currentSessionId = effectiveSessionId;
  table.tpinStatus = 'verified';
  table.tpinCode = '';
  table.tpinSentAt = null;
  table.tpinExpiresAt = null;
  await table.save();

  const payload = { order, table };

  // Emit real-time notifications to Kitchen, Waiters, Receptionist, Owner, and Table
  await dispatchNotification({
    restaurantId: restaurant._id,
    branchId: table.branchId,
    recipientRole: 'kitchen_staff',
    tableId: table._id,
    tableNumber: table.tableNumber,
    type: 'new_order',
    title: `New Order ${order.orderNumber} • Table ${table.tableNumber}`,
    message: `${builtItems.length} item(s) • ₹${totalAmountINR}`,
    payload,
    eventKey: `order_new:${order._id}`,
    socketEvent: 'order:new',
  });

  await dispatchNotification({
    restaurantId: restaurant._id,
    branchId: table.branchId,
    recipientRole: 'waiter',
    recipientUserId: assignedWaiterId,
    tableId: table._id,
    tableNumber: table.tableNumber,
    type: 'new_order',
    title: `Table ${table.tableNumber} placed order ${order.orderNumber}`,
    message: `${builtItems.map((i) => `${i.quantity}x ${i.name}`).join(', ')}`,
    payload,
    eventKey: `order_new_waiter:${order._id}`,
    socketEvent: 'order:new',
  });

  emitToRoom(`restaurant:${restaurant._id}:receptionist`, 'order:new', payload);
  emitToRoom(`restaurant:${restaurant._id}:receptionist`, 'table:updated', { table });
  emitToRoom(`restaurant:${restaurant._id}:owner`, 'table:updated', { table });
  emitToRoom(`table:${restaurant._id}:${table._id}`, 'order:new', payload);

  res.status(201).json({
    success: true,
    order,
    table,
    sessionId: effectiveSessionId,
  });
});

export const submitServiceRequest = asyncHandler(async (req, res) => {
  const { restaurantSlug, tableId } = req.params;
  const { type, details = '', sessionId = '' } = req.body;

  const restaurant = await Restaurant.findOne({ slug: restaurantSlug.toLowerCase() });
  if (!restaurant) throw new ApiError(404, 'Restaurant not found');
  await assertCustomerSubscriptionActive(restaurant);

  const table = /^\d+$/.test(tableId)
    ? await Table.findOne({ restaurantId: restaurant._id, tableNumber: Number(tableId) })
    : await Table.findOne({ _id: tableId, restaurantId: restaurant._id });
  if (!table) throw new ApiError(404, 'Table not found');

  // Determine assigned waiter, or pick first active waiter for restaurant
  let assignedWaiterId = table.assignedWaiterId;
  if (!assignedWaiterId) {
    const assignment = await StaffAssignment.findOne({
      restaurantId: restaurant._id,
      tableIds: table._id,
      isActive: true,
    });
    assignedWaiterId = assignment?.waiterId || null;
  }
  if (!assignedWaiterId) {
    const availableWaiter = await User.findOne({
      restaurantId: restaurant._id,
      role: 'waiter',
      isActive: true,
      isAvailable: true,
    });
    assignedWaiterId = availableWaiter?._id || null;
  }

  const slaSeconds = Number(
    restaurant.settings?.escalationSeconds || process.env.SERVICE_REQUEST_SLA_SECONDS || 60
  );
  const escalationDeadline = new Date(Date.now() + slaSeconds * 1000);

  const serviceRequest = await ServiceRequest.create({
    restaurantId: restaurant._id,
    branchId: table.branchId || null,
    tableId: table._id,
    tableNumber: table.tableNumber,
    sessionId,
    type,
    details,
    status: 'pending',
    assignedWaiterId,
    escalationDeadline,
  });

  // Start server-side persistent 60-second escalation timer
  scheduleRequestEscalation(serviceRequest);

  const payload = {
    request: serviceRequest,
    requestId: serviceRequest._id,
    tableId: table._id,
    tableNumber: table.tableNumber,
  };

  await dispatchNotification({
    restaurantId: restaurant._id,
    branchId: table.branchId,
    recipientRole: 'waiter',
    recipientUserId: assignedWaiterId,
    tableId: table._id,
    tableNumber: table.tableNumber,
    type: 'service_request',
    title: `Table ${table.tableNumber}: ${type.toUpperCase()} Request`,
    message: details || `Customer at Table ${table.tableNumber} requested ${type}. Accept within ${slaSeconds}s.`,
    payload,
    eventKey: `service_req:${serviceRequest._id}`,
    socketEvent: 'request:new',
  });

  emitToRoom(`restaurant:${restaurant._id}:receptionist`, 'request:new', payload);
  emitToRoom(`table:${restaurant._id}:${table._id}`, 'request:new', payload);

  res.status(201).json({
    success: true,
    request: serviceRequest,
    slaSeconds,
  });
});

export const initiateOrderPayment = asyncHandler(async (req, res) => {
  const { orderId } = req.params;
  const { method = 'razorpay' } = req.body;

  const order = await Order.findById(orderId);
  if (!order) throw new ApiError(404, 'Order not found');
  const orderRestaurant = await Restaurant.findById(order.restaurantId).select('name status');
  await assertCustomerSubscriptionActive(orderRestaurant || order.restaurantId);
  if (order.paymentStatus === 'paid') {
    throw new ApiError(400, 'This order has already been paid');
  }

  const receipt = `rcpt_${order.orderNumber}`;

  if (method === 'cash') {
    const payment = await Payment.create({
      restaurantId: order.restaurantId,
      branchId: order.branchId,
      orderId: order._id,
      tableId: order.tableId,
      tableNumber: order.tableNumber,
      paymentCategory: 'order',
      amountINR: order.totalAmountINR,
      method: 'cash',
      status: 'captured',
      receipt,
      paidAt: new Date(),
    });

    order.paymentStatus = 'paid';
    order.paymentMethod = 'cash';
    await order.save();

    const invoice = await createInvoiceForOrder({ order, payment });

    await dispatchNotification({
      restaurantId: order.restaurantId,
      branchId: order.branchId,
      recipientRole: 'waiter',
      tableId: order.tableId,
      tableNumber: order.tableNumber,
      type: 'payment_success',
      title: `Cash Payment Settled • Table ${order.tableNumber}`,
      message: `Order ${order.orderNumber} paid ₹${order.totalAmountINR} via Cash`,
      payload: { order, payment, invoice },
      eventKey: `payment_cash:${order._id}`,
      socketEvent: 'payment:success',
    });

    emitToRoom(`restaurant:${order.restaurantId}:receptionist`, 'payment:success', { order, payment, invoice });
    emitToRoom(`table:${order.restaurantId}:${order.tableId}`, 'payment:success', { order, payment, invoice });

    return res.json({ success: true, mode: 'cash', order, payment, invoice });
  }

  // Razorpay order creation (works in both live and built-in test simulation mode)
  const rzpOrder = await createRazorpayOrder({
    amountINR: order.totalAmountINR,
    receipt,
    notes: {
      restaurantId: String(order.restaurantId),
      orderId: String(order._id),
      tableNumber: String(order.tableNumber),
    },
  });

  const payment = await Payment.create({
    restaurantId: order.restaurantId,
    branchId: order.branchId,
    orderId: order._id,
    tableId: order.tableId,
    tableNumber: order.tableNumber,
    paymentCategory: 'order',
    amountINR: order.totalAmountINR,
    method: 'razorpay',
    status: 'created',
    razorpayOrderId: rzpOrder.id,
    receipt,
  });

  res.json({
    success: true,
    razorpayOrder: rzpOrder,
    paymentId: payment._id,
    order,
  });
});

export const verifyOrderPayment = asyncHandler(async (req, res) => {
  const { orderId } = req.params;
  const { razorpayOrderId, razorpayPaymentId, razorpaySignature } = req.body;

  const order = await Order.findById(orderId);
  if (!order) throw new ApiError(404, 'Order not found');

  const isValid = verifyRazorpaySignature({
    razorpayOrderId,
    razorpayPaymentId,
    razorpaySignature,
  });

  if (!isValid) {
    throw new ApiError(400, 'Payment signature verification failed');
  }

  const payment = await Payment.findOneAndUpdate(
    { orderId: order._id, razorpayOrderId },
    {
      $set: {
        status: 'captured',
        razorpayPaymentId,
        razorpaySignature,
        paidAt: new Date(),
      },
    },
    { new: true }
  );

  order.paymentStatus = 'paid';
  order.paymentMethod = 'razorpay';
  await order.save();

  const invoice = await createInvoiceForOrder({ order, payment });

  await dispatchNotification({
    restaurantId: order.restaurantId,
    branchId: order.branchId,
    recipientRole: 'restaurant_owner',
    tableId: order.tableId,
    tableNumber: order.tableNumber,
    type: 'payment_success',
    title: `Online Payment Received • Table ${order.tableNumber}`,
    message: `Order ${order.orderNumber} paid ₹${order.totalAmountINR} via Razorpay`,
    payload: { order, payment, invoice },
    eventKey: `payment_rzp:${order._id}:${razorpayPaymentId}`,
    socketEvent: 'payment:success',
  });

  emitToRoom(`restaurant:${order.restaurantId}:waiter`, 'payment:success', { order, payment, invoice });
  emitToRoom(`restaurant:${order.restaurantId}:receptionist`, 'payment:success', { order, payment, invoice });
  emitToRoom(`table:${order.restaurantId}:${order.tableId}`, 'payment:success', { order, payment, invoice });

  res.json({
    success: true,
    order,
    payment,
    invoice,
  });
});

export const submitCustomerReview = asyncHandler(async (req, res) => {
  const { restaurantSlug, tableId } = req.params;
  const { rating, foodRating, serviceRating, ambianceRating, comment, customerName, orderId } = req.body;

  const restaurant = await Restaurant.findOne({ slug: restaurantSlug.toLowerCase() });
  if (!restaurant) throw new ApiError(404, 'Restaurant not found');
  const subAccess = await assertCustomerSubscriptionActive(restaurant);
  if (!subAccess.entitlements?.customerReviews) {
    throw new ApiError(403, 'Customer feedback & reviews require Professional or Enterprise plan.', {
      code: 'PLAN_UPGRADE_REQUIRED',
      feature: 'customerReviews',
    });
  }

  const table = /^\d+$/.test(tableId)
    ? await Table.findOne({ restaurantId: restaurant._id, tableNumber: Number(tableId) })
    : await Table.findOne({ _id: tableId, restaurantId: restaurant._id });

  const review = await Review.create({
    restaurantId: restaurant._id,
    branchId: table?.branchId || null,
    tableId: table?._id || null,
    tableNumber: table?.tableNumber || null,
    orderId: orderId || null,
    rating: Number(rating) || 5,
    foodRating: Number(foodRating || rating) || 5,
    serviceRating: Number(serviceRating || rating) || 5,
    ambianceRating: Number(ambianceRating || rating) || 5,
    comment: comment || '',
    customerName: customerName || 'Guest Diner',
  });

  emitToRoom(`restaurant:${restaurant._id}:owner`, 'review:new', { review });

  res.status(201).json({ success: true, review });
});
