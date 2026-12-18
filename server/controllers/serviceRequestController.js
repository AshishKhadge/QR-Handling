import crypto from 'crypto';
import ServiceRequest from '../models/ServiceRequest.js';
import User from '../models/User.js';
import Table from '../models/Table.js';
import StaffAssignment from '../models/StaffAssignment.js';
import Order from '../models/Order.js';
import Payment from '../models/Payment.js';
import Restaurant from '../models/Restaurant.js';
import WaiterAttendance from '../models/WaiterAttendance.js';
import WaiterDailyAttendance from '../models/WaiterDailyAttendance.js';
import { ApiError, asyncHandler } from '../middleware/errorHandler.js';
import { clearRequestEscalationTimer, sweepOverdueRequests } from '../services/escalationService.js';
import { dispatchNotification } from '../services/notificationService.js';
import { buildConsolidatedBillSummary, createInvoiceForOrder } from '../services/invoiceService.js';
import {
  getTableSittingOrderFilter,
  resetTableAfterOverallPayment,
} from '../services/tableSessionService.js';
import {
  ATTENDANCE_VALIDITY_MS,
  RECENT_ATTENDANCE_LOG_TTL_MS,
  buildWaiterAttendanceClientView,
  ensureWaiterLoginAttendanceOtp,
  getIstDateParts,
  isWaiterAttendanceValid,
  serializeWaiterForReception,
  upsertWaiterDailyAttendance,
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

  const [attendanceLog] = await Promise.all([
    WaiterAttendance.create({
      restaurantId: req.tenantId,
      branchId: waiter.branchId || null,
      waiterId: waiter._id,
      waiterName: waiter.name,
      waiterEmail: waiter.email,
      otpCode: entered,
      markedAt: now,
      expiresAt,
    }),
    upsertWaiterDailyAttendance({
      restaurantId: req.tenantId,
      branchId: waiter.branchId || null,
      waiterId: waiter._id,
      waiterName: waiter.name,
      markedAt: now,
      otpCode: entered,
    }),
  ]);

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
  const { waiterId, dateFrom, dateTo, month: monthParam } = req.query;

  const now = new Date();
  const cutoff24h = new Date(now.getTime() - RECENT_ATTENDANCE_LOG_TTL_MS);
  const istToday = getIstDateParts(now);

  // Sync any existing session logs into permanent daily sheet records before purging logs older than 24h
  const allUnpurgedLogs = await WaiterAttendance.find({ restaurantId }).sort({ markedAt: -1 }).limit(500);
  if (allUnpurgedLogs.length > 0) {
    await WaiterDailyAttendance.bulkWrite(
      allUnpurgedLogs.map((l) => {
        const parts = getIstDateParts(l.markedAt || l.createdAt || now);
        return {
          updateOne: {
            filter: { restaurantId, waiterId: l.waiterId, dateKey: parts.dateKey },
            update: {
              $setOnInsert: {
                branchId: l.branchId || null,
                waiterName: l.waiterName || 'Waiter',
                year: parts.year,
                month: parts.month,
                day: parts.day,
                status: 'present',
                checkInCount: 1,
                firstMarkedAt: l.markedAt || now,
                lastMarkedAt: l.markedAt || now,
                lastOtpCode: l.otpCode || '',
              },
            },
            upsert: true,
          },
        };
      }),
      { ordered: false }
    );
  }

  // Strictly clear recent waiter attendance logs older than 24 hours
  await WaiterAttendance.deleteMany({
    restaurantId,
    markedAt: { $lt: cutoff24h },
  });

  // Parse requested YYYY-MM month for the Monthly Attendance Sheet (defaults to current IST month)
  const monthMatch = /^(\d{4})-(\d{2})$/.exec(String(monthParam || ''));
  const targetYear = monthMatch ? Number(monthMatch[1]) : istToday.year;
  const targetMonth = monthMatch
    ? Math.max(1, Math.min(12, Number(monthMatch[2])))
    : istToday.month;
  const pad2 = (n) => String(n).padStart(2, '0');
  const monthKey = `${targetYear}-${pad2(targetMonth)}`;
  const daysInMonth = new Date(targetYear, targetMonth, 0).getDate();
  const monthLabel = new Date(Date.UTC(targetYear, targetMonth - 1, 15)).toLocaleString('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });

  const logQuery = {
    restaurantId,
    markedAt: { $gte: cutoff24h },
  };
  if (waiterId && waiterId !== 'all') {
    logQuery.waiterId = waiterId;
  }
  if (dateFrom || dateTo) {
    if (dateFrom) {
      const fromD = new Date(`${dateFrom}T00:00:00.000Z`);
      if (fromD > logQuery.markedAt.$gte) logQuery.markedAt.$gte = fromD;
    }
    if (dateTo) {
      logQuery.markedAt.$lte = new Date(`${dateTo}T23:59:59.999Z`);
    }
  }

  const dailyQuery = {
    restaurantId,
    year: targetYear,
    month: targetMonth,
  };
  if (waiterId && waiterId !== 'all') {
    dailyQuery.waiterId = waiterId;
  }

  const [waiters, logs, dailyRecords] = await Promise.all([
    User.find({ restaurantId, role: 'waiter' })
      .select(
        'name email phone shift isActive isAvailable attendanceOtpStatus attendanceVerifiedAt attendanceExpiresAt lastActiveAt'
      )
      .sort({ name: 1 }),
    WaiterAttendance.find(logQuery).sort({ markedAt: -1 }).limit(300),
    WaiterDailyAttendance.find(dailyQuery).lean(),
  ]);

  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);

  const logsByWaiter = new Map();
  for (const log of logs) {
    const key = String(log.waiterId);
    if (!logsByWaiter.has(key)) logsByWaiter.set(key, []);
    logsByWaiter.get(key).push(log);
  }

  const dailyByWaiterDate = new Map();
  for (const rec of dailyRecords) {
    dailyByWaiterDate.set(`${String(rec.waiterId)}_${rec.dateKey}`, rec);
  }

  const filteredWaiters = waiters.filter(
    (w) => !waiterId || waiterId === 'all' || String(w._id) === String(waiterId)
  );

  const monthlySheetWaiters = filteredWaiters.map((w) => {
    const days = [];
    let presentDaysCount = 0;
    let absentDaysCount = 0;

    for (let d = 1; d <= daysInMonth; d += 1) {
      const dateKey = `${monthKey}-${pad2(d)}`;
      const rec = dailyByWaiterDate.get(`${String(w._id)}_${dateKey}`) || null;
      const isCurrentlyPresentToday =
        dateKey === istToday.dateKey && isWaiterAttendanceValid(w, now);

      let state = 'upcoming';
      if (rec || isCurrentlyPresentToday) {
        state = 'present';
        presentDaysCount += 1;
      } else if (dateKey <= istToday.dateKey) {
        state = 'absent';
        absentDaysCount += 1;
      }

      days.push({
        day: d,
        dateKey,
        state,
        checkInCount: rec?.checkInCount || (isCurrentlyPresentToday ? 1 : 0),
        firstMarkedAt: rec?.firstMarkedAt || (isCurrentlyPresentToday ? w.attendanceVerifiedAt : null),
        lastMarkedAt: rec?.lastMarkedAt || (isCurrentlyPresentToday ? w.attendanceVerifiedAt : null),
      });
    }

    const elapsedDays = presentDaysCount + absentDaysCount;
    const attendancePercent = elapsedDays > 0 ? Math.round((presentDaysCount / elapsedDays) * 100) : 0;

    return {
      waiterId: w._id,
      name: w.name,
      email: w.email,
      shift: w.shift || 'Full Day',
      isActive: w.isActive,
      currentlyPresent: isWaiterAttendanceValid(w, now),
      presentDaysCount,
      absentDaysCount,
      attendancePercent,
      days,
    };
  });

  const waiterSummaries = filteredWaiters.map((w) => {
    const wLogs = logsByWaiter.get(String(w._id)) || [];
    const todayCheckIns = wLogs.filter(
      (l) => new Date(l.markedAt).getTime() >= startOfToday.getTime()
    ).length;
    const currentlyPresent = isWaiterAttendanceValid(w, now);
    const sheetRow = monthlySheetWaiters.find((m) => String(m.waiterId) === String(w._id));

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
      presentDaysInMonth: sheetRow?.presentDaysCount || 0,
      absentDaysInMonth: sheetRow?.absentDaysCount || 0,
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
    monthlySheet: {
      month: monthKey,
      monthLabel,
      year: targetYear,
      monthNumber: targetMonth,
      daysInMonth,
      todayDateKey: istToday.dateKey,
      waiters: monthlySheetWaiters,
    },
    waiterSummaries,
    logs,
  });
});

export const collectBillAndSettle = asyncHandler(async (req, res) => {
  const { requestId } = req.params;
  const { tipINR: tipOverride, paymentMethod: methodOverride } = req.body || {};

  const reqDoc = await ServiceRequest.findOne({
    _id: requestId,
    restaurantId: req.tenantId,
  });
  if (!reqDoc) throw new ApiError(404, 'Bill collection request not found');

  if (reqDoc.status === 'completed') {
    throw new ApiError(409, 'This bill has already been collected and settled.');
  }

  if (
    reqDoc.assignedWaiterId &&
    req.user.role === 'waiter' &&
    String(reqDoc.assignedWaiterId) !== String(req.user._id)
  ) {
    throw new ApiError(403, 'This bill collection request is already claimed by another waiter.');
  }

  const [restaurant, table] = await Promise.all([
    Restaurant.findById(req.tenantId),
    Table.findOne({ _id: reqDoc.tableId, restaurantId: req.tenantId }),
  ]);
  if (!table) throw new ApiError(404, 'Table not found');

  clearRequestEscalationTimer(reqDoc._id);

  const sittingFilter = getTableSittingOrderFilter(req.tenantId, table);
  const unpaidOrders = await Order.find({
    ...sittingFilter,
    paymentStatus: { $ne: 'paid' },
  }).sort({ createdAt: 1 });

  const now = new Date();
  const rawTip =
    tipOverride !== undefined ? Number(tipOverride) : Number(reqDoc.billDetails?.tipINR || 0);
  const cleanTipINR =
    Number.isFinite(rawTip) && rawTip > 0
      ? Number(Math.min(100000, rawTip).toFixed(2))
      : 0;
  const rawMethod = String(
    methodOverride || reqDoc.billDetails?.paymentMethod || 'cash'
  ).toLowerCase();
  const cleanMethod = ['cash', 'card', 'upi'].includes(rawMethod) ? rawMethod : 'cash';
  const storedPaymentMethod = cleanMethod === 'cash' || cleanMethod === 'card' || cleanMethod === 'upi' ? cleanMethod : 'cash';

  const batchReceipt = `rcpt_w_${table.tableNumber}_${Date.now().toString(36)}`;
  const settledOrders = [];
  const invoices = [];

  for (let idx = 0; idx < unpaidOrders.length; idx += 1) {
    const ord = unpaidOrders[idx];
    const ordTip = idx === unpaidOrders.length - 1 ? cleanTipINR : 0;
    const payment = await Payment.create({
      restaurantId: req.tenantId,
      branchId: ord.branchId || table.branchId || null,
      orderId: ord._id,
      tableId: table._id,
      tableNumber: table.tableNumber,
      paymentCategory: 'order',
      amountINR: Number((Number(ord.totalAmountINR || 0) + ordTip).toFixed(2)),
      tipINR: ordTip,
      method: storedPaymentMethod,
      status: 'captured',
      receipt: `${batchReceipt}_${ord.orderNumber}`,
      paidAt: now,
    });
    ord.tipINR = ordTip;
    ord.paymentStatus = 'paid';
    ord.paymentMethod = cleanMethod === 'upi' ? 'upi' : 'cash';
    await ord.save();
    settledOrders.push(ord);
    const inv = await createInvoiceForOrder({ order: ord, payment });
    invoices.push(inv);
  }

  // Fallback: if orders were already marked paid before Bill Collected, gather them for receipt summary
  const sittingOrdersForSummary = settledOrders.length
    ? settledOrders
    : await Order.find(sittingFilter).sort({ createdAt: 1 });

  const settledBillSummary = buildConsolidatedBillSummary({
    restaurant,
    table,
    settledOrders: sittingOrdersForSummary,
    invoices,
    tipINR: cleanTipINR,
    paymentMethod: cleanMethod,
    collectedByName: req.user.name,
    settledAt: now,
  });

  reqDoc.status = 'completed';
  reqDoc.completedAt = now;
  if (!reqDoc.acceptedAt) reqDoc.acceptedAt = now;
  reqDoc.assignedWaiterId = reqDoc.assignedWaiterId || req.user._id;
  reqDoc.billDetails = {
    ...(reqDoc.billDetails?.toObject ? reqDoc.billDetails.toObject() : reqDoc.billDetails || {}),
    paymentMethod: cleanMethod,
    subtotalINR: settledBillSummary.subtotalINR,
    taxesINR: Number(
      ((settledBillSummary.cgstINR || 0) + (settledBillSummary.sgstINR || 0) + (settledBillSummary.serviceChargeINR || 0)).toFixed(2)
    ),
    tipINR: cleanTipINR,
    totalAmountINR: settledBillSummary.grandTotalINR,
    collectedByWaiterId: req.user._id,
    collectedByWaiterName: req.user.name,
    collectedAt: now,
  };
  await reqDoc.save();

  const targetSessionId =
    reqDoc.sessionId || sittingOrdersForSummary[0]?.sessionId || table.currentSessionId || '';

  const resetResult = await resetTableAfterOverallPayment({
    restaurantId: req.tenantId,
    tableId: table._id,
    settledSessionId: targetSessionId,
    settledBill: settledBillSummary,
    forceReset: true,
  });

  const populatedReq = await ServiceRequest.findById(reqDoc._id).populate(
    'assignedWaiterId',
    'name email isAvailable'
  );

  const reqPayload = {
    request: populatedReq,
    requestId: populatedReq._id,
    tableId: populatedReq.tableId,
    tableNumber: populatedReq.tableNumber,
  };

  const billPayload = {
    order: settledOrders[settledOrders.length - 1] || null,
    orders: settledOrders,
    invoice: invoices[invoices.length - 1] || null,
    invoices,
    settledBillSummary,
    collectedByName: req.user.name,
    table: resetResult.table,
    tableReset: resetResult.tableReset,
    request: populatedReq,
  };

  await dispatchNotification({
    restaurantId: req.tenantId,
    branchId: table.branchId,
    recipientRole: 'receptionist',
    tableId: table._id,
    tableNumber: table.tableNumber,
    type: 'payment_success',
    title: `Bill Collected • Table ${table.tableNumber}`,
    message: `${req.user.name} collected ₹${settledBillSummary.grandTotalINR.toFixed(2)} (${cleanMethod.toUpperCase()}${cleanTipINR > 0 ? `, incl. ₹${cleanTipINR} tip` : ''}).`,
    payload: billPayload,
    eventKey: `bill_collected:${reqDoc._id}`,
    socketEvent: 'payment:success',
  });

  emitToRoom(`restaurant:${req.tenantId}:waiter`, 'request:updated', reqPayload);
  emitToRoom(`restaurant:${req.tenantId}:waiter`, 'payment:success', billPayload);
  emitToRoom(`restaurant:${req.tenantId}:receptionist`, 'request:updated', reqPayload);
  emitToRoom(`restaurant:${req.tenantId}:owner`, 'request:updated', reqPayload);
  emitToRoom(`restaurant:${req.tenantId}:owner`, 'payment:success', billPayload);
  emitToRoom(`table:${req.tenantId}:${table._id}`, 'request:updated', reqPayload);
  emitToRoom(`table:${req.tenantId}:${table._id}`, 'payment:success', billPayload);
  emitToRoom(`table:${req.tenantId}:${table._id}`, 'bill:collected', billPayload);

  res.json({
    success: true,
    request: populatedReq,
    orders: settledOrders,
    invoices,
    settledBillSummary,
    table: resetResult.table,
    tableReset: resetResult.tableReset,
  });
});
