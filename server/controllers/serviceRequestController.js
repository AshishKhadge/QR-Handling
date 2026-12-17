import crypto from 'crypto';
import ServiceRequest from '../models/ServiceRequest.js';
import User from '../models/User.js';
import Table from '../models/Table.js';
import StaffAssignment from '../models/StaffAssignment.js';
import Order from '../models/Order.js';
import { ApiError, asyncHandler } from '../middleware/errorHandler.js';
import { clearRequestEscalationTimer, sweepOverdueRequests } from '../services/escalationService.js';
import { dispatchNotification } from '../services/notificationService.js';
import { emitToRoom } from '../sockets/index.js';

export const getWaiterDashboardData = asyncHandler(async (req, res) => {
  const restaurantId = req.tenantId;
  const userId = req.user._id;
  await sweepOverdueRequests(restaurantId);

  const [assignment, requests, activeOrders, allTables] = await Promise.all([
    StaffAssignment.findOne({ restaurantId, waiterId: userId, isActive: true }).populate('tableIds'),
    ServiceRequest.find({ restaurantId })
      .populate('assignedWaiterId', 'name email isAvailable')
      .sort({ createdAt: -1 })
      .limit(50),
    Order.find({
      restaurantId,
      status: { $in: ['new', 'accepted', 'preparing', 'ready', 'served'] },
    })
      .sort({ createdAt: -1 })
      .limit(40),
    Table.find({ restaurantId, isActive: true }).sort({ tableNumber: 1 }),
  ]);

  const directTables = allTables.filter(
    (t) => String(t.assignedWaiterId) === String(userId)
  );
  const assignedTables = assignment?.tableIds?.length ? assignment.tableIds : directTables;

  const resetByTableId = new Map(
    allTables.map((t) => [String(t._id), t.sessionResetAt ? new Date(t.sessionResetAt) : null])
  );
  const afterTableReset = (doc) => {
    const resetAt = resetByTableId.get(String(doc.tableId));
    return !resetAt || new Date(doc.createdAt) > resetAt;
  };

  res.json({
    success: true,
    assignedTables,
    allTables,
    requests: requests.filter(afterTableReset),
    activeOrders: activeOrders.filter(afterTableReset),
  });
});

export const getReceptionistDashboardData = asyncHandler(async (req, res) => {
  const restaurantId = req.tenantId;
  await sweepOverdueRequests(restaurantId);

  const [tables, requests, waiters, activeOrders, recentBills] = await Promise.all([
    Table.find({ restaurantId, isActive: true })
      .populate('assignedWaiterId', 'name email isAvailable')
      .populate('activeOrderId', 'orderNumber status totalAmountINR paymentStatus paymentMethod')
      .sort({ tableNumber: 1 }),
    ServiceRequest.find({ restaurantId })
      .populate('assignedWaiterId', 'name email isAvailable')
      .sort({ createdAt: -1 })
      .limit(60),
    User.find({ restaurantId, role: 'waiter', isActive: true }).select(
      'name email phone isAvailable shift lastActiveAt'
    ),
    Order.find({
      restaurantId,
      status: { $in: ['new', 'accepted', 'preparing', 'ready', 'served'] },
    }).sort({ createdAt: -1 }),
    Order.find({
      restaurantId,
      status: { $ne: 'cancelled' },
    })
      .select('orderNumber tableNumber totalAmountINR status paymentStatus paymentMethod createdAt items')
      .sort({ createdAt: -1 })
      .limit(20),
  ]);

  const resetByTableId = new Map(
    tables.map((t) => [String(t._id), t.sessionResetAt ? new Date(t.sessionResetAt) : null])
  );
  const afterTableReset = (doc) => {
    const resetAt = resetByTableId.get(String(doc.tableId));
    return !resetAt || new Date(doc.createdAt) > resetAt;
  };

  res.json({
    success: true,
    tables,
    requests: requests.filter(afterTableReset),
    waiters,
    activeOrders: activeOrders.filter(afterTableReset),
    recentBills,
  });
});

export const acceptServiceRequest = asyncHandler(async (req, res) => {
  const { requestId } = req.params;
  const now = new Date();

  const reqDoc = await ServiceRequest.findOne({
    _id: requestId,
    restaurantId: req.tenantId,
  });
  if (!reqDoc) throw new ApiError(404, 'Service request not found');

  if (!['pending', 'escalated'].includes(reqDoc.status)) {
    throw new ApiError(400, `Request is already ${reqDoc.status}`);
  }

  reqDoc.status = 'accepted';
  reqDoc.acceptedAt = now;
  reqDoc.assignedWaiterId = req.user._id;
  await reqDoc.save();

  clearRequestEscalationTimer(reqDoc._id);

  const populated = await ServiceRequest.findById(reqDoc._id).populate(
    'assignedWaiterId',
    'name email isAvailable'
  );

  const payload = {
    request: populated,
    requestId: populated._id,
    tableId: populated.tableId,
    tableNumber: populated.tableNumber,
  };

  await dispatchNotification({
    restaurantId: reqDoc.restaurantId,
    branchId: reqDoc.branchId,
    recipientRole: 'customer',
    tableId: reqDoc.tableId,
    tableNumber: reqDoc.tableNumber,
    type: 'request_accepted',
    title: `${req.user.name} accepted your request`,
    message: `Your ${reqDoc.type} request for Table ${reqDoc.tableNumber} has been accepted and is on the way.`,
    payload,
    eventKey: `req_accepted:${reqDoc._id}:${now.getTime()}`,
    socketEvent: 'request:accepted',
  });

  emitToRoom(`restaurant:${reqDoc.restaurantId}:waiter`, 'request:updated', payload);
  emitToRoom(`restaurant:${reqDoc.restaurantId}:receptionist`, 'request:updated', payload);
  emitToRoom(`restaurant:${reqDoc.restaurantId}:owner`, 'request:updated', payload);
  emitToRoom(`table:${reqDoc.restaurantId}:${reqDoc.tableId}`, 'request:updated', payload);

  res.json({ success: true, request: populated });
});

export const updateServiceRequestStatus = asyncHandler(async (req, res) => {
  const { requestId } = req.params;
  const { status, rejectionReason = '' } = req.body;

  const allowed = ['in_progress', 'completed', 'rejected'];
  if (!allowed.includes(status)) {
    throw new ApiError(400, `Invalid status transition: ${status}`);
  }

  const reqDoc = await ServiceRequest.findOne({
    _id: requestId,
    restaurantId: req.tenantId,
  });
  if (!reqDoc) throw new ApiError(404, 'Service request not found');

  clearRequestEscalationTimer(reqDoc._id);
  const now = new Date();
  reqDoc.status = status;
  if (status === 'in_progress') reqDoc.inProgressAt = now;
  if (status === 'completed') reqDoc.completedAt = now;
  if (status === 'rejected') {
    reqDoc.rejectedAt = now;
    reqDoc.rejectionReason = rejectionReason;
  }
  await reqDoc.save();

  const populated = await ServiceRequest.findById(reqDoc._id).populate(
    'assignedWaiterId',
    'name email isAvailable'
  );

  const payload = {
    request: populated,
    requestId: populated._id,
    tableId: populated.tableId,
    tableNumber: populated.tableNumber,
  };

  emitToRoom(`restaurant:${reqDoc.restaurantId}:waiter`, 'request:updated', payload);
  emitToRoom(`restaurant:${reqDoc.restaurantId}:receptionist`, 'request:updated', payload);
  emitToRoom(`restaurant:${reqDoc.restaurantId}:owner`, 'request:updated', payload);
  emitToRoom(`table:${reqDoc.restaurantId}:${reqDoc.tableId}`, 'request:updated', payload);

  res.json({ success: true, request: populated });
});

export const assignWaiterToRequest = asyncHandler(async (req, res) => {
  const { requestId } = req.params;
  const { waiterId } = req.body;

  const [reqDoc, waiter] = await Promise.all([
    ServiceRequest.findOne({ _id: requestId, restaurantId: req.tenantId }),
    User.findOne({ _id: waiterId, restaurantId: req.tenantId, role: 'waiter', isActive: true }),
  ]);

  if (!reqDoc) throw new ApiError(404, 'Service request not found');
  if (!waiter) throw new ApiError(404, 'Target waiter not found');

  clearRequestEscalationTimer(reqDoc._id);

  reqDoc.assignedWaiterId = waiter._id;
  reqDoc.reassignedById = req.user._id;
  reqDoc.status = 'accepted';
  reqDoc.acceptedAt = new Date();
  await reqDoc.save();

  const populated = await ServiceRequest.findById(reqDoc._id).populate(
    'assignedWaiterId',
    'name email isAvailable'
  );

  const payload = {
    request: populated,
    requestId: populated._id,
    tableId: populated.tableId,
    tableNumber: populated.tableNumber,
  };

  await dispatchNotification({
    restaurantId: reqDoc.restaurantId,
    branchId: reqDoc.branchId,
    recipientRole: 'waiter',
    recipientUserId: waiter._id,
    tableId: reqDoc.tableId,
    tableNumber: reqDoc.tableNumber,
    type: 'request_assigned',
    title: `Assigned: Table ${reqDoc.tableNumber} (${reqDoc.type.toUpperCase()})`,
    message: `Receptionist assigned Table ${reqDoc.tableNumber} request to you.`,
    payload,
    eventKey: `req_assigned:${reqDoc._id}:${waiter._id}:${Date.now()}`,
    socketEvent: 'request:assigned',
  });

  emitToRoom(`restaurant:${reqDoc.restaurantId}:receptionist`, 'request:updated', payload);
  emitToRoom(`restaurant:${reqDoc.restaurantId}:waiter`, 'request:updated', payload);
  emitToRoom(`table:${reqDoc.restaurantId}:${reqDoc.tableId}`, 'request:updated', payload);

  res.json({ success: true, request: populated });
});

export const toggleWaiterAvailability = asyncHandler(async (req, res) => {
  const targetUserId = req.body.waiterId || req.user._id;
  const user = await User.findOne({ _id: targetUserId, restaurantId: req.tenantId });
  if (!user) throw new ApiError(404, 'Staff member not found');

  user.isAvailable = typeof req.body.isAvailable === 'boolean' ? req.body.isAvailable : !user.isAvailable;
  await user.save({ validateBeforeSave: false });

  emitToRoom(`restaurant:${req.tenantId}:receptionist`, 'staff:availability', {
    userId: user._id,
    isAvailable: user.isAvailable,
  });

  res.json({ success: true, user: { _id: user._id, name: user.name, isAvailable: user.isAvailable } });
});

export const generateOrSendTableTpin = asyncHandler(async (req, res) => {
  const { tableId } = req.params;
  const { regenerate = false } = req.body || {};

  const table = await Table.findOne({ _id: tableId, restaurantId: req.tenantId });
  if (!table) throw new ApiError(404, 'Table not found');

  const now = new Date();

  // Keep the same table TPIN for the sitting until overall bill payment is done
  if (!table.tpinCode || !['requested', 'sent'].includes(table.tpinStatus)) {
    table.tpinCode = String(crypto.randomInt(1000, 10000));
    table.tpinRequestedAt = table.tpinRequestedAt || now;
  }

  table.tpinStatus = 'sent';
  table.tpinSentAt = now;
  table.tpinExpiresAt = null;
  await table.save();

  const populatedTable = await Table.findById(table._id)
    .populate('assignedWaiterId', 'name email isAvailable')
    .populate('activeOrderId', 'orderNumber status totalAmountINR paymentStatus paymentMethod');

  const payload = {
    table: populatedTable,
    tableId: table._id,
    tableNumber: table.tableNumber,
    tpinCode: table.tpinCode,
    tpinStatus: 'sent',
    sentAt: table.tpinSentAt,
    expiresAt: table.tpinExpiresAt,
  };

  await dispatchNotification({
    restaurantId: req.tenantId,
    branchId: table.branchId,
    recipientRole: 'customer',
    tableId: table._id,
    tableNumber: table.tableNumber,
    type: 'tpin_sent',
    title: `Table ${table.tableNumber} TPIN: ${table.tpinCode}`,
    message: `Enter TPIN ${table.tpinCode} on your phone to confirm your order.`,
    payload,
    eventKey: `tpin_sent:${table._id}:${now.getTime()}`,
    socketEvent: 'tpin:sent',
  });

  emitToRoom(`restaurant:${req.tenantId}:receptionist`, 'table:updated', { table: populatedTable });
  emitToRoom(`restaurant:${req.tenantId}:owner`, 'table:updated', { table: populatedTable });

  res.json({
    success: true,
    table: populatedTable,
    tpinCode: table.tpinCode,
  });
});
