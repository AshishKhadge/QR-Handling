import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  FiAlertCircle,
  FiAlertTriangle,
  FiBell,
  FiCheck,
  FiCheckCircle,
  FiClock,
  FiCreditCard,
  FiFileText,
  FiKey,
  FiLock,
  FiPlay,
  FiRefreshCw,
  FiSend,
  FiShield,
  FiTruck,
  FiX,
} from 'react-icons/fi';
import DashboardLayout from '../layouts/DashboardLayout';
import api, { getAuthToken } from '../services/api';
import { getSocket, isDuplicateSocketEvent, isRealtimeSocketEnabled } from '../services/socket';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import StatusBadge from '../components/common/StatusBadge';
import { DashboardSkeleton } from '../components/common/Skeleton';
import {
  getBrowserNotificationStatus,
  initAudioUnlockListeners,
  playNotificationChime,
  requestBrowserNotificationPermission,
  showBrowserNotification,
  startContinuousAlarm,
  stopContinuousAlarm,
  triggerMobileVibration,
} from '../utils/sound';
import { formatINR, formatTimeAgo, getSecondsRemaining } from '../utils/format';

export default function WaiterDashboard() {
  const { user, refreshSession } = useAuth();
  const { addToast } = useToast();

  const [loading, setLoading] = useState(true);
  const [allTables, setAllTables] = useState([]);
  const [requests, setRequests] = useState([]);
  const [activeOrders, setActiveOrders] = useState([]);
  const [sendingTpinTableId, setSendingTpinTableId] = useState(null);
  const [isAvailable, setIsAvailable] = useState(user?.isAvailable ?? true);
  const [nowTick, setNowTick] = useState(Date.now());
  const [notifTick, setNotifTick] = useState(0);
  const [activeSection, setActiveSection] = useState('requests');
  const [liveCallAlert, setLiveCallAlert] = useState(null);
  const [acceptingOrderId, setAcceptingOrderId] = useState(null);
  const [servingOrderId, setServingOrderId] = useState(null);
  const [collectingBillReqId, setCollectingBillReqId] = useState(null);

  // Waiter 6-Hour Attendance OTP Verification
  const [attendance, setAttendance] = useState(() => user?.attendance || null);
  const [attendanceSynced, setAttendanceSynced] = useState(
    () => Boolean(user?.attendance?.isMarked)
  );
  const [otpDigits, setOtpDigits] = useState(['', '', '', '']);
  const [verifyingOtp, setVerifyingOtp] = useState(false);
  const [otpShakeKey, setOtpShakeKey] = useState(0);
  const [otpErrorPopup, setOtpErrorPopup] = useState({ open: false, title: '', message: '' });
  const [attendanceSuccessBanner, setAttendanceSuccessBanner] = useState(false);
  const otpInputRefs = useRef([]);
  const lastAnnouncedAttOtpRef = useRef('');

  const initialLoadDoneRef = useRef(false);
  const seenRequestIdsRef = useRef(new Set());
  const seenReadyOrderIdsRef = useRef(new Set());

  const fireWaiterAlert = ({
    title,
    message,
    variant = 'urgent',
    tag,
    request = null,
    switchToRequests = false,
  }) => {
    setNotifTick((t) => t + 1);
    playNotificationChime(variant);
    triggerMobileVibration(variant === 'urgent' ? [280, 110, 280, 110, 380] : [180, 90, 180]);
    showBrowserNotification({ title, body: message, tag });
    if (request) {
      setLiveCallAlert(request);
      if (switchToRequests) setActiveSection('requests');
    }
    addToast({
      title,
      message,
      type: variant === 'urgent' ? 'warning' : 'success',
      duration: 8000,
    });
  };

  const loadData = async () => {
    try {
      const { data } = await api.get('/service-requests/waiter');
      const incomingRequests = data.requests || [];
      const incomingOrders = data.activeOrders || [];

      if (!initialLoadDoneRef.current) {
        incomingRequests.forEach((r) => seenRequestIdsRef.current.add(String(r._id)));
        incomingOrders
          .filter((o) => o.status === 'ready')
          .forEach((o) => seenReadyOrderIdsRef.current.add(String(o._id)));
        initialLoadDoneRef.current = true;
      } else {
        // Detect new incoming customer calls / waiter assignments during polling (e.g. Vercel serverless)
        const newlyArrivedReqs = incomingRequests.filter(
          (r) =>
            !seenRequestIdsRef.current.has(String(r._id)) &&
            ['pending', 'escalated', 'accepted'].includes(r.status)
        );
        incomingRequests.forEach((r) => seenRequestIdsRef.current.add(String(r._id)));

        if (newlyArrivedReqs.length > 0) {
          const newest = newlyArrivedReqs[0];
          fireWaiterAlert({
            title: `Table ${newest.tableNumber}: ${String(newest.type || 'Waiter').toUpperCase()} Call`,
            message:
              newest.details ||
              `Customer at Table ${newest.tableNumber} called staff. Accept within 60 seconds.`,
            variant: 'urgent',
            tag: `req-${newest._id}`,
            request: newest,
            switchToRequests: true,
          });
        }

        const newlyReadyOrders = incomingOrders.filter(
          (o) =>
            o.status === 'ready' &&
            !o.deliveryAcceptedById &&
            !seenReadyOrderIdsRef.current.has(String(o._id))
        );
        incomingOrders
          .filter((o) => o.status === 'ready')
          .forEach((o) => seenReadyOrderIdsRef.current.add(String(o._id)));

        if (newlyReadyOrders.length > 0 && newlyArrivedReqs.length === 0) {
          const ord = newlyReadyOrders[0];
          fireWaiterAlert({
            title: `Food Ready • Table ${ord.tableNumber}`,
            message: `Order ${ord.orderNumber} is ready at the kitchen pass. First to accept delivers it.`,
            variant: 'order',
            tag: `ord-${ord._id}`,
          });
        }
      }

      setAllTables(data.allTables || []);
      setRequests(incomingRequests);
      setActiveOrders(incomingOrders);
      if ('attendance' in data) {
        setAttendance(data.attendance);
        setAttendanceSynced(true);
      }
    } catch (err) {
      addToast({
        title: 'Failed to load waiter desk',
        message: err.response?.data?.message,
        type: 'error',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    initAudioUnlockListeners();
    const requestOnFirstTap = () => {
      if (getBrowserNotificationStatus() === 'default') {
        requestBrowserNotificationPermission();
      }
      window.removeEventListener('pointerdown', requestOnFirstTap, true);
    };
    window.addEventListener('pointerdown', requestOnFirstTap, true);

    loadData();
    // 1-second local UI ticker to display remaining seconds from server's persistent escalationDeadline
    const timer = setInterval(() => setNowTick(Date.now()), 1000);
    const poll =
      !isRealtimeSocketEnabled() &&
      setInterval(() => {
        if (document.visibilityState === 'visible') loadData();
      }, 3000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') loadData();
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      clearInterval(timer);
      if (poll) clearInterval(poll);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pointerdown', requestOnFirstTap, true);
    };
  }, []);

  useEffect(() => {
    if (!user?.restaurantId) return;
    const socket = getSocket(getAuthToken());
    const join = () =>
      socket.emit('join:staff', {
        restaurantId: user.restaurantId,
        role: 'waiter',
        userId: user._id,
      });
    join();
    socket.on('connect', join);

    const onRequestNew = (payload) => {
      if (isDuplicateSocketEvent(payload?.eventId)) return;
      if (payload?.request) {
        seenRequestIdsRef.current.add(String(payload.request._id));
        setRequests((prev) => {
          if (prev.some((r) => r._id === payload.request._id)) return prev;
          return [payload.request, ...prev];
        });
      }
      fireWaiterAlert({
        title: payload.title || `Table ${payload.tableNumber} Request`,
        message: payload.message || 'Accept within 60 seconds before escalation.',
        variant: 'urgent',
        tag: payload?.request?._id ? `req-${payload.request._id}` : undefined,
        request: payload?.request || null,
        switchToRequests: true,
      });
    };

    const onRequestUpdate = (payload) => {
      if (!payload?.request) return;
      seenRequestIdsRef.current.add(String(payload.request._id));
      setRequests((prev) => {
        const exists = prev.some((r) => r._id === payload.request._id);
        return exists
          ? prev.map((r) => (r._id === payload.request._id ? payload.request : r))
          : [payload.request, ...prev];
      });
      setLiveCallAlert((cur) =>
        cur && String(cur._id) === String(payload.request._id) && !['pending', 'escalated'].includes(payload.request.status)
          ? null
          : cur
      );
    };

    const onOrderReady = (payload) => {
      if (isDuplicateSocketEvent(payload?.eventId)) return;
      if (payload?.order) {
        if (payload.order.status === 'ready' && !payload.order.deliveryAcceptedById) {
          seenReadyOrderIdsRef.current.add(String(payload.order._id));
        }
        setActiveOrders((prev) => {
          const exists = prev.some((o) => o._id === payload.order._id);
          return exists
            ? prev.map((o) => (o._id === payload.order._id ? payload.order : o))
            : [payload.order, ...prev];
        });
      }
      if (payload?.order?.status === 'ready' && !payload?.order?.deliveryAcceptedById) {
        fireWaiterAlert({
          title: `Food Ready • Table ${payload.tableNumber}`,
          message: payload.message || 'Pick up from kitchen pass.',
          variant: 'order',
          tag: payload?.order?._id ? `ord-${payload.order._id}` : undefined,
        });
      }
    };

    const onOrderDeliveryAccepted = (payload) => {
      if (payload?.order?._id) {
        setActiveOrders((prev) =>
          prev.map((o) => (String(o._id) === String(payload.order._id) ? payload.order : o))
        );
      }
      if (payload?.acceptedById && user?._id && String(payload.acceptedById) !== String(user._id)) {
        addToast({
          title: `Order ${payload.order?.orderNumber || ''} Claimed`,
          message: `${payload.acceptedByName || 'Another waiter'} accepted delivery for Table ${payload.tableNumber}.`,
          type: 'info',
        });
      }
    };

    const onAttendanceOtpSent = (payload) => {
      if (payload?.waiterId && user?._id && String(payload.waiterId) !== String(user._id)) return;
      if (payload?.attendance) {
        setAttendance(payload.attendance);
      } else if (payload?.otpCode) {
        setAttendance((prev) => ({
          ...(prev || {}),
          status: 'sent',
          isMarked: false,
          otpCode: String(payload.otpCode),
        }));
      }
      const code = String(payload?.otpCode || payload?.attendance?.otpCode || '');
      if (code && lastAnnouncedAttOtpRef.current !== code) {
        lastAnnouncedAttOtpRef.current = code;
        playNotificationChime('default');
        triggerMobileVibration([180, 80, 180]);
        addToast({
          title: 'Attendance OTP Received!',
          message: `Reception sent your 4-digit OTP (${code}). Enter it to mark attendance for 6 hours.`,
          type: 'success',
        });
      }
    };

    const syncUpdatedTable = (updatedTbl) => {
      if (!updatedTbl?._id) return;
      const tid = String(updatedTbl._id);
      setAllTables((prev) => prev.map((t) => (String(t._id) === tid ? { ...t, ...updatedTbl } : t)));
    };

    const onTableUpdated = (payload) => {
      if (payload?.table) syncUpdatedTable(payload.table);
    };

    const applyTableResetOnWaiter = (payload) => {
      const targetTableId = String(payload?.table?._id || payload?.tableId || '');
      if (payload?.table) syncUpdatedTable(payload.table);
      if (targetTableId) {
        setActiveOrders((prev) => prev.filter((o) => String(o.tableId) !== targetTableId));
        setRequests((prev) =>
          prev.map((r) =>
            String(r.tableId) === targetTableId &&
            ['pending', 'escalated', 'accepted', 'in_progress'].includes(r.status)
              ? { ...r, status: 'completed' }
              : r
          )
        );
        setLiveCallAlert((cur) =>
          cur && String(cur.tableId) === targetTableId ? null : cur
        );
      }
    };

    const onTableReset = (payload) => {
      applyTableResetOnWaiter(payload);
    };

    const onPaymentSuccess = (payload) => {
      if (payload?.tableReset) {
        applyTableResetOnWaiter(payload);
      }
    };

    const onTpinRequested = (payload) => {
      if (isDuplicateSocketEvent(payload?.eventId)) return;
      if (payload?.table) syncUpdatedTable(payload.table);
      setNotifTick((t) => t + 1);
      playNotificationChime('default');
      addToast({
        title: `Table ${payload?.tableNumber} TPIN Requested`,
        message: `Generated TPIN ${payload?.tpinCode}. Tap Send TPIN to forward it to Table ${payload?.tableNumber}.`,
        type: 'warning',
        duration: 8000,
      });
    };

    const onTpinSent = (payload) => {
      if (payload?.table) syncUpdatedTable(payload.table);
    };

    socket.on('request:new', onRequestNew);
    socket.on('request:assigned', onRequestNew);
    socket.on('request:updated', onRequestUpdate);
    socket.on('request:escalated', onRequestUpdate);
    socket.on('order:ready', onOrderReady);
    socket.on('order:new', onOrderReady);
    socket.on('order:status', onOrderReady);
    socket.on('order:delivery-accepted', onOrderDeliveryAccepted);
    socket.on('attendance:otp-sent', onAttendanceOtpSent);
    socket.on('table:updated', onTableUpdated);
    socket.on('table:reset', onTableReset);
    socket.on('payment:success', onPaymentSuccess);
    socket.on('tpin:requested', onTpinRequested);
    socket.on('tpin:sent', onTpinSent);

    return () => {
      socket.off('connect', join);
      socket.off('request:new', onRequestNew);
      socket.off('request:assigned', onRequestNew);
      socket.off('request:updated', onRequestUpdate);
      socket.off('request:escalated', onRequestUpdate);
      socket.off('order:ready', onOrderReady);
      socket.off('order:new', onOrderReady);
      socket.off('order:status', onOrderReady);
      socket.off('order:delivery-accepted', onOrderDeliveryAccepted);
      socket.off('attendance:otp-sent', onAttendanceOtpSent);
      socket.off('table:updated', onTableUpdated);
      socket.off('table:reset', onTableReset);
      socket.off('payment:success', onPaymentSuccess);
      socket.off('tpin:requested', onTpinRequested);
      socket.off('tpin:sent', onTpinSent);
    };
  }, [user?.restaurantId, user?._id]);

  // Poll attendance status every 2.5s while waiter is awaiting OTP from Reception (ensures Vercel serverless sync)
  const isAttendanceValidNow = Boolean(
    attendance?.isMarked &&
      attendance?.expiresAt &&
      new Date(attendance.expiresAt).getTime() > nowTick
  );
  const needsAttendanceOtp =
    user?.role === 'waiter' && attendanceSynced && attendance && !isAttendanceValidNow;

  useEffect(() => {
    if (!needsAttendanceOtp) return;
    const pollAtt = setInterval(async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const { data } = await api.get('/service-requests/waiter/attendance');
        if (data?.attendance) {
          setAttendance(data.attendance);
          const code = data.attendance.otpCode;
          if (
            data.attendance.status === 'sent' &&
            code &&
            lastAnnouncedAttOtpRef.current !== code
          ) {
            lastAnnouncedAttOtpRef.current = code;
            playNotificationChime('default');
            triggerMobileVibration([180, 80, 180]);
            addToast({
              title: 'Attendance OTP Received!',
              message: `Reception sent OTP ${code}. Enter it to mark your 6-hour attendance.`,
              type: 'success',
            });
          }
        }
      } catch {
        // silent background check
      }
    }, 2500);
    return () => clearInterval(pollAtt);
  }, [needsAttendanceOtp]);

  const handleOtpDigitChange = (index, rawValue) => {
    const clean = rawValue.replace(/\D/g, '');
    if (!clean) {
      setOtpDigits((prev) => {
        const next = [...prev];
        next[index] = '';
        return next;
      });
      return;
    }
    if (clean.length > 1) {
      const chars = clean.slice(0, 4).split('');
      setOtpDigits((prev) => {
        const next = [...prev];
        for (let i = 0; i < 4; i++) {
          if (chars[i]) next[i] = chars[i];
        }
        return next;
      });
      otpInputRefs.current[Math.min(3, chars.length - 1)]?.focus();
      return;
    }
    setOtpDigits((prev) => {
      const next = [...prev];
      next[index] = clean;
      return next;
    });
    if (index < 3) otpInputRefs.current[index + 1]?.focus();
  };

  const handleOtpKeyDown = (index, e) => {
    if (e.key === 'Backspace' && !otpDigits[index] && index > 0) {
      otpInputRefs.current[index - 1]?.focus();
    }
  };

  const handleVerifyAttendanceOtp = async (e) => {
    if (e?.preventDefault) e.preventDefault();
    const code = otpDigits.join('').trim();
    if (code.length !== 4) {
      playNotificationChime('default');
      setOtpShakeKey((k) => k + 1);
      setOtpErrorPopup({
        open: true,
        title: 'Incomplete Attendance OTP',
        message: 'Please enter all 4 digits of the Attendance OTP sent by Reception.',
      });
      return;
    }

    try {
      setVerifyingOtp(true);
      const { data } = await api.post('/service-requests/waiter/attendance/verify', {
        otpCode: code,
      });
      setOtpDigits(['', '', '', '']);
      lastAnnouncedAttOtpRef.current = '';
      setAttendanceSuccessBanner(true);
      playNotificationChime('order');
      triggerMobileVibration([140, 60, 220]);
      setTimeout(() => {
        setAttendance(data.attendance);
        setAttendanceSynced(true);
        setAttendanceSuccessBanner(false);
        refreshSession?.();
        addToast({
          title: 'Attendance Marked for 6 Hours!',
          message: `Valid until ${new Date(data.expiresAt).toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
          })}.`,
          type: 'success',
        });
      }, 1300);
    } catch (err) {
      playNotificationChime('default');
      setOtpShakeKey((k) => k + 1);
      setOtpErrorPopup({
        open: true,
        title:
          err.response?.data?.code === 'ATTENDANCE_OTP_NOT_SENT'
            ? 'Waiting for Reception'
            : 'Wrong Attendance OTP!',
        message:
          err.response?.data?.message ||
          'The 4-digit Attendance OTP you entered does not match the code sent by Reception.',
      });
    } finally {
      setVerifyingOtp(false);
    }
  };

  const formatRemainingAttendance = () => {
    if (!attendance?.expiresAt) return '';
    const diff = new Date(attendance.expiresAt).getTime() - nowTick;
    if (diff <= 0) return 'Expired';
    const h = Math.floor(diff / 3600000);
    const m = Math.floor((diff % 3600000) / 60000);
    return `${h}h ${m}m left`;
  };

  const acceptRequest = async (requestId) => {
    try {
      const { data } = await api.post(`/service-requests/${requestId}/accept`);
      setRequests((prev) => prev.map((r) => (r._id === requestId ? data.request : r)));
      setLiveCallAlert((cur) => (cur && String(cur._id) === String(requestId) ? null : cur));
      addToast({ title: 'Request accepted!', type: 'success' });
    } catch (err) {
      if (err.response?.status === 409) {
        setLiveCallAlert((cur) => (cur && String(cur._id) === String(requestId) ? null : cur));
        loadData();
      }
      addToast({ title: 'Could not accept', message: err.response?.data?.message, type: 'error' });
    }
  };

  const updateReqStatus = async (requestId, status) => {
    try {
      const { data } = await api.patch(`/service-requests/${requestId}/status`, { status });
      setRequests((prev) => prev.map((r) => (r._id === requestId ? data.request : r)));
      addToast({ title: `Request marked ${status.replace('_', ' ')}`, type: 'success' });
    } catch (err) {
      addToast({ title: 'Update failed', message: err.response?.data?.message, type: 'error' });
    }
  };

  const acceptOrderForDelivery = async (orderId) => {
    try {
      setAcceptingOrderId(orderId);
      const { data } = await api.post(`/orders/${orderId}/accept-delivery`);
      setActiveOrders((prev) => prev.map((o) => (o._id === orderId ? data.order : o)));
      addToast({
        title: `Accepted Order ${data.order.orderNumber}!`,
        message: `Deliver it to Table ${data.order.tableNumber} and tap Delivered.`,
        type: 'success',
      });
    } catch (err) {
      if (err.response?.status === 409) {
        loadData();
      }
      addToast({
        title: 'Already Claimed',
        message: err.response?.data?.message || 'Another waiter accepted this order first.',
        type: 'warning',
      });
    } finally {
      setAcceptingOrderId(null);
    }
  };

  const markOrderServed = async (orderId) => {
    try {
      setServingOrderId(orderId);
      const { data } = await api.patch(`/orders/${orderId}/status`, { status: 'served' });
      setActiveOrders((prev) => prev.map((o) => (o._id === orderId ? data.order : o)));
      addToast({
        title: `Order ${data.order.orderNumber} Delivered!`,
        message: `Table ${data.order.tableNumber} & KDS updated to Delivered.`,
        type: 'success',
      });
    } catch (err) {
      addToast({ title: 'Failed', message: err.response?.data?.message, type: 'error' });
    } finally {
      setServingOrderId(null);
    }
  };

  const handleCollectBill = async (requestId) => {
    try {
      setCollectingBillReqId(requestId);
      const { data } = await api.post(`/service-requests/${requestId}/collect-bill`, {});
      if (data?.request) {
        setRequests((prev) => prev.map((r) => (r._id === requestId ? data.request : r)));
      }
      setLiveCallAlert((cur) => (cur && String(cur._id) === String(requestId) ? null : cur));
      if (data?.table?._id) {
        setAllTables((prev) =>
          prev.map((t) => (String(t._id) === String(data.table._id) ? { ...t, ...data.table } : t))
        );
      }
      const targetTableId = data?.table?._id || data?.request?.tableId;
      if (targetTableId) {
        setActiveOrders((prev) => prev.filter((o) => String(o.tableId) !== String(targetTableId)));
      }
      addToast({
        title: `Bill Collected • Table ${data.request?.tableNumber || ''}`,
        message: `Settled ${formatINR(
          data.settledBillSummary?.grandTotalINR || 0
        )}. Customer received thank you popup & downloadable bill.`,
        type: 'success',
      });
    } catch (err) {
      if (err.response?.status === 409) {
        loadData();
      }
      addToast({
        title: 'Could not mark bill collected',
        message: err.response?.data?.message || 'Try again.',
        type: 'error',
      });
    } finally {
      setCollectingBillReqId(null);
    }
  };

  const toggleAvailability = async () => {
    try {
      const { data } = await api.patch('/service-requests/waiter/availability', {
        isAvailable: !isAvailable,
      });
      setIsAvailable(data.user.isAvailable);
      addToast({
        title: data.user.isAvailable ? 'You are now On Duty' : 'Marked as Busy / Break',
        type: 'info',
      });
    } catch {
      // ignore
    }
  };

  const handleSendTableTpin = async (tableId, regenerate = false) => {
    try {
      setSendingTpinTableId(tableId);
      const { data } = await api.post(`/service-requests/tables/${tableId}/tpin/send`, {
        regenerate,
      });
      if (data?.table) {
        const tid = String(tableId);
        setAllTables((prev) => prev.map((t) => (String(t._id) === tid ? { ...t, ...data.table } : t)));
      }
      addToast({
        title: `TPIN ${data.tpinCode} Sent to Table ${data.table?.tableNumber}!`,
        message: 'Customer can now enter this TPIN to confirm their order.',
        type: 'success',
      });
    } catch (err) {
      addToast({
        title: 'Could not send TPIN',
        message: err.response?.data?.message || 'Try again.',
        type: 'error',
      });
    } finally {
      setSendingTpinTableId(null);
    }
  };

  const tpinTables = allTables;
  const pendingTpinTables = tpinTables.filter((t) => t.tpinStatus === 'requested' && t.tpinCode);

  const pendingOrActiveRequests = requests.filter((r) =>
    ['pending', 'escalated', 'accepted', 'in_progress'].includes(r.status)
  );
  const unacceptedCallsCount = requests.filter((r) =>
    ['pending', 'escalated'].includes(r.status)
  ).length;
  const readyOrders = activeOrders.filter((o) => o.status === 'ready');
  const unclaimedReadyOrders = readyOrders.filter((o) => !o.deliveryAcceptedById);
  const myAcceptedReadyOrders = readyOrders.filter(
    (o) => o.deliveryAcceptedById && String(o.deliveryAcceptedById) === String(user?._id)
  );
  const otherClaimedReadyOrders = readyOrders.filter(
    (o) => o.deliveryAcceptedById && String(o.deliveryAcceptedById) !== String(user?._id)
  );
  const actionableReadyOrders = [...unclaimedReadyOrders, ...myAcceptedReadyOrders];
  const deliveredOrders = activeOrders.filter(
    (o) => o.status === 'served' || o.status === 'completed'
  );
  const needsWaiterAcceptanceCount = unacceptedCallsCount + unclaimedReadyOrders.length;

  // Continuously loop beep alarm & phone vibration until every pending call / ready pickup is accepted
  useEffect(() => {
    if (needsWaiterAcceptanceCount === 0) {
      stopContinuousAlarm();
      return;
    }

    startContinuousAlarm();
    return () => stopContinuousAlarm();
  }, [needsWaiterAcceptanceCount]);

  const waiterNavItems = [
    { id: 'requests', label: 'Incoming Requests', icon: FiBell, badge: pendingOrActiveRequests.length },
    { id: 'tpin', label: 'Table TPIN Codes', icon: FiKey, badge: pendingTpinTables.length },
    { id: 'ready', label: 'Ready for Delivery', icon: FiTruck, badge: actionableReadyOrders.length },
  ];

  const showSection = (sec) => activeSection === sec;

  return (
    <DashboardLayout
      title="Waiter Service Console"
      subtitle="60-second SLA table requests & live kitchen pickup alerts"
      navItems={waiterNavItems}
      activeTab={activeSection}
      onTabChange={setActiveSection}
      notificationTrigger={notifTick}
    >
      {/* Live Customer Order TPIN Requests Strip */}
      <AnimatePresence>
        {pendingTpinTables.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: -12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            className="mb-5 bg-[#722f37] text-[#e8dcc6] rounded-2xl p-4 sm:p-5 shadow-wine border border-[#D5A64A]/60 space-y-3"
          >
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[#D5A64A] text-[#35251E] flex items-center justify-center shrink-0 animate-pulse">
                <FiKey className="w-4 h-4" />
              </div>
              <div>
                <h2 className="font-serif text-base sm:text-lg font-bold text-[#FFF4DF]">
                  Customer Order TPIN Requests ({pendingTpinTables.length})
                </h2>
                <p className="text-[11px] text-[#e8dcc6]/85">
                  Send the generated 4-digit TPIN directly to the customer table to authorize ordering.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {pendingTpinTables.map((t) => (
                <motion.div
                  key={t._id}
                  layout
                  initial={{ scale: 0.96, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  className="rounded-xl bg-[#fbf8f2] text-[#35251E] p-3.5 flex items-center justify-between gap-3 border border-[#D5A64A]"
                >
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[#722f37]">
                      Table {t.tableNumber} • {t.floorZone}
                    </span>
                    <div className="flex items-center gap-1 mt-1">
                      {String(t.tpinCode)
                        .split('')
                        .map((digit, idx) => (
                          <span
                            key={idx}
                            className="w-7 h-8 rounded-lg bg-[#722f37] text-[#FFF4DF] font-mono font-bold text-base flex items-center justify-center shadow-sm"
                          >
                            {digit}
                          </span>
                        ))}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={sendingTpinTableId === t._id}
                    onClick={() => handleSendTableTpin(t._id, false)}
                    className="px-3 py-2.5 rounded-xl bg-[#D5A64A] hover:bg-[#c59638] text-[#35251E] text-xs font-bold inline-flex items-center gap-1.5 shadow-sm transition shrink-0 disabled:opacity-60"
                  >
                    <FiSend className="w-3.5 h-3.5" />
                    <span>{sendingTpinTableId === t._id ? 'Sending...' : 'Send TPIN'}</span>
                  </button>
                </motion.div>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Prominent Incoming Customer Call Alert Popup */}
      <AnimatePresence>
        {liveCallAlert && (
          <motion.div
            initial={{ opacity: 0, y: -14, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -14, scale: 0.97 }}
            className="mb-5 p-4 rounded-2xl bg-gradient-to-r from-[#722f37] to-[#592128] text-[#FFFDF8] border-2 border-[#D5A64A] shadow-wine flex flex-wrap items-center justify-between gap-3"
          >
            <div className="flex items-center gap-3 min-w-0">
              <motion.div
                animate={{ rotate: [0, -14, 14, -10, 10, 0], scale: [1, 1.1, 1] }}
                transition={{ duration: 1.1, repeat: Infinity }}
                className="w-11 h-11 rounded-xl bg-[#D5A64A] text-[#35251E] flex items-center justify-center shrink-0"
              >
                <FiBell className="w-5 h-5" />
              </motion.div>
              <div className="min-w-0">
                <p className="text-[10px] uppercase tracking-[0.18em] text-[#D5A64A] font-bold">
                  Incoming Table Call • Table {liveCallAlert.tableNumber}
                </p>
                <p className="font-serif text-base sm:text-lg font-bold capitalize truncate">
                  {liveCallAlert.type} Request — {liveCallAlert.details || 'Guest needs assistance'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {liveCallAlert.type === 'bill' ? (
                <>
                  {['pending', 'escalated'].includes(liveCallAlert.status) && (
                    <button
                      type="button"
                      onClick={() => acceptRequest(liveCallAlert._id)}
                      className="px-3.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-[#FFFDF8] text-xs font-bold inline-flex items-center gap-1.5"
                    >
                      <FiCheck className="w-4 h-4" /> Accept
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={collectingBillReqId === liveCallAlert._id}
                    onClick={() => handleCollectBill(liveCallAlert._id)}
                    className="px-4 py-2 rounded-xl bg-[#D5A64A] hover:bg-[#c5963a] text-[#35251E] text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-60"
                  >
                    <FiCheckCircle className="w-4 h-4" />
                    {collectingBillReqId === liveCallAlert._id ? 'Settling...' : 'Bill Collected'}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => acceptRequest(liveCallAlert._id)}
                  className="px-4 py-2 rounded-xl bg-[#D5A64A] hover:bg-[#c5963a] text-[#35251E] text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <FiCheck className="w-4 h-4" /> Accept Call
                </button>
              )}
              <button
                type="button"
                onClick={() => setLiveCallAlert(null)}
                className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-[#e8dcc6]"
                aria-label="Dismiss alert banner"
              >
                <FiX className="w-4 h-4" />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Prominent Ready Order Pickup Banner(s) when Kitchen marks food Ready */}
      <AnimatePresence>
        {actionableReadyOrders.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="mb-5 space-y-2.5"
          >
            {actionableReadyOrders.map((ord) => {
              const isAcceptedByMe =
                ord.deliveryAcceptedById && String(ord.deliveryAcceptedById) === String(user?._id);
              return (
                <div
                  key={ord._id}
                  className={`p-4 rounded-2xl text-white border-2 border-[#D5A64A] shadow-md flex flex-wrap items-center justify-between gap-3 ${
                    isAcceptedByMe ? 'bg-emerald-700' : 'bg-[#722f37]'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-10 h-10 rounded-xl bg-[#D5A64A] text-[#35251E] flex items-center justify-center shrink-0 ${
                        isAcceptedByMe ? '' : 'animate-bounce'
                      }`}
                    >
                      <FiTruck className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-[10px] uppercase tracking-[0.18em] text-[#FFF4DF] font-bold">
                        {isAcceptedByMe
                          ? `Accepted by You • Deliver to Table ${ord.tableNumber}`
                          : `Kitchen Ready (First Accept, First Serve) • Table ${ord.tableNumber}`}
                      </p>
                      <p className="font-serif text-base font-bold truncate">
                        Order {ord.orderNumber} ({ord.items?.map((i) => `${i.quantity}× ${i.name}`).join(', ')})
                      </p>
                    </div>
                  </div>
                  {isAcceptedByMe ? (
                    <button
                      type="button"
                      disabled={servingOrderId === ord._id}
                      onClick={() => markOrderServed(ord._id)}
                      className="px-4 py-2.5 rounded-xl bg-[#FFF4DF] hover:bg-white text-[#35251E] text-xs font-bold inline-flex items-center gap-1.5 shrink-0 disabled:opacity-60"
                    >
                      <FiCheckCircle className="w-4 h-4 text-emerald-700" />
                      {servingOrderId === ord._id ? 'Updating...' : 'Delivered'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={acceptingOrderId === ord._id}
                      onClick={() => acceptOrderForDelivery(ord._id)}
                      className="px-4 py-2.5 rounded-xl bg-[#D5A64A] hover:bg-[#c5963a] text-[#35251E] text-xs font-bold inline-flex items-center gap-1.5 shrink-0 disabled:opacity-60"
                    >
                      <FiCheck className="w-4 h-4" />
                      {acceptingOrderId === ord._id ? 'Accepting...' : 'Accept Order'}
                    </button>
                  )}
                </div>
              );
            })}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Top Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <div className="flex items-center gap-3 flex-wrap">
          <button
            onClick={toggleAvailability}
            className={`px-4 py-2 rounded-xl text-xs font-semibold border transition flex items-center gap-2 ${
              isAvailable
                ? 'bg-emerald-100 border-emerald-400 text-emerald-900'
                : 'bg-amber-100 border-amber-400 text-amber-900'
            }`}
          >
            <span
              className={`w-2.5 h-2.5 rounded-full ${
                isAvailable ? 'bg-emerald-600' : 'bg-amber-600'
              }`}
            />
            {isAvailable ? 'Status: Available on Floor' : 'Status: Busy / Break'}
          </button>
          <span className="px-3 py-1.5 rounded-xl bg-[#e8dcc6]/70 border border-[#b7a89a]/50 text-xs font-semibold text-[#722f37]">
            All Floor Tables • First Accept, First Serve
          </span>
          {user?.role === 'waiter' && isAttendanceValidNow && (
            <span className="px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-800 text-xs font-semibold inline-flex items-center gap-1.5">
              <FiShield className="w-3.5 h-3.5 text-emerald-600" />
              Present • {formatRemainingAttendance()}
            </span>
          )}
        </div>

        <button
          onClick={loadData}
          className="px-3.5 py-2 rounded-xl bg-[#fbf8f2] border border-[#b7a89a]/60 text-xs font-semibold text-[#722f37] inline-flex items-center gap-1.5"
        >
          <FiRefreshCw className="w-3.5 h-3.5" /> Refresh
        </button>
      </div>

      {loading ? (
        <DashboardSkeleton />
      ) : (
        <div className={`grid grid-cols-1 ${activeSection === 'all' ? 'lg:grid-cols-3' : ''} gap-6`}>
          {/* Left 2 Columns: Live Service Requests */}
          {showSection('requests') && (
          <div className={`${activeSection === 'all' ? 'lg:col-span-2' : ''} space-y-4`}>
            <div className="flex items-center justify-between">
              <h2 className="font-serif text-xl font-bold text-[#722f37] flex items-center gap-2">
                <FiBell className="w-5 h-5" />
                Incoming Service Requests ({pendingOrActiveRequests.length})
              </h2>
            </div>

            {pendingOrActiveRequests.length === 0 ? (
              <div className="bg-[#fbf8f2] border border-[#b7a89a]/50 rounded-2xl p-8 text-center text-sm text-[#5c4b43]">
                All table requests are cleared! New requests will chime immediately.
              </div>
            ) : (
              <div className="space-y-3">
                <AnimatePresence>
                  {pendingOrActiveRequests.map((reqItem) => {
                    const secLeft =
                      reqItem.status === 'pending'
                        ? getSecondsRemaining(reqItem.escalationDeadline)
                        : 0;
                    const progressPct = Math.min(100, Math.round((secLeft / 60) * 100));

                    return (
                      <motion.div
                        key={reqItem._id}
                        layout
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -10 }}
                        className={`bg-white rounded-2xl p-4 border shadow-sm ${
                          reqItem.status === 'escalated'
                            ? 'border-red-500 ring-2 ring-red-200'
                            : reqItem.status === 'pending'
                            ? 'border-[#D5A64A] ring-1 ring-[#D5A64A]/40'
                            : 'border-[#b7a89a]/50'
                        }`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="flex items-start gap-3">
                            <div className="w-12 h-12 rounded-2xl bg-[#722f37] text-[#e8dcc6] font-serif font-bold text-lg flex items-center justify-center shrink-0">
                              T{reqItem.tableNumber}
                            </div>
                            <div>
                              <div className="flex items-center gap-2 flex-wrap">
                                <h4 className="font-bold text-base text-[#35251E] capitalize">
                                  {reqItem.type} Request
                                </h4>
                                <StatusBadge status={reqItem.status} />
                              </div>
                              <p className="text-xs text-[#5c4b43] mt-0.5">
                                {reqItem.details || `Table ${reqItem.tableNumber} needs ${reqItem.type}`} •{' '}
                                {formatTimeAgo(reqItem.createdAt)}
                              </p>
                            </div>
                          </div>

                          {reqItem.status === 'pending' && (
                            <div className="text-right">
                              <span
                                className={`inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1 rounded-full ${
                                  secLeft <= 15
                                    ? 'bg-red-100 text-red-700'
                                    : 'bg-amber-100 text-amber-900'
                                }`}
                              >
                                <FiClock className="w-3.5 h-3.5" />
                                {secLeft}s to escalate
                              </span>
                            </div>
                          )}
                        </div>

                        {reqItem.status === 'pending' && (
                          <div className="w-full h-1.5 bg-[#e8dcc6] rounded-full overflow-hidden mt-3">
                            <div
                              className={`h-full transition-all duration-1000 ${
                                secLeft <= 15 ? 'bg-red-600' : 'bg-[#722f37]'
                              }`}
                              style={{ width: `${progressPct}%` }}
                            />
                          </div>
                        )}

                        {reqItem.status === 'escalated' && (
                          <div className="mt-3 p-2.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 flex items-center gap-2">
                            <FiAlertCircle className="w-4 h-4 shrink-0" />
                            Escalated to Receptionist after 60s SLA — you can still claim it now!
                          </div>
                        )}

                        {reqItem.type === 'bill' && reqItem.billDetails && (
                          <div className="mt-3 p-3 rounded-xl bg-[#FFF4DF]/65 border border-[#D5A64A]/70 space-y-1.5 text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-bold text-[#722f37] inline-flex items-center gap-1.5">
                                <FiCreditCard className="w-3.5 h-3.5" />
                                Bill Collection ({String(reqItem.billDetails.paymentMethod || 'cash').toUpperCase()})
                              </span>
                              <span className="font-serif font-extrabold text-sm text-[#722f37]">
                                {formatINR(reqItem.billDetails.totalAmountINR)}
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-[#5c4b43]">
                              <span>Subtotal: {formatINR(reqItem.billDetails.subtotalINR)}</span>
                              <span>Taxes & Service: {formatINR(reqItem.billDetails.taxesINR)}</span>
                              {Number(reqItem.billDetails.tipINR || 0) > 0 && (
                                <span className="font-bold text-emerald-800">
                                  Waiter Tip: + {formatINR(reqItem.billDetails.tipINR)}
                                </span>
                              )}
                            </div>
                          </div>
                        )}

                        <div className="flex flex-wrap gap-2 mt-4">
                          {['pending', 'escalated'].includes(reqItem.status) && (
                            <>
                              <button
                                onClick={() => acceptRequest(reqItem._id)}
                                className="px-4 py-2 rounded-xl bg-[#722f37] hover:bg-[#592128] text-[#e8dcc6] text-xs font-semibold inline-flex items-center gap-1.5"
                              >
                                <FiCheck className="w-3.5 h-3.5" /> Accept Request
                              </button>
                              {reqItem.type === 'bill' && (
                                <button
                                  type="button"
                                  disabled={collectingBillReqId === reqItem._id}
                                  onClick={() => handleCollectBill(reqItem._id)}
                                  className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-60"
                                >
                                  <FiCheckCircle className="w-3.5 h-3.5" />
                                  {collectingBillReqId === reqItem._id
                                    ? 'Settling Bill...'
                                    : `Bill Collected${
                                        reqItem.billDetails?.totalAmountINR
                                          ? ` • ${formatINR(reqItem.billDetails.totalAmountINR)}`
                                          : ''
                                      }`}
                                </button>
                              )}
                              <button
                                onClick={() => updateReqStatus(reqItem._id, 'rejected')}
                                className="px-4 py-2 rounded-xl bg-[#e8dcc6] text-[#35251E] text-xs font-semibold inline-flex items-center gap-1.5"
                              >
                                <FiX className="w-3.5 h-3.5" /> Reject
                              </button>
                            </>
                          )}
                          {reqItem.status === 'accepted' && reqItem.type !== 'bill' && (
                            <button
                              onClick={() => updateReqStatus(reqItem._id, 'in_progress')}
                              className="px-4 py-2 rounded-xl bg-sky-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                            >
                              <FiPlay className="w-3.5 h-3.5" /> Mark In Progress
                            </button>
                          )}
                          {['accepted', 'in_progress'].includes(reqItem.status) &&
                            (reqItem.type === 'bill' ? (
                              <button
                                type="button"
                                disabled={
                                  collectingBillReqId === reqItem._id ||
                                  (reqItem.assignedWaiterId &&
                                    String(
                                      reqItem.assignedWaiterId._id || reqItem.assignedWaiterId
                                    ) !== String(user?._id))
                                }
                                onClick={() => handleCollectBill(reqItem._id)}
                                className="px-4 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-55"
                              >
                                <FiCheckCircle className="w-4 h-4" />
                                {collectingBillReqId === reqItem._id
                                  ? 'Settling Bill...'
                                  : reqItem.assignedWaiterId &&
                                    String(
                                      reqItem.assignedWaiterId._id || reqItem.assignedWaiterId
                                    ) !== String(user?._id)
                                  ? `Accepted by ${reqItem.assignedWaiterId?.name || 'Waiter'}`
                                  : `Bill Collected • Settle ${formatINR(
                                      reqItem.billDetails?.totalAmountINR || 0
                                    )}`}
                              </button>
                            ) : (
                              <button
                                onClick={() => updateReqStatus(reqItem._id, 'completed')}
                                className="px-4 py-2 rounded-xl bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                              >
                                <FiCheckCircle className="w-3.5 h-3.5" /> Mark Completed
                              </button>
                            ))}
                        </div>
                      </motion.div>
                    );
                  })}
                </AnimatePresence>
              </div>
            )}
          </div>
          )}

          {/* Right Column: Kitchen Pickups (First Accept, First Serve) */}
          {showSection('ready') && (
          <div className="space-y-5">
            <div className="bg-[#fbf8f2] border border-[#b7a89a]/50 rounded-2xl p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <h3 className="font-serif text-lg font-bold text-[#722f37]">
                  Ready for Delivery ({actionableReadyOrders.length})
                </h3>
                <span className="text-[11px] font-semibold text-[#5c4b43]">
                  First waiter to accept delivers the order
                </span>
              </div>
              {actionableReadyOrders.length === 0 ? (
                <p className="text-xs text-[#5c4b43]">
                  No unclaimed dishes waiting at the kitchen pass right now.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {actionableReadyOrders.map((order) => {
                    const isAcceptedByMe =
                      order.deliveryAcceptedById &&
                      String(order.deliveryAcceptedById) === String(user?._id);
                    return (
                      <div
                        key={order._id}
                        className={`p-3.5 rounded-xl border space-y-2 ${
                          isAcceptedByMe
                            ? 'bg-emerald-50 border-emerald-300'
                            : 'bg-amber-50 border-[#D5A64A]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-sm text-[#35251E]">
                            Table {order.tableNumber} • {order.orderNumber}
                          </span>
                          <div className="flex items-center gap-2">
                            <span
                              className={`text-[10px] font-bold px-2 py-0.5 rounded-full uppercase ${
                                isAcceptedByMe
                                  ? 'bg-emerald-200 text-emerald-900'
                                  : 'bg-[#722f37] text-[#FFF4DF]'
                              }`}
                            >
                              {isAcceptedByMe ? 'Accepted by You' : 'Unclaimed'}
                            </span>
                            <span className="text-xs font-semibold text-[#5c4b43]">
                              {formatINR(order.totalAmountINR)}
                            </span>
                          </div>
                        </div>
                        <p className="text-xs text-[#5c4b43]">
                          {order.items.map((i) => `${i.quantity}× ${i.name}`).join(', ')}
                        </p>
                        {isAcceptedByMe ? (
                          <button
                            type="button"
                            disabled={servingOrderId === order._id}
                            onClick={() => markOrderServed(order._id)}
                            className="w-full py-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
                          >
                            <FiCheckCircle className="w-3.5 h-3.5" />
                            {servingOrderId === order._id
                              ? 'Updating Status...'
                              : `Delivered to Table ${order.tableNumber}`}
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={acceptingOrderId === order._id}
                            onClick={() => acceptOrderForDelivery(order._id)}
                            className="w-full py-2.5 rounded-lg bg-[#722f37] hover:bg-[#592128] text-[#FFF4DF] text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
                          >
                            <FiCheck className="w-3.5 h-3.5" />
                            {acceptingOrderId === order._id
                              ? 'Accepting Order...'
                              : `Accept Order for Table ${order.tableNumber}`}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {otherClaimedReadyOrders.length > 0 && (
                <div className="mt-5 pt-4 border-t border-[#b7a89a]/40">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-[#5c4b43] mb-2.5">
                    Picked Up by Teammates ({otherClaimedReadyOrders.length})
                  </h4>
                  <div className="space-y-2">
                    {otherClaimedReadyOrders.map((order) => (
                      <div
                        key={order._id}
                        className="p-2.5 rounded-xl bg-white border border-[#b7a89a]/40 flex items-center justify-between gap-2 text-xs"
                      >
                        <div>
                          <span className="font-bold text-[#35251E]">
                            Table {order.tableNumber} • {order.orderNumber}
                          </span>
                          <p className="text-[11px] text-[#5c4b43]">
                            {order.items.map((i) => `${i.quantity}× ${i.name}`).join(', ')}
                          </p>
                        </div>
                        <span className="px-2.5 py-1 rounded-full bg-amber-100 text-amber-900 font-semibold text-[10px] shrink-0">
                          Accepted by {order.deliveryAcceptedByName || 'Waiter'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {deliveredOrders.length > 0 && (
                <div className="mt-5 pt-4 border-t border-[#b7a89a]/40">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-[#5c4b43] mb-2.5">
                    Delivered Orders ({deliveredOrders.length})
                  </h4>
                  <div className="space-y-2">
                    {deliveredOrders.slice(0, 8).map((order) => (
                      <div
                        key={order._id}
                        className="p-2.5 rounded-xl bg-white border border-[#b7a89a]/40 flex items-center justify-between gap-2 text-xs"
                      >
                        <div>
                          <span className="font-bold text-[#35251E]">
                            Table {order.tableNumber} • {order.orderNumber}
                          </span>
                          <p className="text-[11px] text-[#5c4b43]">
                            {order.items.map((i) => `${i.quantity}× ${i.name}`).join(', ')}
                          </p>
                        </div>
                        <StatusBadge status={order.status} />
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
          )}

          {/* Table TPIN Codes Section */}
          {showSection('tpin') && (
            <div className="bg-[#fbf8f2] border border-[#b7a89a]/50 rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-serif text-xl font-bold text-[#722f37] flex items-center gap-2">
                    <FiKey className="w-5 h-5" />
                    Table TPIN Verification Codes
                  </h2>
                  <p className="text-xs text-[#5c4b43]">
                    Send the 4-digit table TPIN to customers so they can confirm food orders (same TPIN stays active until bill payment).
                  </p>
                </div>
                <span className="text-xs font-semibold px-3 py-1.5 rounded-xl bg-[#e8dcc6]/70 text-[#722f37]">
                  Pending Send: <strong>{pendingTpinTables.length}</strong>
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                {tpinTables.map((t) => {
                  const isRequested = t.tpinStatus === 'requested' && t.tpinCode;
                  const isSent = t.tpinStatus === 'sent' && t.tpinCode;
                  return (
                    <motion.div
                      key={t._id}
                      layout
                      className={`rounded-2xl p-4 border transition flex flex-col justify-between gap-3 ${
                        isRequested
                          ? 'bg-amber-50 border-2 border-[#D5A64A] shadow-md'
                          : isSent
                          ? 'bg-emerald-50/70 border-emerald-400'
                          : 'bg-white border-[#b7a89a]/50'
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between">
                          <span className="font-serif text-lg font-bold text-[#722f37]">
                            Table {t.tableNumber}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                              isRequested
                                ? 'bg-[#D5A64A] text-[#35251E] animate-pulse'
                                : isSent
                                ? 'bg-emerald-600 text-white'
                                : 'bg-[#e8dcc6] text-[#5c4b43]'
                            }`}
                          >
                            {isRequested ? 'Requested' : isSent ? 'Sent to Table' : 'Idle'}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#5c4b43] mt-0.5">{t.floorZone}</p>

                        {(isRequested || isSent) && t.tpinCode ? (
                          <div className="mt-3 p-2.5 rounded-xl bg-white border border-[#b7a89a]/40 text-center">
                            <p className="text-[10px] font-semibold uppercase tracking-wider text-[#8d7d6f]">
                              Table TPIN
                            </p>
                            <div className="flex items-center justify-center gap-1.5 mt-1.5">
                              {String(t.tpinCode)
                                .split('')
                                .map((digit, i) => (
                                  <span
                                    key={i}
                                    className="w-8 h-9 rounded-lg bg-[#722f37] text-[#FFF4DF] font-mono font-bold text-lg flex items-center justify-center shadow-sm"
                                  >
                                    {digit}
                                  </span>
                                ))}
                            </div>
                          </div>
                        ) : (
                          <p className="mt-3 text-[11px] text-[#8d7d6f] italic text-center py-2 bg-[#fbf8f2] rounded-xl border border-dashed border-[#b7a89a]/50">
                            No active TPIN
                          </p>
                        )}
                      </div>

                      <button
                        type="button"
                        disabled={sendingTpinTableId === t._id}
                        onClick={() => handleSendTableTpin(t._id, false)}
                        className="w-full py-2 px-3 rounded-xl bg-[#722f37] hover:bg-[#592128] text-[#e8dcc6] text-xs font-semibold inline-flex items-center justify-center gap-1.5 shadow-sm disabled:opacity-60 transition"
                      >
                        <FiSend className="w-3.5 h-3.5" />
                        <span>
                          {sendingTpinTableId === t._id
                            ? 'Sending...'
                            : isRequested
                            ? 'Send TPIN to Table'
                            : isSent
                            ? 'Resend Same TPIN'
                            : 'Generate & Send'}
                        </span>
                      </button>
                    </motion.div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Animated Waiter Attendance OTP Verification Overlay (Valid 6 Hours From Entry) */}
      <AnimatePresence>
        {(needsAttendanceOtp || attendanceSuccessBanner) && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-[#35251E]/65 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          >
            <motion.div
              initial={{ opacity: 0, y: 48, scale: 0.94 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 36, scale: 0.94 }}
              transition={{ type: 'spring', stiffness: 320, damping: 26 }}
              className="w-full sm:max-w-md bg-[#FFFDF8] rounded-t-3xl sm:rounded-3xl border border-[#b7a89a]/50 shadow-2xl overflow-hidden"
            >
              <div className="bg-gradient-to-r from-[#722f37] to-[#592128] px-5 py-4 text-[#e8dcc6] flex items-center gap-3">
                <motion.div
                  animate={
                    attendanceSuccessBanner
                      ? { scale: [1, 1.2, 1], rotate: [0, 8, -8, 0] }
                      : { scale: [1, 1.08, 1] }
                  }
                  transition={{ duration: 1.8, repeat: Infinity }}
                  className="w-11 h-11 rounded-xl bg-[#e8dcc6]/15 border border-[#e8dcc6]/30 flex items-center justify-center text-[#D5A64A]"
                >
                  <FiShield className="w-5 h-5" />
                </motion.div>
                <div>
                  <p className="text-[10px] uppercase tracking-[0.18em] text-[#e8dcc6]/80 font-semibold">
                    {user?.name} • 6-Hour Shift Check-In
                  </p>
                  <h3 className="font-display text-lg font-bold text-[#FFFDF8]">
                    Waiter Attendance OTP
                  </h3>
                </div>
              </div>

              {attendanceSuccessBanner ? (
                <motion.div
                  initial={{ opacity: 0, scale: 0.86 }}
                  animate={{ opacity: 1, scale: 1 }}
                  className="p-7 text-center space-y-3"
                >
                  <motion.div
                    initial={{ scale: 0 }}
                    animate={{ scale: 1 }}
                    transition={{ type: 'spring', stiffness: 380, damping: 18 }}
                    className="w-16 h-16 mx-auto rounded-2xl bg-emerald-100 border border-emerald-300 text-emerald-700 flex items-center justify-center"
                  >
                    <FiCheckCircle className="w-9 h-9" />
                  </motion.div>
                  <h4 className="font-display text-xl font-bold text-emerald-800">
                    Attendance Marked!
                  </h4>
                  <p className="text-xs text-[#5c4b43]">
                    Verified cleanly. Your shift attendance is valid for the next 6 hours.
                  </p>
                </motion.div>
              ) : (
                <form onSubmit={handleVerifyAttendanceOtp} className="p-5 space-y-4">
                  <AnimatePresence mode="wait">
                    {attendance?.status === 'sent' && attendance?.otpCode ? (
                      <motion.div
                        key="att-otp-received"
                        initial={{ opacity: 0, y: -10, scale: 0.94 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.95 }}
                        transition={{ type: 'spring', stiffness: 350, damping: 24 }}
                        className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-300 shadow-sm"
                      >
                        <div className="flex items-center justify-between gap-2 text-emerald-800">
                          <span className="text-xs font-bold inline-flex items-center gap-1.5">
                            <FiCheckCircle className="w-4 h-4 shrink-0" />
                            OTP Received from Reception!
                          </span>
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-600 text-white uppercase">
                            6h Valid
                          </span>
                        </div>
                        <p className="text-[11px] text-emerald-700 mt-1">
                          Enter this 4-digit OTP below to mark your attendance:
                        </p>
                        <div className="mt-2.5 flex items-center justify-center gap-2">
                          {String(attendance.otpCode)
                            .split('')
                            .map((d, i) => (
                              <motion.span
                                key={`${d}-${i}`}
                                initial={{ scale: 0.6, opacity: 0 }}
                                animate={{ scale: 1, opacity: 1 }}
                                transition={{ delay: i * 0.07, type: 'spring', stiffness: 350 }}
                                className="w-10 h-11 rounded-xl bg-white border border-emerald-300 text-emerald-900 font-mono text-xl font-extrabold flex items-center justify-center shadow-xs"
                              >
                                {d}
                              </motion.span>
                            ))}
                        </div>
                      </motion.div>
                    ) : (
                      <motion.div
                        key="att-otp-waiting"
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -8 }}
                        className="p-3.5 rounded-2xl bg-[#FFF4DF] border border-[#D5A64A]/60"
                      >
                        <div className="flex items-start gap-3">
                          <motion.div
                            animate={{ rotate: [0, 12, -12, 0] }}
                            transition={{ duration: 2.2, repeat: Infinity }}
                            className="w-8 h-8 rounded-lg bg-[#D5A64A]/20 text-[#8a6116] flex items-center justify-center shrink-0 mt-0.5"
                          >
                            <FiSend className="w-4 h-4" />
                          </motion.div>
                          <div className="flex-1">
                            <p className="text-xs font-bold text-[#35251E]">
                              Attendance OTP Generated at Reception
                            </p>
                            <p className="text-[11px] text-[#5c4b43] mt-0.5 leading-relaxed">
                              Your login generated a 4-digit OTP on the Receptionist Dashboard. Wait for Reception to click <strong>Send OTP</strong>, then enter it below.
                            </p>
                          </div>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  <div>
                    <label className="text-xs font-semibold text-[#5c4b43] inline-flex items-center gap-1.5 mb-2">
                      <FiLock className="w-3.5 h-3.5 text-[#722f37]" />
                      Enter 4-Digit Attendance OTP
                    </label>
                    <motion.div
                      key={otpShakeKey}
                      animate={
                        otpShakeKey > 0 ? { x: [0, -12, 12, -9, 9, -5, 5, 0] } : { x: 0 }
                      }
                      transition={{ duration: 0.42 }}
                      className="grid grid-cols-4 gap-3"
                    >
                      {otpDigits.map((digit, idx) => (
                        <motion.input
                          key={idx}
                          ref={(el) => {
                            otpInputRefs.current[idx] = el;
                          }}
                          type="tel"
                          inputMode="numeric"
                          maxLength={4}
                          value={digit}
                          animate={digit ? { scale: [1, 1.07, 1] } : { scale: 1 }}
                          transition={{ duration: 0.2 }}
                          onChange={(e) => handleOtpDigitChange(idx, e.target.value)}
                          onKeyDown={(e) => handleOtpKeyDown(idx, e)}
                          placeholder="•"
                          aria-label={`Attendance OTP digit ${idx + 1}`}
                          className={`h-14 rounded-2xl text-center font-mono text-2xl font-extrabold border-2 transition-colors focus:outline-none ${
                            digit
                              ? 'bg-white border-[#722f37] text-[#35251E] shadow-sm'
                              : 'bg-[#F8F1E7] border-[#b7a89a]/70 text-[#35251E] focus:border-[#722f37] focus:bg-white'
                          }`}
                        />
                      ))}
                    </motion.div>
                  </div>

                  <button
                    type="submit"
                    disabled={verifyingOtp}
                    className="w-full py-3.5 rounded-xl bg-[#722f37] hover:bg-[#592128] text-[#e8dcc6] font-semibold text-sm shadow-wine disabled:opacity-60 inline-flex items-center justify-center gap-2"
                  >
                    <FiCheckCircle className="w-4 h-4" />
                    {verifyingOtp ? 'Verifying OTP...' : 'Mark Attendance (Valid 6 Hours)'}
                  </button>
                </form>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Animated Wrong Attendance OTP Error Popup */}
      <AnimatePresence>
        {otpErrorPopup.open && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[70] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.78, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.85, y: 16 }}
              transition={{ type: 'spring', stiffness: 420, damping: 24 }}
              className="w-full max-w-sm bg-[#FFFDF8] rounded-3xl border-2 border-red-300 shadow-2xl p-6 text-center"
            >
              <motion.div
                animate={{ rotate: [0, -14, 14, -10, 10, -4, 4, 0], scale: [1, 1.1, 1] }}
                transition={{ duration: 0.6 }}
                className="w-16 h-16 mx-auto rounded-2xl bg-red-100 border border-red-200 text-red-600 flex items-center justify-center"
              >
                <FiAlertTriangle className="w-8 h-8" />
              </motion.div>
              <h3 className="font-display text-xl font-bold text-[#722f37] mt-4">
                {otpErrorPopup.title || 'Wrong Attendance OTP!'}
              </h3>
              <p className="text-xs sm:text-sm text-[#5c4b43] mt-2 leading-relaxed">
                {otpErrorPopup.message}
              </p>
              <button
                type="button"
                onClick={() => {
                  setOtpErrorPopup({ open: false, title: '', message: '' });
                  setOtpDigits(['', '', '', '']);
                  setTimeout(() => otpInputRefs.current[0]?.focus(), 80);
                }}
                className="mt-5 w-full py-3 rounded-xl bg-red-600 hover:bg-red-700 text-white font-semibold text-xs sm:text-sm shadow-sm"
              >
                Try Entering Again
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </DashboardLayout>
  );
}
