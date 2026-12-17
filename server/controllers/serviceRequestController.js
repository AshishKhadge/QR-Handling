import crypto from 'crypto';
import ServiceRequest from '../models/ServiceRequest.js';
import User from '../models/User.js';
import Table from '../models/Table.js';
import StaffAssignment from '../models/StaffAssignment.js';
import Order from '../models/Order.js';
import WaiterAttendance from '../models/WaiterAttendance.js';
import { ApiError, asyncHandler } from '../middleware/errorHandler.js';
import { clearRequestEscalationTimer, sweepOverdueRequests } from '../services/escalationService.js';
import { dispatchNotification } from '../services/notificationService.js';
import {
  ATTENDANCE_VALIDITY_MS,
  buildWaiterAttendanceClientView,
  ensureWaiterLoginAttendanceOtp,
  isWaiterAttendanceValid,
  serializeWaiterForReception,
} from '../services/attendanceService.js';
import { emitToRoom } from '../sockets/index.js';

export const getWaiterDashboardData = asyncHandler(async (req, res) => {
  const restaurantId = req.tenantId;
  const userId = req.user._id;
  await sweepOverdueRequests(restaurantId);

  const freshWaiter = await User.findById(userId);
  const attResult =
    freshWaiter && freshWaiter.role === 'waiter'
      ? await ensureWaiterLoginAttendanceOtp(freshWaiter)
      : { attendance: null };

  const [requests, activeOrders, allTables] = await Promise.all([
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

  const resetByTableId = new Map(
    allTables.map((t) => [String(t._id), t.sessionResetAt ? new Date(t.sessionResetAt) : null])
  );
  const afterTableReset = (doc) => {
    const resetAt = resetByTableId.get(String(doc.tableId));
    return !resetAt || new Date(doc.createdAt) > resetAt;
  };

  res.json({
    success: true,
    allTables,
    requests: requests.filter(afterTableReset),
    activeOrders: activeOrders.filter(afterTableReset),
    attendance: attResult.attendance,
  });
});

export const getReceptionistDashboardData = asyncHandler(async (req, res) => {
  const restaurantId = req.tenantId;
  await sweepOverdueRequests(restaurantId);

  const [tables, requests, waiters, activeOrders, recentBills, attendanceLogs] = await Promise.all([
    Table.find({ restaurantId, isActive: true })
      .populate('assignedWaiterId', 'name email isAvailable')
      .populate('activeOrderId', 'orderNumber status totalAmountINR paymentStatus paymentMethod')
      .sort({ tableNumber: 1 }),
    ServiceRequest.find({ restaurantId })
      .populate('assignedWaiterId', 'name email isAvailable')
      .sort({ createdAt: -1 })
      .limit(60),
    User.find({ restaurantId, role: 'waiter', isActive: true }).select(
      'name email phone isAvailable shift lastActiveAt attendanceOtpCode attendanceOtpStatus attendanceOtpGeneratedAt attendanceOtpSentAt attendanceVerifiedAt attendanceExpiresAt'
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
    WaiterAttendance.find({ restaurantId })
      .sort({ markedAt: -1 })
      .limit(30),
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
    attendanceLogs,
  });
});

export const acceptServiceRequest = asyncHandler(async (req, res) => {
  const { requestId } = req.params;
  const now = new Date();

  const reqDoc = await ServiceRequest.findOneAndUpdate(
    {
      _id: requestId,
      restaurantId: req.tenantId,
      status: { $in: ['pending', 'escalated'] },
    },
    {
      $set: {
        status: 'accepted',
        acceptedAt: now,
        assignedWaiterId: req.user._id,
      },
    },
    { new: true }
  );

  if (!reqDoc) {
    const existing = await ServiceRequest.findOne({
      _id: requestId,
      restaurantId: req.tenantId,
    }).populate('assignedWaiterId', 'name');
    if (!existing) throw new ApiError(404, 'Service request not found');
    const waiterName = existing.assignedWaiterId?.name;
    throw new ApiError(
      409,
      waiterName
        ? `Request was already accepted by ${waiterName}`
        : `Request is already ${existing.status}`
    );
  }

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
  emitToRoom(`restaurant:${req.tenantId}:waiter`, 'table:updated', { table: populatedTable });
  emitToRoom(`restaurant:${req.tenantId}:waiter`, 'tpin:sent', payload);
  emitToRoom(`restaurant:${req.tenantId}:owner`, 'table:updated', { table: populatedTable });

  res.json({
    success: true,
    table: populatedTable,
    tpinCode: table.tpinCode,
  });
});

export const getWaiterAttendanceStatus = asyncHandler(async (req, res) => {
  const waiter = await User.findOne({ _id: req.user._id, restaurantId: req.tenantId });
  if (!waiter) throw new ApiError(404, 'Waiter account not found');

  if (waiter.role === 'waiter') {
    const result = await ensureWaiterLoginAttendanceOtp(waiter);
    return res.json({ success: true, attendance: result.attendance });
  }

  res.json({ success: true, attendance: null });
});

export const sendWaiterAttendanceOtp = asyncHandler(async (req, res) => {
  const { waiterId } = req.params;
  const { regenerate = false } = req.body || {};

  const waiter = await User.findOne({
    _id: waiterId,
    restaurantId: req.tenantId,
    role: 'waiter',
    isActive: true,
  });
  if (!waiter) throw new ApiError(404, 'Waiter not found');

  const now = new Date();
  if (isWaiterAttendanceValid(waiter, now) && !req.body?.force) {
    return res.json({
      success: true,
      alreadyVerified: true,
      waiter: serializeWaiterForReception(waiter),
      otpCode: '',
    });
  }

  if (
    regenerate ||
    !waiter.attendanceOtpCode ||
    !['generated', 'sent'].includes(waiter.attendanceOtpStatus)
  ) {
    waiter.attendanceOtpCode = String(crypto.randomInt(1000, 10000));
    waiter.attendanceOtpGeneratedAt = waiter.attendanceOtpGeneratedAt || now;
    waiter.attendanceVerifiedAt = null;
    waiter.attendanceExpiresAt = null;
  }

  waiter.attendanceOtpStatus = 'sent';
  waiter.attendanceOtpSentAt = now;
  await waiter.save({ validateBeforeSave: false });

  const waiterSnapshot = serializeWaiterForReception(waiter);
  const clientAttendance = buildWaiterAttendanceClientView(waiter, now);

  const waiterPayload = {
    waiterId: waiter._id,
    waiterName: waiter.name,
    otpCode: waiter.attendanceOtpCode,
    attendance: clientAttendance,
  };

  emitToRoom(
    `restaurant:${req.tenantId}:waiter:${waiter._id}`,
    'attendance:otp-sent',
    waiterPayload
  );

  await dispatchNotification({
    restaurantId: req.tenantId,
    branchId: waiter.branchId,
    recipientRole: 'waiter',
    recipientUserId: waiter._id,
    type: 'attendance_otp_sent',
    title: `Attendance OTP Sent: ${waiter.attendanceOtpCode}`,
    message: `Reception sent your 6-hour attendance OTP (${waiter.attendanceOtpCode}). Enter it to mark attendance.`,
    payload: waiterPayload,
    eventKey: `att_otp_sent:${waiter._id}:${now.getTime()}`,
    socketEvent: 'attendance:otp-sent',
  });

  emitToRoom(`restaurant:${req.tenantId}:receptionist`, 'attendance:updated', {
    waiter: waiterSnapshot,
  });
  emitToRoom(`restaurant:${req.tenantId}:owner`, 'attendance:updated', {
    waiter: waiterSnapshot,
  });

  res.json({
    success: true,
    waiter: waiterSnapshot,
    otpCode: waiter.attendanceOtpCode,
  });
});

export const verifyWaiterAttendanceOtp = asyncHandler(async (req, res) => {
  const entered = String(req.body?.otpCode || '').trim();
  const waiter = await User.findOne({ _id: req.user._id, restaurantId: req.tenantId });
  if (!waiter) throw new ApiError(404, 'Waiter not found');

  if (!entered || entered.length !== 4) {
    const err = new ApiError(400, 'Please enter all 4 digits of your Attendance OTP.', {
      code: 'INVALID_ATTENDANCE_OTP',
    });
    err.code = 'INVALID_ATTENDANCE_OTP';
    throw err;
  }

  if (!waiter.attendanceOtpCode || !['generated', 'sent'].includes(waiter.attendanceOtpStatus)) {
    const err = new ApiError(400, 'No active Attendance OTP found. Ask Reception to send one.', {
      code: 'ATTENDANCE_OTP_NOT_FOUND',
    });
    err.code = 'ATTENDANCE_OTP_NOT_FOUND';
    throw err;
  }

  if (waiter.attendanceOtpStatus !== 'sent') {
    const err = new ApiError(400, 'Please wait for Reception to send the Attendance OTP to you first.', {
      code: 'ATTENDANCE_OTP_NOT_SENT',
    });
    err.code = 'ATTENDANCE_OTP_NOT_SENT';
    throw err;
  }

  if (entered !== String(waiter.attendanceOtpCode)) {
    const err = new ApiError(
      400,
      'Wrong Attendance OTP entered. Please check the 4-digit OTP sent by Reception.',
      { code: 'INVALID_ATTENDANCE_OTP' }
    );
    err.code = 'INVALID_ATTENDANCE_OTP';
    throw err;
  }

  const now = new Date();
  const expiresAt = new Date(now.getTime() + ATTENDANCE_VALIDITY_MS);

  waiter.attendanceOtpStatus = 'verified';
  waiter.attendanceOtpCode = '';
  waiter.attendanceVerifiedAt = now;
  waiter.attendanceExpiresAt = expiresAt;
  waiter.isAvailable = true;
  await waiter.save({ validateBeforeSave: false });

  const attendanceLog = await WaiterAttendance.create({
    restaurantId: req.tenantId,
    branchId: waiter.branchId || null,
    waiterId: waiter._id,
    waiterName: waiter.name,
    waiterEmail: waiter.email,
    otpCode: entered,
    markedAt: now,
    expiresAt,
  });

  const waiterSnapshot = serializeWaiterForReception(waiter);
  const clientAttendance = buildWaiterAttendanceClientView(waiter, now);

  await dispatchNotification({
    restaurantId: req.tenantId,
    branchId: waiter.branchId,
    recipientRole: 'receptionist',
    type: 'attendance_marked',
    title: `Attendance Marked • ${waiter.name}`,
    message: `${waiter.name} verified attendance OTP. Valid for 6 hours until ${expiresAt.toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    })}.`,
    payload: { waiter: waiterSnapshot, attendanceLog },
    eventKey: `att_marked:${waiter._id}:${now.getTime()}`,
    socketEvent: 'attendance:marked',
  });

  emitToRoom(`restaurant:${req.tenantId}:receptionist`, 'attendance:updated', {
    waiter: waiterSnapshot,
    attendanceLog,
  });
  emitToRoom(`restaurant:${req.tenantId}:owner`, 'attendance:updated', {
    waiter: waiterSnapshot,
    attendanceLog,
  });

  res.json({
    success: true,
    attendance: clientAttendance,
    attendanceLog,
    expiresAt,
  });
});

export const getWaiterAttendanceReport = asyncHandler(async (req, res) => {
  const restaurantId = req.tenantId;
  const { waiterId, dateFrom, dateTo } = req.query;

  const logQuery = { restaurantId };
  if (waiterId && waiterId !== 'all') {
    logQuery.waiterId = waiterId;
  }
  if (dateFrom || dateTo) {
    logQuery.markedAt = {};
    if (dateFrom) {
      logQuery.markedAt.$gte = new Date(`${dateFrom}T00:00:00.000Z`);
    }
    if (dateTo) {
      logQuery.markedAt.$lte = new Date(`${dateTo}T23:59:59.999Z`);
    }
  }

  const [waiters, logs] = await Promise.all([
    User.find({ restaurantId, role: 'waiter' })
      .select(
        'name email phone shift isActive isAvailable attendanceOtpStatus attendanceVerifiedAt attendanceExpiresAt lastActiveAt'
      )
      .sort({ name: 1 }),
    WaiterAttendance.find(logQuery).sort({ markedAt: -1 }).limit(300),
  ]);

  const now = new Date();
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);

  const logsByWaiter = new Map();
  for (const log of logs) {
    const key = String(log.waiterId);
    if (!logsByWaiter.has(key)) logsByWaiter.set(key, []);
    logsByWaiter.get(key).push(log);
  }

  const waiterSummaries = waiters
    .filter((w) => !waiterId || waiterId === 'all' || String(w._id) === String(waiterId))
    .map((w) => {
      const wLogs = logsByWaiter.get(String(w._id)) || [];
      const todayCheckIns = wLogs.filter(
        (l) => new Date(l.markedAt).getTime() >= startOfToday.getTime()
      ).length;
      const currentlyPresent = isWaiterAttendanceValid(w, now);

      return {
        waiterId: w._id,
        name: w.name,
        email: w.email,
        phone: w.phone,
        shift: w.shift || 'Full Day',
        isActive: w.isActive,
        currentlyPresent,
        attendanceOtpStatus: w.attendanceOtpStatus || 'none',
        currentVerifiedAt: w.attendanceVerifiedAt || null,
        currentExpiresAt: w.attendanceExpiresAt || null,
        totalCheckIns: wLogs.length,
        todayCheckIns,
        totalValidHours: wLogs.length * 6,
        lastMarkedAt: wLogs[0]?.markedAt || w.attendanceVerifiedAt || null,
        lastOtpCode: wLogs[0]?.otpCode || '',
      };
    });

  const presentNow = waiterSummaries.filter((w) => w.currentlyPresent).length;
  const todayCheckIns = logs.filter(
    (l) => new Date(l.markedAt).getTime() >= startOfToday.getTime()
  ).length;

  res.json({
    success: true,
    summary: {
      totalWaiters: waiterSummaries.length,
      presentNow,
      absentOrExpired: Math.max(0, waiterSummaries.length - presentNow),
      totalCheckIns: logs.length,
      todayCheckIns,
    },
    waiterSummaries,
    logs,
  });
});
