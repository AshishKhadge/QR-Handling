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
import { buildConsolidatedBillSummary, createInvoiceForOrder } from '../services/invoiceService.js';
import { emitToRoom } from '../sockets/index.js';
import { evaluateSubscriptionAccess } from '../utils/subscriptionGuard.js';
import {
  getTableSittingOrderFilter,
  resetTableAfterOverallPayment,
} from '../services/tableSessionService.js';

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
  if (table.sessionResetAt) {
    orderQuery.createdAt = { $gt: table.sessionResetAt };
  }
  if (sessionId) {
    orderQuery.sessionId = sessionId;
  }

  const requestQuery = {
    restaurantId: restaurant._id,
    tableId: table._id,
  };
  if (table.sessionResetAt) {
    requestQuery.createdAt = { $gt: table.sessionResetAt };
  }

  const [orders, serviceRequests] = await Promise.all([
    Order.find(orderQuery).sort({ createdAt: -1 }).limit(25),
    ServiceRequest.find(requestQuery)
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

  const settledBillSummary =
    sessionId && table.lastSettledSessionId === sessionId && table.lastSettledBill
      ? table.lastSettledBill
      : null;

  res.json({
    success: true,
    orders,
    serviceRequests,
    invoices,
    tableStatus: table.status,
    sessionResetAt: table.sessionResetAt || null,
    settledBillSummary,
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

  const now = new Date();
  const hasActivePin =
    Boolean(table.tpinCode) && ['requested', 'sent'].includes(table.tpinStatus);

  // Keep the exact same TPIN for this table until overall bill payment is done
  if (hasActivePin && table.tpinStatus === 'sent') {
    return res.json({
      success: true,
      tableNumber: table.tableNumber,
      tpinStatus: 'sent',
      tpinCode: table.tpinCode,
      expiresAt: null,
      reused: true,
    });
  }

  const generatedPin = hasActivePin ? table.tpinCode : String(crypto.randomInt(1000, 10000));
  if (!hasActivePin) {
    if (table.status === 'available') {
      table.sessionResetAt = now;
    }
    table.tpinCode = generatedPin;
    table.tpinStatus = 'requested';
    table.tpinRequestedAt = now;
    table.tpinSentAt = null;
    table.tpinExpiresAt = null;
    await table.save();
  }

  const payload = {
    table,
    tableId: table._id,
    tableNumber: table.tableNumber,
    tpinCode: generatedPin,
    tpinStatus: 'requested',
    expiresAt: null,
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

  await dispatchNotification({
    restaurantId: restaurant._id,
    branchId: table.branchId,
    recipientRole: 'waiter',
    tableId: table._id,
    tableNumber: table.tableNumber,
    type: 'tpin_requested',
    title: `Table ${table.tableNumber} TPIN Requested: ${generatedPin}`,
    message: `Customer at Table ${table.tableNumber} requested TPIN ${generatedPin} to place an order.`,
    payload,
    eventKey: `tpin_req_waiter:${table._id}:${now.getTime()}`,
    socketEvent: 'tpin:requested',
  });

  emitToRoom(`restaurant:${restaurant._id}:receptionist`, 'table:updated', { table });
  emitToRoom(`restaurant:${restaurant._id}:waiter`, 'table:updated', { table });
  emitToRoom(`restaurant:${restaurant._id}:owner`, 'table:updated', { table });

  res.json({
    success: true,
    tableNumber: table.tableNumber,
    tpinStatus: 'requested',
    expiresAt: null,
    reused: hasActivePin,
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

  // First-accept, first-serve: orders broadcast to all waiters without pre-assignment
  const assignedWaiterId = null;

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

  // Mark table occupied and retain the same TPIN until overall bill payment is settled
  table.status = 'occupied';
  table.activeOrderId = order._id;
  table.currentSessionId = effectiveSessionId;
  table.tpinStatus = 'sent';
  table.tpinSentAt = table.tpinSentAt || new Date();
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
    recipientUserId: null,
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

  // First-accept, first-serve: service requests broadcast equally to all waiters
  const assignedWaiterId = null;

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
    recipientUserId: null,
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
    const resetResult = await resetTableAfterOverallPayment({
      restaurantId: order.restaurantId,
      tableId: order.tableId,
    });

    await dispatchNotification({
      restaurantId: order.restaurantId,
      branchId: order.branchId,
      recipientRole: 'waiter',
      tableId: order.tableId,
      tableNumber: order.tableNumber,
      type: 'payment_success',
      title: `Cash Payment Settled • Table ${order.tableNumber}`,
      message: `Order ${order.orderNumber} paid ₹${order.totalAmountINR} via Cash`,
      payload: {
        order,
        payment,
        invoice,
        table: resetResult.table,
        tableReset: resetResult.tableReset,
      },
      eventKey: `payment_cash:${order._id}`,
      socketEvent: 'payment:success',
    });

    emitToRoom(`restaurant:${order.restaurantId}:receptionist`, 'payment:success', {
      order,
      payment,
      invoice,
      table: resetResult.table,
      tableReset: resetResult.tableReset,
    });
    emitToRoom(`table:${order.restaurantId}:${order.tableId}`, 'payment:success', {
      order,
      payment,
      invoice,
      table: resetResult.table,
      tableReset: resetResult.tableReset,
    });

    return res.json({
      success: true,
      mode: 'cash',
      order,
      payment,
      invoice,
      table: resetResult.table,
      tableReset: resetResult.tableReset,
    });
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
  const resetResult = await resetTableAfterOverallPayment({
    restaurantId: order.restaurantId,
    tableId: order.tableId,
  });

  await dispatchNotification({
    restaurantId: order.restaurantId,
    branchId: order.branchId,
    recipientRole: 'restaurant_owner',
    tableId: order.tableId,
    tableNumber: order.tableNumber,
    type: 'payment_success',
    title: `Online Payment Received • Table ${order.tableNumber}`,
    message: `Order ${order.orderNumber} paid ₹${order.totalAmountINR} via Razorpay`,
    payload: {
      order,
      payment,
      invoice,
      table: resetResult.table,
      tableReset: resetResult.tableReset,
    },
    eventKey: `payment_rzp:${order._id}:${razorpayPaymentId}`,
    socketEvent: 'payment:success',
  });

  emitToRoom(`restaurant:${order.restaurantId}:waiter`, 'payment:success', {
    order,
    payment,
    invoice,
    table: resetResult.table,
    tableReset: resetResult.tableReset,
  });
  emitToRoom(`restaurant:${order.restaurantId}:receptionist`, 'payment:success', {
    order,
    payment,
    invoice,
    table: resetResult.table,
    tableReset: resetResult.tableReset,
  });
  emitToRoom(`table:${order.restaurantId}:${order.tableId}`, 'payment:success', {
    order,
    payment,
    invoice,
    table: resetResult.table,
    tableReset: resetResult.tableReset,
  });

  res.json({
    success: true,
    order,
    payment,
    invoice,
    table: resetResult.table,
    tableReset: resetResult.tableReset,
  });
});

export const submitBillSettlementRequest = asyncHandler(async (req, res) => {
  const { restaurantSlug, tableId } = req.params;
  const {
    sessionId = '',
    tipINR = 0,
    paymentMethod = 'cash',
    splitPeopleCount = 1,
    details = '',
  } = req.body || {};

  const restaurant = await Restaurant.findOne({ slug: restaurantSlug.toLowerCase() });
  if (!restaurant) throw new ApiError(404, 'Restaurant not found');
  if (restaurant.status === 'suspended') throw new ApiError(403, 'Restaurant is suspended');
  await assertCustomerSubscriptionActive(restaurant);

  const table = /^\d+$/.test(tableId)
    ? await Table.findOne({ restaurantId: restaurant._id, tableNumber: Number(tableId) })
    : await Table.findOne({ _id: tableId, restaurantId: restaurant._id });
  if (!table) throw new ApiError(404, 'Table not found');

  const sittingFilter = getTableSittingOrderFilter(restaurant._id, table);
  const unpaidOrders = await Order.find({
    ...sittingFilter,
    paymentStatus: { $ne: 'paid' },
  }).sort({ createdAt: 1 });

  if (!unpaidOrders.length) {
    throw new ApiError(400, 'No unpaid orders remain for this table');
  }

  const subtotalINR = Number(
    unpaidOrders.reduce((sum, o) => sum + Number(o.subtotalINR || 0), 0).toFixed(2)
  );
  const taxesINR = Number(
    unpaidOrders
      .reduce((sum, o) => sum + Number(o.taxAmountINR || 0) + Number(o.serviceChargeINR || 0), 0)
      .toFixed(2)
  );
  const foodTotalINR = Number(
    unpaidOrders.reduce((sum, o) => sum + Number(o.totalAmountINR || 0), 0).toFixed(2)
  );
  const parsedTip = Number(tipINR || 0);
  const cleanTipINR =
    Number.isFinite(parsedTip) && parsedTip > 0
      ? Number(Math.min(100000, parsedTip).toFixed(2))
      : 0;
  const totalAmountINR = Number((foodTotalINR + cleanTipINR).toFixed(2));
  const cleanSplit = Math.max(1, Math.min(50, Number(splitPeopleCount) || 1));
  const cleanMethod = ['cash', 'card', 'upi'].includes(String(paymentMethod).toLowerCase())
    ? String(paymentMethod).toLowerCase()
    : 'cash';

  const billDetails = {
    paymentMethod: cleanMethod,
    subtotalINR,
    taxesINR,
    tipINR: cleanTipINR,
    totalAmountINR,
    splitPeopleCount: cleanSplit,
    orderIds: unpaidOrders.map((o) => o._id),
  };

  const billSummaryText =
    details ||
    `Collect ${cleanMethod.toUpperCase()} bill ₹${totalAmountINR.toFixed(2)}${
      cleanTipINR > 0 ? ` (incl. ₹${cleanTipINR.toFixed(0)} waiter tip)` : ''
    }`;

  const existingFilter = {
    restaurantId: restaurant._id,
    tableId: table._id,
    type: 'bill',
    status: { $in: ['pending', 'escalated', 'accepted', 'in_progress'] },
  };
  if (table.sessionResetAt) {
    existingFilter.createdAt = { $gt: table.sessionResetAt };
  }

  let serviceRequest = await ServiceRequest.findOne(existingFilter);
  const isUpdate = Boolean(serviceRequest);

  const slaSeconds = Number(
    restaurant.settings?.escalationSeconds || process.env.SERVICE_REQUEST_SLA_SECONDS || 60
  );
  const escalationDeadline = new Date(Date.now() + slaSeconds * 1000);

  if (serviceRequest) {
    serviceRequest.sessionId = sessionId || serviceRequest.sessionId;
    serviceRequest.details = billSummaryText;
    serviceRequest.priority = 'high';
    serviceRequest.billDetails = {
      ...(serviceRequest.billDetails || {}),
      ...billDetails,
    };
    await serviceRequest.save();
  } else {
    serviceRequest = await ServiceRequest.create({
      restaurantId: restaurant._id,
      branchId: table.branchId || null,
      tableId: table._id,
      tableNumber: table.tableNumber,
      sessionId: sessionId || unpaidOrders[0]?.sessionId || '',
      type: 'bill',
      priority: 'high',
      details: billSummaryText,
      status: 'pending',
      assignedWaiterId: null,
      escalationDeadline,
      billDetails,
    });
    scheduleRequestEscalation(serviceRequest);
  }

  const populated = await ServiceRequest.findById(serviceRequest._id).populate(
    'assignedWaiterId',
    'name email isAvailable'
  );

  const payload = {
    request: populated,
    requestId: populated._id,
    tableId: table._id,
    tableNumber: table.tableNumber,
    billDetails,
  };

  await dispatchNotification({
    restaurantId: restaurant._id,
    branchId: table.branchId,
    recipientRole: 'waiter',
    recipientUserId: null,
    tableId: table._id,
    tableNumber: table.tableNumber,
    type: 'service_request',
    title: `Bill Collection • Table ${table.tableNumber}`,
    message: billSummaryText,
    payload,
    eventKey: `bill_req:${serviceRequest._id}:${Date.now()}`,
    socketEvent: isUpdate ? 'request:updated' : 'request:new',
  });

  emitToRoom(`restaurant:${restaurant._id}:receptionist`, isUpdate ? 'request:updated' : 'request:new', payload);
  emitToRoom(`table:${restaurant._id}:${table._id}`, isUpdate ? 'request:updated' : 'request:new', payload);

  res.status(isUpdate ? 200 : 201).json({
    success: true,
    request: populated,
    billDetails,
  });
});

export const initiateTableOverallPayment = asyncHandler(async (req, res) => {
  const { restaurantSlug, tableId } = req.params;
  const { method = 'razorpay', tipINR = 0, sessionId = '' } = req.body || {};

  const restaurant = await Restaurant.findOne({ slug: restaurantSlug.toLowerCase() });
  if (!restaurant) throw new ApiError(404, 'Restaurant not found');
  await assertCustomerSubscriptionActive(restaurant);

  const table = /^\d+$/.test(tableId)
    ? await Table.findOne({ restaurantId: restaurant._id, tableNumber: Number(tableId) })
    : await Table.findOne({ _id: tableId, restaurantId: restaurant._id });
  if (!table) throw new ApiError(404, 'Table not found');

  const sittingFilter = getTableSittingOrderFilter(restaurant._id, table);
  const unpaidOrders = await Order.find({
    ...sittingFilter,
    paymentStatus: { $ne: 'paid' },
  }).sort({ createdAt: 1 });

  if (!unpaidOrders.length) {
    throw new ApiError(400, 'No unpaid orders remain for this table');
  }

  const parsedTip = Number(tipINR || 0);
  const cleanTipINR =
    Number.isFinite(parsedTip) && parsedTip > 0
      ? Number(Math.min(100000, parsedTip).toFixed(2))
      : 0;
  const foodTotalINR = Number(
    unpaidOrders.reduce((sum, o) => sum + Number(o.totalAmountINR || 0), 0).toFixed(2)
  );
  const totalAmountINR = Number((foodTotalINR + cleanTipINR).toFixed(2));
  const batchReceipt = `rcpt_tbl${table.tableNumber}_${Date.now().toString(36)}`;

  if (method === 'cash') {
    const settledOrders = [];
    const invoices = [];

    for (let idx = 0; idx < unpaidOrders.length; idx += 1) {
      const ord = unpaidOrders[idx];
      const ordTip = idx === unpaidOrders.length - 1 ? cleanTipINR : 0;
      const payment = await Payment.create({
        restaurantId: restaurant._id,
        branchId: ord.branchId,
        orderId: ord._id,
        tableId: table._id,
        tableNumber: table.tableNumber,
        paymentCategory: 'order',
        amountINR: Number((Number(ord.totalAmountINR || 0) + ordTip).toFixed(2)),
        tipINR: ordTip,
        method: 'cash',
        status: 'captured',
        receipt: `${batchReceipt}_${ord.orderNumber}`,
        paidAt: new Date(),
      });
      ord.tipINR = ordTip;
      ord.paymentStatus = 'paid';
      ord.paymentMethod = 'cash';
      await ord.save();
      settledOrders.push(ord);
      const inv = await createInvoiceForOrder({ order: ord, payment });
      invoices.push(inv);
    }

    const latestOrder = settledOrders[settledOrders.length - 1];
    const latestInvoice = invoices[invoices.length - 1];
    const settledBillSummary = buildConsolidatedBillSummary({
      restaurant,
      table,
      settledOrders,
      invoices,
      tipINR: cleanTipINR,
      paymentMethod: 'cash',
      collectedByName: 'Cash Settlement',
    });
    const resetResult = await resetTableAfterOverallPayment({
      restaurantId: restaurant._id,
      tableId: table._id,
      settledSessionId: sessionId || settledOrders[0]?.sessionId || table.currentSessionId || '',
      settledBill: settledBillSummary,
    });

    await dispatchNotification({
      restaurantId: restaurant._id,
      branchId: table.branchId,
      recipientRole: 'receptionist',
      tableId: table._id,
      tableNumber: table.tableNumber,
      type: 'payment_success',
      title: `Overall Bill Settled (Cash) • Table ${table.tableNumber}`,
      message: `${settledOrders.length} order(s) totaling ₹${totalAmountINR} paid via Cash. Table is now empty.`,
      payload: {
        order: latestOrder,
        orders: settledOrders,
        invoice: latestInvoice,
        invoices,
        settledBillSummary,
        table: resetResult.table,
        tableReset: resetResult.tableReset,
      },
      eventKey: `payment_tbl_cash:${table._id}:${Date.now()}`,
      socketEvent: 'payment:success',
    });

    emitToRoom(`restaurant:${restaurant._id}:waiter`, 'payment:success', {
      order: latestOrder,
      orders: settledOrders,
      invoice: latestInvoice,
      settledBillSummary,
      table: resetResult.table,
      tableReset: resetResult.tableReset,
    });
    emitToRoom(`table:${restaurant._id}:${table._id}`, 'payment:success', {
      order: latestOrder,
      orders: settledOrders,
      invoice: latestInvoice,
      settledBillSummary,
      table: resetResult.table,
      tableReset: resetResult.tableReset,
    });
    emitToRoom(`table:${restaurant._id}:${table._id}`, 'bill:collected', {
      settledBillSummary,
      table: resetResult.table,
      tableReset: resetResult.tableReset,
    });

    return res.json({
      success: true,
      mode: 'cash',
      orders: settledOrders,
      invoices,
      settledBillSummary,
      totalAmountINR,
      table: resetResult.table,
      tableReset: resetResult.tableReset,
    });
  }

  const rzpOrder = await createRazorpayOrder({
    amountINR: totalAmountINR,
    receipt: batchReceipt,
    notes: {
      restaurantId: String(restaurant._id),
      tableId: String(table._id),
      tableNumber: String(table.tableNumber),
      orderCount: String(unpaidOrders.length),
      tipINR: String(cleanTipINR),
    },
  });

  await Promise.all(
    unpaidOrders.map((ord, idx) => {
      const ordTip = idx === unpaidOrders.length - 1 ? cleanTipINR : 0;
      return Payment.create({
        restaurantId: restaurant._id,
        branchId: ord.branchId,
        orderId: ord._id,
        tableId: table._id,
        tableNumber: table.tableNumber,
        paymentCategory: 'order',
        amountINR: Number((Number(ord.totalAmountINR || 0) + ordTip).toFixed(2)),
        tipINR: ordTip,
        method: 'razorpay',
        status: 'created',
        razorpayOrderId: rzpOrder.id,
        receipt: `${batchReceipt}_${ord.orderNumber}`,
      });
    })
  );

  res.json({
    success: true,
    razorpayOrder: rzpOrder,
    orderIds: unpaidOrders.map((o) => o._id),
    totalAmountINR,
    tipINR: cleanTipINR,
    unpaidCount: unpaidOrders.length,
  });
});

export const verifyTableOverallPayment = asyncHandler(async (req, res) => {
  const { restaurantSlug, tableId } = req.params;
  const { razorpayOrderId, razorpayPaymentId, razorpaySignature, sessionId = '' } = req.body;

  const restaurant = await Restaurant.findOne({ slug: restaurantSlug.toLowerCase() });
  if (!restaurant) throw new ApiError(404, 'Restaurant not found');

  const table = /^\d+$/.test(tableId)
    ? await Table.findOne({ restaurantId: restaurant._id, tableNumber: Number(tableId) })
    : await Table.findOne({ _id: tableId, restaurantId: restaurant._id });
  if (!table) throw new ApiError(404, 'Table not found');

  const isValid = verifyRazorpaySignature({
    razorpayOrderId,
    razorpayPaymentId,
    razorpaySignature,
  });
  if (!isValid) {
    throw new ApiError(400, 'Payment signature verification failed');
  }

  const paymentDocs = await Payment.find({
    restaurantId: restaurant._id,
    tableId: table._id,
    razorpayOrderId,
  });

  const targetOrderIds = paymentDocs.map((p) => p.orderId).filter(Boolean);
  const unpaidOrders = targetOrderIds.length
    ? await Order.find({ _id: { $in: targetOrderIds }, paymentStatus: { $ne: 'paid' } })
    : await Order.find({
        ...getTableSittingOrderFilter(restaurant._id, table),
        paymentStatus: { $ne: 'paid' },
      });

  const now = new Date();
  await Payment.updateMany(
    { restaurantId: restaurant._id, tableId: table._id, razorpayOrderId },
    {
      $set: {
        status: 'captured',
        razorpayPaymentId,
        razorpaySignature,
        paidAt: now,
      },
    }
  );

  const settledOrders = [];
  const invoices = [];
  let totalTipINR = 0;
  for (const ord of unpaidOrders) {
    const matchedPayment = paymentDocs.find((p) => String(p.orderId) === String(ord._id)) || null;
    const ordTip = Number(matchedPayment?.tipINR || 0);
    totalTipINR += ordTip;
    ord.tipINR = ordTip;
    ord.paymentStatus = 'paid';
    ord.paymentMethod = 'razorpay';
    await ord.save();
    settledOrders.push(ord);
    const inv = await createInvoiceForOrder({ order: ord, payment: matchedPayment });
    invoices.push(inv);
  }

  const foodTotalINR = Number(
    settledOrders.reduce((sum, o) => sum + Number(o.totalAmountINR || 0), 0).toFixed(2)
  );
  const totalAmountINR = Number((foodTotalINR + totalTipINR).toFixed(2));
  const latestOrder = settledOrders[settledOrders.length - 1] || null;
  const latestInvoice = invoices[invoices.length - 1] || null;

  const settledBillSummary = buildConsolidatedBillSummary({
    restaurant,
    table,
    settledOrders,
    invoices,
    tipINR: totalTipINR,
    paymentMethod: 'razorpay',
    collectedByName: 'Online Payment',
  });

  const resetResult = await resetTableAfterOverallPayment({
    restaurantId: restaurant._id,
    tableId: table._id,
    settledSessionId: sessionId || settledOrders[0]?.sessionId || table.currentSessionId || '',
    settledBill: settledBillSummary,
  });

  await dispatchNotification({
    restaurantId: restaurant._id,
    branchId: table.branchId,
    recipientRole: 'restaurant_owner',
    tableId: table._id,
    tableNumber: table.tableNumber,
    type: 'payment_success',
    title: `Overall Bill Paid • Table ${table.tableNumber}`,
    message: `${settledOrders.length} order(s) totaling ₹${totalAmountINR} paid via Razorpay. Table reset to available.`,
    payload: {
      order: latestOrder,
      orders: settledOrders,
      invoice: latestInvoice,
      invoices,
      settledBillSummary,
      table: resetResult.table,
      tableReset: resetResult.tableReset,
    },
    eventKey: `payment_tbl_rzp:${table._id}:${razorpayPaymentId}`,
    socketEvent: 'payment:success',
  });

  emitToRoom(`restaurant:${restaurant._id}:waiter`, 'payment:success', {
    order: latestOrder,
    orders: settledOrders,
    invoice: latestInvoice,
    settledBillSummary,
    table: resetResult.table,
    tableReset: resetResult.tableReset,
  });
  emitToRoom(`restaurant:${restaurant._id}:receptionist`, 'payment:success', {
    order: latestOrder,
    orders: settledOrders,
    invoice: latestInvoice,
    settledBillSummary,
    table: resetResult.table,
    tableReset: resetResult.tableReset,
  });
  emitToRoom(`table:${restaurant._id}:${table._id}`, 'payment:success', {
    order: latestOrder,
    orders: settledOrders,
    invoice: latestInvoice,
    settledBillSummary,
    table: resetResult.table,
    tableReset: resetResult.tableReset,
  });
  emitToRoom(`table:${restaurant._id}:${table._id}`, 'bill:collected', {
    settledBillSummary,
    table: resetResult.table,
    tableReset: resetResult.tableReset,
  });

  res.json({
    success: true,
    orders: settledOrders,
    invoices,
    settledBillSummary,
    totalAmountINR,
    tipINR: totalTipINR,
    table: resetResult.table,
    tableReset: resetResult.tableReset,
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
