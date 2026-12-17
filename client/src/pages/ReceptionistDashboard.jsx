import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  FiAlertTriangle,
  FiBell,
  FiCheckCircle,
  FiClipboard,
  FiClock,
  FiCreditCard,
  FiGrid,
  FiKey,
  FiLock,
  FiRefreshCw,
  FiSend,
  FiShield,
  FiUserCheck,
  FiUsers,
} from 'react-icons/fi';
import DashboardLayout from '../layouts/DashboardLayout';
import api, { getAuthToken } from '../services/api';
import { getSocket, isDuplicateSocketEvent, isRealtimeSocketEnabled } from '../services/socket';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import StatusBadge from '../components/common/StatusBadge';
import { DashboardSkeleton } from '../components/common/Skeleton';
import WaiterAttendanceReport from '../components/common/WaiterAttendanceReport';
import { playNotificationChime } from '../utils/sound';
import { formatINR, formatTimeAgo } from '../utils/format';

export default function ReceptionistDashboard() {
  const { user, entitlements, subscription } = useAuth();
  const { addToast } = useToast();
  const deskLocked = user?.role !== 'super_admin' && entitlements && entitlements.receptionistDesk === false;

  const [loading, setLoading] = useState(true);
  const [tables, setTables] = useState([]);
  const [requests, setRequests] = useState([]);
  const [waiters, setWaiters] = useState([]);
  const [activeOrders, setActiveOrders] = useState([]);
  const [recentBills, setRecentBills] = useState([]);
  const [billFilter, setBillFilter] = useState('all'); // 'all' | 'pending' | 'paid'
  const [activeSection, setActiveSection] = useState('escalated');
  const [selectedWaiterByReq, setSelectedWaiterByReq] = useState({});
  const [sendingTpinTableId, setSendingTpinTableId] = useState(null);
  const [attendanceLogs, setAttendanceLogs] = useState([]);
  const [sendingOtpWaiterId, setSendingOtpWaiterId] = useState(null);
  const [nowTick, setNowTick] = useState(Date.now());
  const [notifTick, setNotifTick] = useState(0);

  const loadData = async () => {
    if (deskLocked) {
      setLoading(false);
      return;
    }
    try {
      const { data } = await api.get('/service-requests/receptionist');
      setTables(data.tables || []);
      setRequests(data.requests || []);
      setWaiters(data.waiters || []);
      setActiveOrders(data.activeOrders || []);
      setRecentBills(data.recentBills || []);
      setAttendanceLogs(data.attendanceLogs || []);
    } catch (err) {
      addToast({
        title: 'Failed to load receptionist console',
        message: err.response?.data?.message,
        type: 'error',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    const clock = setInterval(() => setNowTick(Date.now()), 30000);
    const poll =
      !isRealtimeSocketEnabled() &&
      !deskLocked &&
      setInterval(() => {
        if (document.visibilityState === 'visible') loadData();
      }, 4000);
    return () => {
      clearInterval(clock);
      if (poll) clearInterval(poll);
    };
  }, [deskLocked]);

  useEffect(() => {
    if (!user?.restaurantId) return;
    const socket = getSocket(getAuthToken());
    const join = () =>
      socket.emit('join:staff', {
        restaurantId: user.restaurantId,
        role: 'receptionist',
        userId: user._id,
      });
    join();
    socket.on('connect', join);

    const onEscalated = (payload) => {
      if (isDuplicateSocketEvent(payload?.eventId)) return;
      if (payload?.request) {
        setRequests((prev) => {
          const exists = prev.some((r) => r._id === payload.request._id);
          return exists
            ? prev.map((r) => (r._id === payload.request._id ? payload.request : r))
            : [payload.request, ...prev];
        });
      }
      setNotifTick((t) => t + 1);
      playNotificationChime('urgent');
      addToast({
        title: `ESCALATED: Table ${payload.tableNumber}`,
        message: payload.message || 'Assign another available waiter.',
        type: 'error',
        duration: 8000,
      });
    };

    const onReqUpdate = (payload) => {
      if (!payload?.request) return;
      setRequests((prev) => {
        const exists = prev.some((r) => r._id === payload.request._id);
        return exists
          ? prev.map((r) => (r._id === payload.request._id ? payload.request : r))
          : [payload.request, ...prev];
      });
    };

    const onTableUpdate = (payload) => {
      if (!payload?.table) return;
      setTables((prev) =>
        prev.map((t) => (t._id === payload.table._id ? { ...t, ...payload.table } : t))
      );
    };

    const onTpinRequested = (payload) => {
      if (isDuplicateSocketEvent(payload?.eventId)) return;
      if (payload?.table) {
        setTables((prev) =>
          prev.map((t) => (t._id === payload.table._id ? { ...t, ...payload.table } : t))
        );
      } else {
        loadData();
      }
      setNotifTick((t) => t + 1);
      playNotificationChime('urgent');
      addToast({
        title: `TPIN Requested • Table ${payload.tableNumber}`,
        message: `Generated TPIN ${payload.tpinCode}. Tap Send TPIN to forward it to Table ${payload.tableNumber}.`,
        type: 'warning',
        duration: 8000,
      });
    };

    const onTpinSent = (payload) => {
      if (payload?.table) {
        setTables((prev) =>
          prev.map((t) => (t._id === payload.table._id ? { ...t, ...payload.table } : t))
        );
      }
    };

    const onOrderUpdate = () => loadData();

    const applyTableResetState = (payload) => {
      if (!payload?.table) return;
      const targetTableId = String(payload.table._id || payload.tableId);
      setTables((prev) =>
        prev.map((t) => (String(t._id) === targetTableId ? { ...t, ...payload.table } : t))
      );
      setActiveOrders((prev) => prev.filter((o) => String(o.tableId) !== targetTableId));
      setRequests((prev) =>
        prev.map((r) =>
          String(r.tableId) === targetTableId &&
          ['pending', 'escalated', 'accepted', 'in_progress'].includes(r.status)
            ? { ...r, status: 'completed' }
            : r
        )
      );
    };

    const onTableReset = (payload) => {
      applyTableResetState(payload);
      addToast({
        title: `Table ${payload?.tableNumber || payload?.table?.tableNumber} Empty & Reset`,
        message: 'Overall bill settled. Table TPIN & active session cleared.',
        type: 'success',
      });
    };

    const onPaymentSuccess = (payload) => {
      if (payload?.order) {
        setRecentBills((prev) => {
          const exists = prev.some((b) => b._id === payload.order._id);
          return exists
            ? prev.map((b) => (b._id === payload.order._id ? payload.order : b))
            : [payload.order, ...prev];
        });
        setActiveOrders((prev) =>
          prev.map((o) => (o._id === payload.order._id ? payload.order : o))
        );
        if (payload?.tableReset && payload?.table) {
          applyTableResetState(payload);
        } else {
          setTables((prev) =>
            prev.map((t) =>
              t.activeOrderId && String(t.activeOrderId._id) === String(payload.order._id)
                ? {
                    ...t,
                    activeOrderId: {
                      ...t.activeOrderId,
                      paymentStatus: payload.order.paymentStatus,
                      paymentMethod: payload.order.paymentMethod,
                    },
                  }
                : t
            )
          );
        }
        setNotifTick((t) => t + 1);
        playNotificationChime('default');
        addToast({
          title: payload?.tableReset
            ? `Overall Bill Paid • Table ${payload.order.tableNumber} Reset`
            : `Bill Paid • Table ${payload.order.tableNumber}`,
          message: `${payload.order.orderNumber} (${formatINR(payload.order.totalAmountINR)}) via ${String(
            payload.order.paymentMethod || 'online'
          ).toUpperCase()}`,
          type: 'success',
        });
      } else {
        loadData();
      }
    };

    const upsertWaiterAttendance = (waiterObj, logObj) => {
      if (waiterObj?._id) {
        setWaiters((prev) => {
          const exists = prev.some((w) => String(w._id) === String(waiterObj._id));
          return exists
            ? prev.map((w) => (String(w._id) === String(waiterObj._id) ? { ...w, ...waiterObj } : w))
            : [...prev, waiterObj];
        });
      }
      if (logObj?._id) {
        setAttendanceLogs((prev) => {
          if (prev.some((l) => String(l._id) === String(logObj._id))) return prev;
          return [logObj, ...prev];
        });
      }
    };

    const onAttendanceOtpRequested = (payload) => {
      if (isDuplicateSocketEvent(payload?.eventId)) return;
      upsertWaiterAttendance(payload?.waiter, null);
      setNotifTick((t) => t + 1);
      playNotificationChime('default');
      addToast({
        title: `Waiter Login OTP • ${payload?.waiterName || 'Waiter'}`,
        message: `Generated 4-digit OTP ${payload?.otpCode}. Click Send OTP to mark 6h attendance.`,
        type: 'warning',
        duration: 8000,
      });
    };

    const onAttendanceMarked = (payload) => {
      upsertWaiterAttendance(payload?.waiter, payload?.attendanceLog);
      setNotifTick((t) => t + 1);
      playNotificationChime('default');
      addToast({
        title: `Attendance Marked • ${payload?.waiter?.name || 'Waiter'}`,
        message: '6-hour attendance session verified.',
        type: 'success',
      });
    };

    const onAttendanceUpdated = (payload) => {
      upsertWaiterAttendance(payload?.waiter, payload?.attendanceLog);
    };

    socket.on('request:escalated', onEscalated);
    socket.on('request:new', onReqUpdate);
    socket.on('request:updated', onReqUpdate);
    socket.on('table:updated', onTableUpdate);
    socket.on('table:reset', onTableReset);
    socket.on('tpin:requested', onTpinRequested);
    socket.on('tpin:sent', onTpinSent);
    socket.on('order:new', onOrderUpdate);
    socket.on('order:status', onOrderUpdate);
    socket.on('payment:success', onPaymentSuccess);
    socket.on('attendance:otp-requested', onAttendanceOtpRequested);
    socket.on('attendance:marked', onAttendanceMarked);
    socket.on('attendance:updated', onAttendanceUpdated);

    return () => {
      socket.off('connect', join);
      socket.off('request:escalated', onEscalated);
      socket.off('request:new', onReqUpdate);
      socket.off('request:updated', onReqUpdate);
      socket.off('table:updated', onTableUpdate);
      socket.off('table:reset', onTableReset);
      socket.off('tpin:requested', onTpinRequested);
      socket.off('tpin:sent', onTpinSent);
      socket.off('order:new', onOrderUpdate);
      socket.off('order:status', onOrderUpdate);
      socket.off('payment:success', onPaymentSuccess);
      socket.off('attendance:otp-requested', onAttendanceOtpRequested);
      socket.off('attendance:marked', onAttendanceMarked);
      socket.off('attendance:updated', onAttendanceUpdated);
    };
  }, [user?.restaurantId]);

  const handleAssignWaiter = async (requestId) => {
    const waiterId = selectedWaiterByReq[requestId] || waiters.find((w) => w.isAvailable)?._id;
    if (!waiterId) {
      addToast({ title: 'Select an available waiter first', type: 'warning' });
      return;
    }
    try {
      const { data } = await api.post(`/service-requests/${requestId}/assign`, { waiterId });
      setRequests((prev) => prev.map((r) => (r._id === requestId ? data.request : r)));
      addToast({
        title: `Assigned to ${data.request.assignedWaiterId?.name}`,
        message: `Table ${data.request.tableNumber} request dispatched.`,
        type: 'success',
      });
    } catch (err) {
      addToast({ title: 'Assignment failed', message: err.response?.data?.message, type: 'error' });
    }
  };

  const updateTableStatus = async (tableId, status) => {
    try {
      const { data } = await api.patch(`/restaurant/tables/${tableId}`, { status });
      setTables((prev) => prev.map((t) => (t._id === tableId ? { ...t, ...data.table } : t)));
      addToast({ title: `Table ${data.table.tableNumber} marked ${status}`, type: 'success' });
    } catch (err) {
      addToast({ title: 'Update failed', message: err.response?.data?.message, type: 'error' });
    }
  };

  const handleSendTableTpin = async (tableId, regenerate = false) => {
    try {
      setSendingTpinTableId(tableId);
      const { data } = await api.post(`/service-requests/tables/${tableId}/tpin/send`, {
        regenerate,
      });
      setTables((prev) =>
        prev.map((t) => (t._id === tableId ? { ...t, ...data.table } : t))
      );
      addToast({
        title: `TPIN ${data.tpinCode} Sent to Table ${data.table.tableNumber}!`,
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

  const handleSendWaiterAttendanceOtp = async (waiterId, regenerate = false) => {
    try {
      setSendingOtpWaiterId(waiterId);
      const { data } = await api.post(`/service-requests/waiters/${waiterId}/attendance/send`, {
        regenerate,
      });
      setWaiters((prev) =>
        prev.map((w) => (String(w._id) === String(waiterId) ? { ...w, ...data.waiter } : w))
      );
      addToast({
        title: data.alreadyVerified
          ? `${data.waiter.name} Already Present (6h Active)`
          : `Attendance OTP ${data.otpCode} Sent to ${data.waiter.name}!`,
        message: data.alreadyVerified
          ? 'No new OTP needed until their current 6-hour shift expires.'
          : 'Waiter can enter this OTP to verify their 6-hour attendance.',
        type: data.alreadyVerified ? 'info' : 'success',
      });
    } catch (err) {
      addToast({
        title: 'Could not send Attendance OTP',
        message: err.response?.data?.message || 'Try again.',
        type: 'error',
      });
    } finally {
      setSendingOtpWaiterId(null);
    }
  };

  const formatRemaining6h = (expiresAt) => {
    if (!expiresAt) return '';
    const diffMs = new Date(expiresAt).getTime() - nowTick;
    if (diffMs <= 0) return 'Expired';
    const hrs = Math.floor(diffMs / 3600000);
    const mins = Math.floor((diffMs % 3600000) / 60000);
    return `${hrs}h ${mins}m left`;
  };

  const escalatedRequests = requests.filter((r) => r.status === 'escalated');
  const pendingTpinTables = tables.filter((t) => t.tpinStatus === 'requested' && t.tpinCode);
  const pendingOtpWaiters = waiters.filter(
    (w) => w.attendanceOtpStatus === 'generated' && w.attendanceOtpCode
  );
  const pendingRequests = requests.filter((r) =>
    ['pending', 'accepted', 'in_progress'].includes(r.status)
  );
  const unpaidBillsCount = recentBills.filter((b) => b.paymentStatus !== 'paid').length;
  const occupiedTablesCount = tables.filter((t) => t.status === 'occupied').length;
  const availableWaitersCount = waiters.filter((w) => w.isAvailable).length;

  const receptionistNavItems = [
    { id: 'escalated', label: 'Escalated Requests', icon: FiAlertTriangle, badge: escalatedRequests.length },
    { id: 'tpin', label: 'Table TPIN Codes', icon: FiKey, badge: pendingTpinTables.length },
    { id: 'attendance', label: 'Waiter Attendance', icon: FiShield, badge: pendingOtpWaiters.length },
    { id: 'attendance-report', label: 'Attendance Report', icon: FiClock, badge: 0 },
    { id: 'tables', label: 'Live Floor Tables', icon: FiGrid, badge: occupiedTablesCount },
    { id: 'queue', label: 'Active Service Queue', icon: FiBell, badge: pendingRequests.length },
    { id: 'orders', label: 'Live Orders', icon: FiClipboard, badge: activeOrders.length },
    { id: 'bills', label: 'Live Bill & Payment Status', icon: FiCreditCard, badge: unpaidBillsCount },
    { id: 'waiters', label: 'Waiter Availability', icon: FiUsers, badge: availableWaitersCount },
  ];

  const showSection = (sec) => activeSection === sec;

  return (
    <DashboardLayout
      title="Receptionist Command Desk"
      subtitle="Table-number floor coordination, escalated request dispatch & live bill tracking"
      navItems={receptionistNavItems}
      activeTab={activeSection}
      onTabChange={setActiveSection}
      notificationTrigger={notifTick}
    >
      <div className="flex justify-end mb-4">
        <button
          onClick={loadData}
          className="px-3.5 py-2 rounded-xl bg-[#fbf8f2] border border-[#b7a89a]/60 text-xs font-semibold text-[#722f37] inline-flex items-center gap-1.5"
        >
          <FiRefreshCw className="w-3.5 h-3.5" /> Refresh Floor
        </button>
      </div>

      {loading ? (
        <DashboardSkeleton />
      ) : deskLocked ? (
        <div className="bg-[#fbf8f2] border-2 border-[#b7a89a] rounded-3xl p-8 max-w-2xl mx-auto text-center space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-[#722f37] text-[#e8dcc6] flex items-center justify-center mx-auto">
            <FiLock className="w-6 h-6" />
          </div>
          <h2 className="font-serif text-2xl font-bold text-[#722f37]">
            Receptionist Desk Locked on {subscription?.planName || 'Starter'} Plan
          </h2>
          <p className="text-sm text-[#5c4b43]">
            The Receptionist Command Desk, automatic 60-second escalation routing, and waiter dispatch require the{' '}
            <strong>Professional</strong> or <strong>Enterprise</strong> subscription plan.
          </p>
          <p className="text-xs text-[#8d7d6f]">
            Ask your Restaurant Owner to upgrade from the Owner Console → Upgrade / Renew Plan.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Live Customer Order TPIN Requests Strip (Always Visible on Top When Requested) */}
          <AnimatePresence>
            {pendingTpinTables.length > 0 && (
              <motion.div
                initial={{ opacity: 0, y: -12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -12 }}
                className="bg-[#722f37] text-[#e8dcc6] rounded-2xl p-4 sm:p-5 shadow-wine border border-[#D5A64A]/60 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-[#D5A64A] text-[#35251E] flex items-center justify-center shrink-0 animate-pulse">
                      <FiKey className="w-4 h-4" />
                    </div>
                    <div>
                      <h2 className="font-serif text-base sm:text-lg font-bold text-[#FFF4DF]">
                        Customer Order TPIN Requests ({pendingTpinTables.length})
                      </h2>
                      <p className="text-[11px] text-[#e8dcc6]/85">
                        A random 4-digit TPIN was generated. Send it to the customer table to authorize ordering.
                      </p>
                    </div>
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
                      <div className="flex flex-col gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={sendingTpinTableId === t._id}
                          onClick={() => handleSendTableTpin(t._id, false)}
                          className="px-3 py-2 rounded-xl bg-[#D5A64A] hover:bg-[#c59638] text-[#35251E] text-xs font-bold inline-flex items-center gap-1.5 shadow-sm transition disabled:opacity-60"
                        >
                          <FiSend className="w-3.5 h-3.5" />
                          <span>{sendingTpinTableId === t._id ? 'Sending...' : 'Send TPIN'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={sendingTpinTableId === t._id}
                          onClick={() => handleSendTableTpin(t._id, true)}
                          className="px-3 py-1 rounded-lg bg-[#e8dcc6]/70 hover:bg-[#e8dcc6] text-[#722f37] text-[10px] font-semibold text-center"
                        >
                          New & Send
                        </button>
                      </div>
                    </motion.div>
                  ))}
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Live Waiter Login Attendance OTP Strip */}
          <AnimatePresence>
            {pendingOtpWaiters.length > 0 && (
              <motion.div
                initial={{ opacity: 0, y: -12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -12 }}
                className="bg-[#35251E] text-[#e8dcc6] rounded-2xl p-4 sm:p-5 shadow-wine border border-[#D5A64A]/60 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <motion.div
                      animate={{ scale: [1, 1.1, 1] }}
                      transition={{ duration: 1.6, repeat: Infinity }}
                      className="w-9 h-9 rounded-xl bg-[#D5A64A] text-[#35251E] flex items-center justify-center shrink-0"
                    >
                      <FiShield className="w-4 h-4" />
                    </motion.div>
                    <div>
                      <h2 className="font-serif text-base sm:text-lg font-bold text-[#FFF4DF]">
                        Waiter Login Attendance OTPs ({pendingOtpWaiters.length})
                      </h2>
                      <p className="text-[11px] text-[#e8dcc6]/85">
                        Waiter logged in. Send this 4-digit OTP to mark their 6-hour attendance.
                      </p>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {pendingOtpWaiters.map((w) => (
                    <motion.div
                      key={w._id}
                      layout
                      initial={{ scale: 0.95, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      className="rounded-xl bg-[#fbf8f2] text-[#35251E] p-3.5 flex items-center justify-between gap-3 border border-[#D5A64A]"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-[#722f37] truncate">{w.name}</p>
                        <p className="text-[10px] text-[#5c4b43] truncate">{w.shift} Shift</p>
                        <div className="flex items-center gap-1 mt-1.5">
                          {String(w.attendanceOtpCode)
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
                        disabled={sendingOtpWaiterId === w._id}
                        onClick={() => handleSendWaiterAttendanceOtp(w._id, false)}
                        className="px-3 py-2.5 rounded-xl bg-[#D5A64A] hover:bg-[#c59638] text-[#35251E] text-xs font-bold inline-flex items-center gap-1.5 shadow-sm transition shrink-0 disabled:opacity-60"
                      >
                        <FiSend className="w-3.5 h-3.5" />
                        <span>{sendingOtpWaiterId === w._id ? 'Sending...' : 'Send OTP'}</span>
                      </button>
                    </motion.div>
                  ))}
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Urgent Escalation Alert Strip when viewing another section */}
          {escalatedRequests.length > 0 && activeSection !== 'escalated' && (
            <button
              onClick={() => setActiveSection('escalated')}
              className="w-full p-3.5 rounded-2xl bg-red-600 text-white flex items-center justify-between gap-3 shadow-sm hover:bg-red-700 transition text-left"
            >
              <div className="flex items-center gap-2.5 text-xs sm:text-sm font-bold">
                <FiAlertTriangle className="w-4 h-4 shrink-0 animate-bounce" />
                <span>
                  {escalatedRequests.length} Escalated Request(s) waiting for waiter dispatch
                </span>
              </div>
              <span className="text-xs font-bold underline shrink-0">View & Assign →</span>
            </button>
          )}

          {/* Escalated Requests Banner */}
          {showSection('escalated') && (escalatedRequests.length > 0 || activeSection === 'escalated') && (
            <div className={`${escalatedRequests.length > 0 ? 'bg-red-50 border-2 border-red-400' : 'bg-[#fbf8f2] border border-[#b7a89a]/50'} rounded-2xl p-5 space-y-3`}>
              <div className={`flex items-center gap-2 ${escalatedRequests.length > 0 ? 'text-red-800' : 'text-[#722f37]'}`}>
                <FiAlertTriangle className={`w-5 h-5 ${escalatedRequests.length > 0 ? 'animate-bounce' : ''}`} />
                <h2 className="font-serif text-lg font-bold">
                  Escalated Requests ({escalatedRequests.length})
                </h2>
              </div>
              {escalatedRequests.length === 0 ? (
                <p className="text-xs text-[#5c4b43]">
                  No escalated requests right now. Any request unaccepted by a waiter within 60 seconds appears here immediately.
                </p>
              ) : (

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {escalatedRequests.map((reqItem) => (
                  <div
                    key={reqItem._id}
                    className="bg-white border border-red-300 rounded-xl p-4 flex flex-col justify-between gap-3"
                  >
                    <div>
                      <div className="flex items-center justify-between">
                        <span className="px-2.5 py-0.5 rounded-full bg-[#722f37] text-[#e8dcc6] text-xs font-bold">
                          Table {reqItem.tableNumber}
                        </span>
                        <span className="text-[11px] font-semibold text-red-700">
                          Escalated {formatTimeAgo(reqItem.escalatedAt || reqItem.createdAt)}
                        </span>
                      </div>
                      <p className="font-bold text-sm mt-2 capitalize text-[#35251E]">
                        {reqItem.type} Assistance
                      </p>
                      <p className="text-xs text-[#5c4b43]">
                        {reqItem.details || 'Unanswered within 60-second SLA'}
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <select
                        value={
                          selectedWaiterByReq[reqItem._id] ||
                          waiters.find((w) => w.isAvailable)?._id ||
                          ''
                        }
                        onChange={(e) =>
                          setSelectedWaiterByReq((prev) => ({
                            ...prev,
                            [reqItem._id]: e.target.value,
                          }))
                        }
                        className="flex-1 px-3 py-2 rounded-xl bg-[#fbf8f2] border border-[#b7a89a] text-xs"
                      >
                        {waiters.map((w) => (
                          <option key={w._id} value={w._id}>
                            {w.name} ({w.isAvailable ? 'Available' : 'Busy'})
                          </option>
                        ))}
                      </select>
                      <button
                        onClick={() => handleAssignWaiter(reqItem._id)}
                        className="px-4 py-2 rounded-xl bg-[#722f37] text-[#e8dcc6] text-xs font-semibold whitespace-nowrap"
                      >
                        Assign Waiter
                      </button>
                    </div>
                  </div>
                ))}
              </div>
              )}
            </div>
          )}

          {/* Dedicated Table TPIN Verification Console */}
          {showSection('tpin') && (
            <div className="bg-[#fbf8f2] border border-[#b7a89a]/50 rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-serif text-xl font-bold text-[#722f37] flex items-center gap-2">
                    <FiKey className="w-5 h-5" />
                    Table Ordering TPIN Console
                  </h2>
                  <p className="text-xs text-[#5c4b43] mt-0.5">
                    When a guest taps Order Food, a unique 4-digit TPIN is generated for that table. Send it to their table screen so they can confirm their order.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                {tables.map((t) => {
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
                            {isRequested ? 'Requested' : isSent ? 'Sent to Table' : t.tpinStatus === 'verified' ? 'Verified' : 'Idle'}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#5c4b43] mt-0.5">{t.floorZone}</p>

                        {(isRequested || isSent) && t.tpinCode ? (
                          <div className="mt-3 p-2.5 rounded-xl bg-white border border-[#b7a89a]/40 text-center">
                            <p className="text-[10px] font-semibold uppercase tracking-wider text-[#8d7d6f]">
                              Generated Table TPIN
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

                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={sendingTpinTableId === t._id}
                          onClick={() => handleSendTableTpin(t._id, false)}
                          className="flex-1 py-2 px-3 rounded-xl bg-[#722f37] hover:bg-[#592128] text-[#e8dcc6] text-xs font-semibold inline-flex items-center justify-center gap-1.5 shadow-sm disabled:opacity-60 transition"
                        >
                          <FiSend className="w-3.5 h-3.5" />
                          <span>
                            {isRequested
                              ? 'Send TPIN to Table'
                              : isSent
                              ? 'Resend Same TPIN'
                              : 'Generate & Send'}
                          </span>
                        </button>
                      </div>
                    </motion.div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Floor Occupancy Grid (Strictly Table Numbers — Zero Customer PII) */}
          {showSection('tables') && (
          <div className="bg-[#fbf8f2] border border-[#b7a89a]/50 rounded-2xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div>
                <h2 className="font-serif text-xl font-bold text-[#722f37]">
                  Live Floor Table Monitor
                </h2>
                <p className="text-xs text-[#5c4b43]">
                  Occupied: {tables.filter((t) => t.status === 'occupied').length} / {tables.length} tables
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              {tables.map((t) => (
                <div
                  key={t._id}
                  className="bg-white border border-[#b7a89a]/50 rounded-2xl p-4 flex flex-col justify-between gap-3"
                >
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="font-serif text-xl font-bold text-[#722f37]">
                        Table {t.tableNumber}
                      </span>
                      <StatusBadge status={t.status} />
                    </div>
                    <p className="text-xs text-[#5c4b43] mt-1">
                      {t.floorZone} • {t.capacity} Seats
                    </p>
                    {t.assignedWaiterId?.name && (
                      <p className="text-[11px] text-[#35251E] font-medium mt-1">
                        Waiter: {t.assignedWaiterId.name}
                      </p>
                    )}
                    {t.activeOrderId && (
                      <div className="mt-2 p-2 rounded-xl bg-[#fbf8f2] border border-[#b7a89a]/35 space-y-1">
                        <div className="flex items-center justify-between gap-1 text-[11px]">
                          <span className="font-semibold text-[#722f37] truncate">
                            {t.activeOrderId.orderNumber}
                          </span>
                          <span className="font-bold text-[#35251E]">
                            {formatINR(t.activeOrderId.totalAmountINR)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[10px] text-[#5c4b43] uppercase font-medium">
                            Bill: {t.activeOrderId.paymentMethod && t.activeOrderId.paymentMethod !== 'pending'
                              ? t.activeOrderId.paymentMethod
                              : 'Unpaid'}
                          </span>
                          <StatusBadge status={t.activeOrderId.paymentStatus || 'pending'} />
                        </div>
                      </div>
                    )}

                    {/* Quick TPIN Widget inside Table Card */}
                    <div className="mt-2 p-2 rounded-xl bg-[#e8dcc6]/45 border border-[#b7a89a]/40 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[10px] font-bold uppercase text-[#722f37]">
                          TPIN: {t.tpinCode && ['requested', 'sent'].includes(t.tpinStatus) ? t.tpinCode : '—'}
                        </p>
                        <p className="text-[10px] text-[#5c4b43] capitalize">
                          {t.tpinStatus && t.tpinStatus !== 'none' ? t.tpinStatus : 'Not requested'}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={sendingTpinTableId === t._id}
                        onClick={() => handleSendTableTpin(t._id, false)}
                        className="px-2.5 py-1.5 rounded-lg bg-[#722f37] text-[#e8dcc6] text-[10px] font-semibold inline-flex items-center gap-1 shrink-0"
                      >
                        <FiSend className="w-3 h-3" />
                        {t.tpinStatus === 'requested'
                          ? 'Send'
                          : t.tpinStatus === 'sent'
                          ? 'Resend'
                          : 'Issue PIN'}
                      </button>
                    </div>
                  </div>

                  <select
                    value={t.status}
                    onChange={(e) => updateTableStatus(t._id, e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-[#fbf8f2] border border-[#b7a89a]/60 text-xs font-medium"
                  >
                    <option value="available">Available</option>
                    <option value="occupied">Occupied</option>
                    <option value="reserved">Reserved</option>
                    <option value="cleaning">Cleaning</option>
                  </select>
                </div>
              ))}
            </div>
          </div>
          )}

          {/* Waiter Attendance Management Panel */}
          {showSection('attendance') && (
            <div className="space-y-6">
              <div className="bg-[#fbf8f2] border border-[#b7a89a]/50 rounded-2xl p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-serif text-xl font-bold text-[#722f37] flex items-center gap-2">
                      <FiShield className="w-5 h-5" />
                      Waiter Attendance & 6-Hour Shift OTPs
                    </h2>
                    <p className="text-xs text-[#5c4b43]">
                      When a waiter signs in, an OTP is generated here. Send it to mark their attendance (valid 6 hours from entry).
                    </p>
                  </div>
                  <div className="text-xs font-semibold px-3 py-1.5 rounded-xl bg-[#e8dcc6]/70 text-[#722f37]">
                    Present:{' '}
                    <strong>
                      {
                        waiters.filter(
                          (w) =>
                            w.attendanceOtpStatus === 'verified' &&
                            w.attendanceExpiresAt &&
                            new Date(w.attendanceExpiresAt).getTime() > nowTick
                        ).length
                      }
                    </strong>{' '}
                    / {waiters.length} Waiters
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                  {waiters.map((w) => {
                    const isVerifiedActive =
                      w.attendanceOtpStatus === 'verified' &&
                      w.attendanceExpiresAt &&
                      new Date(w.attendanceExpiresAt).getTime() > nowTick;
                    const isPendingSend =
                      w.attendanceOtpStatus === 'generated' && Boolean(w.attendanceOtpCode);
                    const isSentWaiting =
                      w.attendanceOtpStatus === 'sent' && Boolean(w.attendanceOtpCode);

                    return (
                      <motion.div
                        key={w._id}
                        layout
                        className={`rounded-2xl p-4 border flex flex-col justify-between gap-3 ${
                          isPendingSend
                            ? 'bg-amber-50 border-2 border-[#D5A64A] shadow-md'
                            : isSentWaiting
                            ? 'bg-sky-50/70 border-sky-300'
                            : isVerifiedActive
                            ? 'bg-emerald-50/70 border-emerald-400'
                            : 'bg-white border-[#b7a89a]/50'
                        }`}
                      >
                        <div>
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="font-serif text-lg font-bold text-[#722f37] truncate">
                                {w.name}
                              </p>
                              <p className="text-[11px] text-[#5c4b43] truncate">
                                {w.email} • {w.shift} Shift
                              </p>
                            </div>
                            <span
                              className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase shrink-0 ${
                                isPendingSend
                                  ? 'bg-[#D5A64A] text-[#35251E] animate-pulse'
                                  : isSentWaiting
                                  ? 'bg-sky-600 text-white'
                                  : isVerifiedActive
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-[#e8dcc6] text-[#5c4b43]'
                              }`}
                            >
                              {isPendingSend
                                ? 'OTP Ready'
                                : isSentWaiting
                                ? 'OTP Sent'
                                : isVerifiedActive
                                ? 'Present (6h)'
                                : 'Unmarked'}
                            </span>
                          </div>

                          {(isPendingSend || isSentWaiting) && w.attendanceOtpCode ? (
                            <motion.div
                              initial={{ scale: 0.94, opacity: 0 }}
                              animate={{ scale: 1, opacity: 1 }}
                              className="mt-3 p-3 rounded-xl bg-white border border-[#b7a89a]/40 text-center"
                            >
                              <p className="text-[10px] font-bold uppercase tracking-wider text-[#8d7d6f]">
                                Attendance OTP Code
                              </p>
                              <div className="flex items-center justify-center gap-1.5 mt-1.5">
                                {String(w.attendanceOtpCode)
                                  .split('')
                                  .map((digit, idx) => (
                                    <motion.span
                                      key={`${digit}-${idx}`}
                                      initial={{ y: -6, opacity: 0 }}
                                      animate={{ y: 0, opacity: 1 }}
                                      transition={{ delay: idx * 0.05 }}
                                      className="w-8 h-9 rounded-lg bg-[#722f37] text-[#FFF4DF] font-mono font-bold text-lg flex items-center justify-center shadow-sm"
                                    >
                                      {digit}
                                    </motion.span>
                                  ))}
                              </div>
                            </motion.div>
                          ) : isVerifiedActive ? (
                            <div className="mt-3 p-3 rounded-xl bg-white border border-emerald-200 text-xs space-y-1">
                              <div className="flex items-center justify-between text-emerald-800 font-semibold">
                                <span className="inline-flex items-center gap-1">
                                  <FiCheckCircle className="w-3.5 h-3.5" /> Verified
                                </span>
                                <span className="inline-flex items-center gap-1 font-mono">
                                  <FiClock className="w-3.5 h-3.5" />
                                  {formatRemaining6h(w.attendanceExpiresAt)}
                                </span>
                              </div>
                              <p className="text-[11px] text-[#5c4b43]">
                                Valid until{' '}
                                {new Date(w.attendanceExpiresAt).toLocaleTimeString([], {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </p>
                            </div>
                          ) : (
                            <p className="mt-3 text-[11px] text-[#8d7d6f] italic text-center py-2.5 bg-[#fbf8f2] rounded-xl border border-dashed border-[#b7a89a]/50">
                              Awaiting waiter sign-in or manual OTP issue
                            </p>
                          )}
                        </div>

                        {isVerifiedActive ? (
                          <div className="w-full py-2.5 px-3 rounded-xl bg-emerald-100 text-emerald-800 border border-emerald-300 text-xs font-semibold text-center">
                            Active 6h Shift • No OTP Needed Until Expiry
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={sendingOtpWaiterId === w._id}
                            onClick={() => handleSendWaiterAttendanceOtp(w._id, !isPendingSend && !isSentWaiting)}
                            className="w-full py-2.5 px-3 rounded-xl bg-[#722f37] hover:bg-[#592128] text-[#e8dcc6] text-xs font-semibold inline-flex items-center justify-center gap-1.5 shadow-sm transition disabled:opacity-60"
                          >
                            <FiSend className="w-3.5 h-3.5" />
                            <span>
                              {sendingOtpWaiterId === w._id
                                ? 'Sending...'
                                : isPendingSend
                                ? 'Send OTP to Waiter'
                                : isSentWaiting
                                ? 'Resend Same OTP'
                                : 'Generate & Send OTP'}
                            </span>
                          </button>
                        )}
                      </motion.div>
                    );
                  })}
                </div>
              </div>

              {/* Recent 6-Hour Attendance Log */}
              <div className="bg-[#fbf8f2] border border-[#b7a89a]/50 rounded-2xl p-5 space-y-3">
                <h3 className="font-serif text-lg font-bold text-[#722f37]">
                  Recent Waiter Attendance Log (6-Hour Validity)
                </h3>
                <div className="overflow-x-auto rounded-xl border border-[#b7a89a]/40 bg-white">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#e8dcc6]/70 text-[#722f37] uppercase">
                      <tr>
                        <th className="px-4 py-3">Waiter</th>
                        <th className="px-4 py-3">OTP Entered</th>
                        <th className="px-4 py-3">Marked At</th>
                        <th className="px-4 py-3">Valid Until (6 Hrs)</th>
                        <th className="px-4 py-3">Session Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#b7a89a]/30">
                      {attendanceLogs.map((log) => {
                        const active = new Date(log.expiresAt).getTime() > nowTick;
                        return (
                          <tr key={log._id}>
                            <td className="px-4 py-3 font-bold text-[#35251E]">{log.waiterName}</td>
                            <td className="px-4 py-3 font-mono font-bold text-[#722f37]">{log.otpCode}</td>
                            <td className="px-4 py-3 text-[#5c4b43]">
                              {new Date(log.markedAt).toLocaleString()}
                            </td>
                            <td className="px-4 py-3 text-[#5c4b43]">
                              {new Date(log.expiresAt).toLocaleString()}
                            </td>
                            <td className="px-4 py-3">
                              <span
                                className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                                  active
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : 'bg-stone-200 text-stone-700'
                                }`}
                              >
                                {active ? formatRemaining6h(log.expiresAt) : 'Expired'}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                      {attendanceLogs.length === 0 && (
                        <tr>
                          <td colSpan={5} className="px-4 py-6 text-center text-[#5c4b43]">
                            No attendance records verified yet.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* Waiter Attendance Report Tab */}
          {showSection('attendance-report') && (
            <WaiterAttendanceReport refreshTrigger={attendanceLogs.length + waiters.length} />
          )}

          {(showSection('waiters') || showSection('queue') || showSection('orders')) && (
          <div className={`grid grid-cols-1 ${activeSection === 'all' ? 'lg:grid-cols-3' : ''} gap-6`}>
            {/* Waiter Availability */}
            {showSection('waiters') && (
            <div className="bg-[#fbf8f2] border border-[#b7a89a]/50 rounded-2xl p-5">
              <h3 className="font-serif text-lg font-bold text-[#722f37] flex items-center gap-2 mb-4">
                <FiUsers className="w-5 h-5" />
                Waiter Availability ({waiters.filter((w) => w.isAvailable).length}/{waiters.length})
              </h3>
              <div className="space-y-2.5">
                {waiters.map((w) => (
                  <div
                    key={w._id}
                    className="p-3 rounded-xl bg-white border border-[#b7a89a]/40 flex items-center justify-between"
                  >
                    <div>
                      <p className="text-sm font-semibold text-[#35251E]">{w.name}</p>
                      <p className="text-[11px] text-[#5c4b43]">{w.shift} Shift</p>
                    </div>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                        w.isAvailable
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {w.isAvailable ? 'Available' : 'Busy'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
            )}

            {/* Active Service Requests & Active Orders */}
            {(showSection('queue') || showSection('orders')) && (
            <div className={`${activeSection === 'all' ? 'lg:col-span-2' : ''} bg-[#fbf8f2] border border-[#b7a89a]/50 rounded-2xl p-5 space-y-4`}>
              <h3 className="font-serif text-lg font-bold text-[#722f37] flex items-center gap-2">
                <FiUserCheck className="w-5 h-5" />
                {activeSection === 'queue'
                  ? `Active Service Queue (${pendingRequests.length})`
                  : activeSection === 'orders'
                  ? `Live Orders (${activeOrders.length})`
                  : `Active Service Queue (${pendingRequests.length}) & Live Orders (${activeOrders.length})`}
              </h3>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {showSection('queue') && (activeSection === 'queue' ? pendingRequests : pendingRequests.slice(0, 6)).map((r) => (
                  <div
                    key={r._id}
                    className="p-3.5 rounded-xl bg-white border border-[#b7a89a]/40 flex items-center justify-between gap-2"
                  >
                    <div>
                      <p className="text-sm font-bold text-[#722f37]">
                        Table {r.tableNumber} • {r.type.toUpperCase()}
                      </p>
                      <p className="text-xs text-[#5c4b43]">
                        {r.assignedWaiterId?.name || 'Unassigned'} • {formatTimeAgo(r.createdAt)}
                      </p>
                    </div>
                    <StatusBadge status={r.status} />
                  </div>
                ))}
                {showSection('orders') && (activeSection === 'orders' ? activeOrders : activeOrders.slice(0, 6)).map((o) => (
                  <div
                    key={o._id}
                    className="p-3.5 rounded-xl bg-white border border-[#b7a89a]/40 flex items-center justify-between gap-2"
                  >
                    <div>
                      <p className="text-sm font-bold text-[#35251E]">
                        Table {o.tableNumber} • {o.orderNumber}
                      </p>
                      <p className="text-xs text-[#5c4b43]">
                        {o.items.length} item(s) • {formatINR(o.totalAmountINR)}
                      </p>
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      <StatusBadge status={o.status} />
                      <StatusBadge status={o.paymentStatus || 'pending'} />
                    </div>
                  </div>
                ))}
              </div>

              {((activeSection === 'queue' && pendingRequests.length === 0) ||
                (activeSection === 'orders' && activeOrders.length === 0) ||
                (activeSection === 'all' && pendingRequests.length === 0 && activeOrders.length === 0)) && (
                <div className="p-6 text-center text-xs text-[#5c4b43] flex items-center justify-center gap-2">
                  <FiCheckCircle className="w-4 h-4 text-emerald-700" />
                  All dining stations are clear.
                </div>
              )}
            </div>
            )}
          </div>
          )}

          {/* Live Bill & Payment Status Monitor */}
          {showSection('bills') && (
          <div className="bg-[#fbf8f2] border border-[#b7a89a]/50 rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-serif text-xl font-bold text-[#722f37] flex items-center gap-2">
                  <FiCreditCard className="w-5 h-5" />
                  Live Bill & Payment Status
                </h3>
                <p className="text-xs text-[#5c4b43]">
                  Paid: <strong>{recentBills.filter((b) => b.paymentStatus === 'paid').length}</strong> •{' '}
                  Pending Settlement:{' '}
                  <strong className="text-[#722f37]">
                    {recentBills.filter((b) => b.paymentStatus !== 'paid').length}
                  </strong>
                </p>
              </div>

              <div className="inline-flex p-1 rounded-xl bg-[#e8dcc6]/70 border border-[#b7a89a]/40 text-xs font-semibold">
                {[
                  { key: 'all', label: 'All Bills' },
                  { key: 'pending', label: 'Unpaid' },
                  { key: 'paid', label: 'Paid' },
                ].map((f) => (
                  <button
                    key={f.key}
                    onClick={() => setBillFilter(f.key)}
                    className={`px-3 py-1.5 rounded-lg transition ${
                      billFilter === f.key
                        ? 'bg-[#722f37] text-[#e8dcc6]'
                        : 'text-[#5c4b43] hover:text-[#35251E]'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto rounded-xl border border-[#b7a89a]/40 bg-white">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#e8dcc6]/70 text-[#722f37] uppercase">
                  <tr>
                    <th className="px-4 py-3">Table</th>
                    <th className="px-4 py-3">Order #</th>
                    <th className="px-4 py-3">Amount (INR)</th>
                    <th className="px-4 py-3">Order Status</th>
                    <th className="px-4 py-3">Payment Method</th>
                    <th className="px-4 py-3">Bill Status</th>
                    <th className="px-4 py-3">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#b7a89a]/30">
                  {recentBills
                    .filter((b) => {
                      if (billFilter === 'paid') return b.paymentStatus === 'paid';
                      if (billFilter === 'pending') return b.paymentStatus !== 'paid';
                      return true;
                    })
                    .map((bill) => (
                      <tr key={bill._id}>
                        <td className="px-4 py-3 font-bold text-[#722f37]">
                          Table {bill.tableNumber}
                        </td>
                        <td className="px-4 py-3 font-semibold text-[#35251E]">
                          {bill.orderNumber}
                        </td>
                        <td className="px-4 py-3 font-bold">{formatINR(bill.totalAmountINR)}</td>
                        <td className="px-4 py-3">
                          <StatusBadge status={bill.status} />
                        </td>
                        <td className="px-4 py-3 uppercase text-[#5c4b43] font-medium">
                          {bill.paymentMethod && bill.paymentMethod !== 'pending'
                            ? bill.paymentMethod
                            : 'Awaiting Pay'}
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge status={bill.paymentStatus || 'pending'} />
                        </td>
                        <td className="px-4 py-3 text-[#5c4b43]">
                          {formatTimeAgo(bill.createdAt)}
                        </td>
                      </tr>
                    ))}
                  {recentBills.length === 0 && (
                    <tr>
                      <td colSpan={7} className="px-4 py-6 text-center text-[#5c4b43]">
                        No bills recorded yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
          )}
        </div>
      )}
    </DashboardLayout>
  );
}
