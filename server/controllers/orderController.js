import Order, { ORDER_STATUSES } from '../models/Order.js';
import Table from '../models/Table.js';
import { ApiError, asyncHandler } from '../middleware/errorHandler.js';
import { dispatchNotification } from '../services/notificationService.js';
import { emitToRoom } from '../sockets/index.js';
import { createInvoiceForOrder } from '../services/invoiceService.js';
import { resetTableAfterOverallPayment } from '../services/tableSessionService.js';

export const getKitchenOrders = asyncHandler(async (req, res) => {
  const filter = { restaurantId: req.tenantId, kdsDismissed: { $ne: true } };
  if (req.query.status) {
    filter.status = req.query.status;
  }
  if (req.query.branchId) {
    filter.branchId = req.query.branchId;
  }

  const orders = await Order.find(filter)
    .sort({ createdAt: -1 })
    .limit(120);

  const columns = {
    new: orders.filter((o) => o.status === 'new'),
    accepted: orders.filter((o) => o.status === 'accepted'),
    preparing: orders.filter((o) => o.status === 'preparing'),
    ready: orders.filter((o) => o.status === 'ready'),
    completed: orders.filter((o) => o.status === 'served' || o.status === 'completed'),
  };

  res.json({
    success: true,
    orders,
    columns,
  });
});

export const updateOrderStatus = asyncHandler(async (req, res) => {
  const { orderId } = req.params;
  const rawStatus = String(req.body.status || '').toLowerCase();
  const status = rawStatus === 'delivered' ? 'served' : rawStatus;

  if (!ORDER_STATUSES.includes(status)) {
    throw new ApiError(400, `Invalid order status: ${status}`);
  }

  const order = await Order.findOne({ _id: orderId, restaurantId: req.tenantId });
  if (!order) {
    throw new ApiError(404, 'Order not found for this restaurant');
  }

  if (status === 'served' && order.deliveryAcceptedById && req.user?.role === 'waiter' && String(order.deliveryAcceptedById) !== String(req.user._id)) {
    throw new ApiError(
      403,
      `Delivery was already accepted by ${order.deliveryAcceptedByName || 'another waiter'}`
    );
  }

  const now = new Date();
  order.status = status;
  if (status === 'accepted') order.acceptedAt = now;
  if (status === 'preparing') order.preparingAt = now;
  if (status === 'ready') order.readyAt = now;
  if (status === 'served') {
    order.servedAt = now;
    if (!order.deliveryAcceptedById && req.user) {
      order.deliveryAcceptedById = req.user._id;
      order.deliveryAcceptedByName = req.user.name;
      order.deliveryAcceptedAt = now;
    }
  }
  if (status === 'completed') {
    order.completedAt = now;
    await createInvoiceForOrder({ order });
  }
  if (status === 'cancelled') order.cancelledAt = now;

  await order.save();

  // If completed and overall table bill is paid, free & reset the table
  if (status === 'completed') {
    const activeRemaining = await Order.countDocuments({
      restaurantId: order.restaurantId,
      tableId: order.tableId,
      status: { $in: ['new', 'accepted', 'preparing', 'ready', 'served'] },
    });
    if (activeRemaining === 0 && order.paymentStatus === 'paid') {
      await resetTableAfterOverallPayment({
        restaurantId: order.restaurantId,
        tableId: order.tableId,
      });
    }
  }

  const statusMeta = {
    accepted: {
      type: 'order_accepted',
      socketEvent: 'order:accepted',
      title: `Order ${order.orderNumber} Accepted`,
      message: `Kitchen accepted order for Table ${order.tableNumber}.`,
    },
    preparing: {
      type: 'order_preparing',
      socketEvent: 'order:preparing',
      title: `Preparing Order ${order.orderNumber}`,
      message: `Chef started preparing dishes for Table ${order.tableNumber}.`,
    },
    ready: {
      type: 'order_ready',
      socketEvent: 'order:ready',
      title: `Food Ready for Delivery • Table ${order.tableNumber}`,
      message: `Order ${order.orderNumber} is handed over from Kitchen. Deliver to Table ${order.tableNumber} and tap Delivered.`,
    },
    served: {
      type: 'order_served',
      socketEvent: 'order:status',
      title: `Order Delivered • Table ${order.tableNumber}`,
      message: `Order ${order.orderNumber} has been delivered to Table ${order.tableNumber}.`,
    },
    completed: {
      type: 'order_completed',
      socketEvent: 'order:completed',
      title: `Order Completed • Table ${order.tableNumber}`,
      message: `Order ${order.orderNumber} is completed.`,
    },
    cancelled: {
      type: 'order_cancelled',
      socketEvent: 'order:status',
      title: `Order Cancelled • Table ${order.tableNumber}`,
      message: `Order ${order.orderNumber} was cancelled.`,
    },
  }[status] || {
    type: 'order_status',
    socketEvent: 'order:status',
    title: `Order ${order.orderNumber} Updated`,
    message: `Status changed to ${status}.`,
  };

  const payload = { order, orderId: order._id, tableId: order.tableId, tableNumber: order.tableNumber, status };

  // Broadcast to customer table
  await dispatchNotification({
    restaurantId: order.restaurantId,
    branchId: order.branchId,
    recipientRole: 'customer',
    tableId: order.tableId,
    tableNumber: order.tableNumber,
    type: statusMeta.type,
    title: statusMeta.title,
    message: statusMeta.message,
    payload,
    eventKey: `order_${status}_cust:${order._id}:${now.getTime()}`,
    socketEvent: statusMeta.socketEvent,
  });

  // Notify all waiters on ready/status updates (first-accept, first-serve)
  await dispatchNotification({
    restaurantId: order.restaurantId,
    branchId: order.branchId,
    recipientRole: 'waiter',
    recipientUserId: null,
    tableId: order.tableId,
    tableNumber: order.tableNumber,
    type: statusMeta.type,
    title: statusMeta.title,
    message: statusMeta.message,
    payload,
    eventKey: `order_${status}_waiter:${order._id}:${now.getTime()}`,
    socketEvent: statusMeta.socketEvent,
  });

  emitToRoom(`restaurant:${order.restaurantId}:waiter`, 'order:status', payload);
  emitToRoom(`restaurant:${order.restaurantId}:kitchen`, 'order:status', payload);
  emitToRoom(`restaurant:${order.restaurantId}:receptionist`, 'order:status', payload);
  emitToRoom(`restaurant:${order.restaurantId}:owner`, 'order:status', payload);
  emitToRoom(`table:${order.restaurantId}:${order.tableId}`, 'order:status', payload);

  res.json({ success: true, order });
});

export const acceptOrderForDelivery = asyncHandler(async (req, res) => {
  const { orderId } = req.params;
  const now = new Date();

  const order = await Order.findOneAndUpdate(
    {
      _id: orderId,
      restaurantId: req.tenantId,
      status: 'ready',
      deliveryAcceptedById: null,
    },
    {
      $set: {
        deliveryAcceptedById: req.user._id,
        deliveryAcceptedByName: req.user.name,
        deliveryAcceptedAt: now,
      },
    },
    { new: true }
  );

  if (!order) {
    const existing = await Order.findOne({ _id: orderId, restaurantId: req.tenantId });
    if (!existing) {
      throw new ApiError(404, 'Order not found for this restaurant');
    }
    if (existing.deliveryAcceptedById) {
      throw new ApiError(
        409,
        `Order ${existing.orderNumber} was already accepted by ${existing.deliveryAcceptedByName || 'another waiter'}`
      );
    }
    throw new ApiError(
      400,
      `Order ${existing.orderNumber} is currently ${existing.status} and cannot be accepted for delivery`
    );
  }

  const payload = {
    order,
    orderId: order._id,
    tableId: order.tableId,
    tableNumber: order.tableNumber,
    status: order.status,
    acceptedById: req.user._id,
    acceptedByName: req.user.name,
  };

  emitToRoom(`restaurant:${order.restaurantId}:waiter`, 'order:delivery-accepted', payload);
  emitToRoom(`restaurant:${order.restaurantId}:waiter`, 'order:status', payload);
  emitToRoom(`restaurant:${order.restaurantId}:kitchen`, 'order:status', payload);
  emitToRoom(`restaurant:${order.restaurantId}:receptionist`, 'order:status', payload);
  emitToRoom(`restaurant:${order.restaurantId}:owner`, 'order:status', payload);
  emitToRoom(`table:${order.restaurantId}:${order.tableId}`, 'order:status', payload);

  res.json({ success: true, order });
});

export const deleteCompletedKdsOrder = asyncHandler(async (req, res) => {
  const { orderId } = req.params;
  const order = await Order.findOne({ _id: orderId, restaurantId: req.tenantId });
  if (!order) {
    throw new ApiError(404, 'Order not found for this restaurant');
  }

  if (!['completed', 'served'].includes(order.status)) {
    throw new ApiError(400, 'Only completed orders can be deleted from the KDS');
  }

  order.kdsDismissed = true;
  order.kdsDismissedAt = new Date();
  await order.save();

  emitToRoom(`restaurant:${order.restaurantId}:kitchen`, 'order:kds-deleted', {
    orderId: order._id,
    orderNumber: order.orderNumber,
  });

  res.json({
    success: true,
    orderId: order._id,
    orderNumber: order.orderNumber,
    message: `Order ${order.orderNumber} removed from KDS`,
  });
});

export const clearCompletedKdsOrders = asyncHandler(async (req, res) => {
  const now = new Date();
  const filter = {
    restaurantId: req.tenantId,
    status: { $in: ['completed', 'served'] },
    kdsDismissed: { $ne: true },
  };
  if (req.query.branchId) {
    filter.branchId = req.query.branchId;
  }

  const result = await Order.updateMany(filter, {
    $set: {
      kdsDismissed: true,
      kdsDismissedAt: now,
    },
  });

  emitToRoom(`restaurant:${req.tenantId}:kitchen`, 'orders:kds-cleared', {
    clearedAt: now,
    deletedCount: result.modifiedCount,
  });

  res.json({
    success: true,
    deletedCount: result.modifiedCount,
    message: `${result.modifiedCount} completed order(s) removed from KDS`,
  });
});
