import crypto from 'crypto';
import WaiterDailyAttendance from '../models/WaiterDailyAttendance.js';
import { dispatchNotification } from './notificationService.js';
import { emitToRoom } from '../sockets/index.js';

export const ATTENDANCE_VALIDITY_HOURS = 6;
export const ATTENDANCE_VALIDITY_MS = ATTENDANCE_VALIDITY_HOURS * 60 * 60 * 1000;
export const RECENT_ATTENDANCE_LOG_TTL_MS = 24 * 60 * 60 * 1000;

export const getIstDateParts = (date = new Date()) => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(date));
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  const year = Number(map.year);
  const month = Number(map.month);
  const day = Number(map.day);
  return {
    year,
    month,
    day,
    dateKey: `${map.year}-${map.month}-${map.day}`,
    monthKey: `${map.year}-${map.month}`,
  };
};

export const upsertWaiterDailyAttendance = async ({
  restaurantId,
  branchId = null,
  waiterId,
  waiterName,
  markedAt = new Date(),
  otpCode = '',
}) => {
  const { year, month, day, dateKey } = getIstDateParts(markedAt);
  return WaiterDailyAttendance.findOneAndUpdate(
    { restaurantId, waiterId, dateKey },
    {
      $setOnInsert: {
        branchId,
        waiterName,
        year,
        month,
        day,
        status: 'present',
        firstMarkedAt: markedAt,
      },
      $set: {
        lastMarkedAt: markedAt,
        lastOtpCode: otpCode,
        waiterName,
      },
      $inc: { checkInCount: 1 },
    },
    { upsert: true, new: true }
  );
};

export const isWaiterAttendanceValid = (user, now = new Date()) =>
  Boolean(
    user &&
      user.attendanceOtpStatus === 'verified' &&
      user.attendanceExpiresAt &&
      new Date(user.attendanceExpiresAt) > now
  );

/**
 * Returns waiter-safe attendance state (never exposes attendanceOtpCode before Reception sends it).
 */
export const buildWaiterAttendanceClientView = (user, now = new Date()) => {
  if (!user || user.role !== 'waiter') {
    return null;
  }

  if (isWaiterAttendanceValid(user, now)) {
    return {
      status: 'verified',
      isMarked: true,
      otpCode: '',
      generatedAt: user.attendanceOtpGeneratedAt || null,
      sentAt: user.attendanceOtpSentAt || null,
      verifiedAt: user.attendanceVerifiedAt || null,
      expiresAt: user.attendanceExpiresAt || null,
    };
  }

  if (user.attendanceOtpStatus === 'sent' && user.attendanceOtpCode) {
    return {
      status: 'sent',
      isMarked: false,
      otpCode: user.attendanceOtpCode,
      generatedAt: user.attendanceOtpGeneratedAt || null,
      sentAt: user.attendanceOtpSentAt || null,
      verifiedAt: null,
      expiresAt: null,
    };
  }

  if (user.attendanceOtpStatus === 'generated' && user.attendanceOtpCode) {
    return {
      status: 'generated',
      isMarked: false,
      otpCode: '',
      generatedAt: user.attendanceOtpGeneratedAt || null,
      sentAt: null,
      verifiedAt: null,
      expiresAt: null,
    };
  }

  return {
    status: 'none',
    isMarked: false,
    otpCode: '',
    generatedAt: null,
    sentAt: null,
    verifiedAt: null,
    expiresAt: null,
  };
};

export const serializeWaiterForReception = (user) => ({
  _id: user._id,
  name: user.name,
  email: user.email,
  phone: user.phone,
  isAvailable: user.isAvailable,
  shift: user.shift,
  lastActiveAt: user.lastActiveAt,
  attendanceOtpCode: user.attendanceOtpCode || '',
  attendanceOtpStatus: user.attendanceOtpStatus || 'none',
  attendanceOtpGeneratedAt: user.attendanceOtpGeneratedAt || null,
  attendanceOtpSentAt: user.attendanceOtpSentAt || null,
  attendanceVerifiedAt: user.attendanceVerifiedAt || null,
  attendanceExpiresAt: user.attendanceExpiresAt || null,
});

/**
 * Generates an attendance OTP at the receptionist panel when a waiter logs in
 * (or when their previous 6-hour attendance window has expired).
 */
export const ensureWaiterLoginAttendanceOtp = async (user, { forceNew = false } = {}) => {
  if (!user || user.role !== 'waiter' || !user.restaurantId) {
    return { generated: false, attendance: null };
  }

  const now = new Date();
  if (!forceNew && isWaiterAttendanceValid(user, now)) {
    return {
      generated: false,
      attendance: buildWaiterAttendanceClientView(user, now),
    };
  }

  if (
    !forceNew &&
    ['generated', 'sent'].includes(user.attendanceOtpStatus) &&
    Boolean(user.attendanceOtpCode)
  ) {
    return {
      generated: false,
      attendance: buildWaiterAttendanceClientView(user, now),
    };
  }

  const otpCode = String(crypto.randomInt(1000, 10000));
  user.attendanceOtpCode = otpCode;
  user.attendanceOtpStatus = 'generated';
  user.attendanceOtpGeneratedAt = now;
  user.attendanceOtpSentAt = null;
  user.attendanceVerifiedAt = null;
  user.attendanceExpiresAt = null;
  await user.save({ validateBeforeSave: false });

  const waiterSnapshot = serializeWaiterForReception(user);
  const payload = {
    waiter: waiterSnapshot,
    waiterId: user._id,
    waiterName: user.name,
    otpCode,
    status: 'generated',
  };

  await dispatchNotification({
    restaurantId: user.restaurantId,
    branchId: user.branchId,
    recipientRole: 'receptionist',
    type: 'attendance_otp_generated',
    title: `Waiter Login OTP • ${user.name}`,
    message: `${user.name} signed in. Attendance OTP ${otpCode} is ready to send.`,
    payload,
    eventKey: `att_otp_gen:${user._id}:${now.getTime()}`,
    socketEvent: 'attendance:otp-requested',
  });

  emitToRoom(`restaurant:${user.restaurantId}:receptionist`, 'attendance:updated', payload);
  emitToRoom(`restaurant:${user.restaurantId}:owner`, 'attendance:updated', payload);

  return {
    generated: true,
    attendance: buildWaiterAttendanceClientView(user, now),
  };
};
