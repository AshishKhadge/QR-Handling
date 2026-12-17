import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  FiAlertCircle,
  FiBell,
  FiCheck,
  FiCheckCircle,
  FiClock,
  FiGrid,
  FiPlay,
  FiRefreshCw,
  FiTruck,
  FiVolume2,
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
  isAudioUnlocked,
  playNotificationChime,
  requestBrowserNotificationPermission,
  showBrowserNotification,
  startContinuousAlarm,
  stopContinuousAlarm,
  triggerMobileVibration,
  unlockAudio,
} from '../utils/sound';
import { formatINR, formatTimeAgo, getSecondsRemaining } from '../utils/format';

export default function WaiterDashboard() {
  const { user } = useAuth();
  const { addToast } = useToast();

  const [loading, setLoading] = useState(true);
  const [assignedTables, setAssignedTables] = useState([]);
  const [requests, setRequests] = useState([]);
  const [activeOrders, setActiveOrders] = useState([]);
  const [isAvailable, setIsAvailable] = useState(user?.isAvailable ?? true);
  const [nowTick, setNowTick] = useState(Date.now());
  const [notifTick, setNotifTick] = useState(0);
  const [activeSection, setActiveSection] = useState('requests');
  const [audioReady, setAudioReady] = useState(() => isAudioUnlocked());
  const [notifPermission, setNotifPermission] = useState(() => getBrowserNotificationStatus());
  const [alarmBlocked, setAlarmBlocked] = useState(false);
  const [liveCallAlert, setLiveCallAlert] = useState(null);
  const [servingOrderId, setServingOrderId] = useState(null);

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

  const handleEnablePhoneAlerts = async () => {
    localStorage.setItem('tableflow_sound', 'true');
    const unlocked = await unlockAudio();
    setAudioReady(unlocked || isAudioUnlocked());
    const perm = await requestBrowserNotificationPermission();
    setNotifPermission(perm);
    playNotificationChime('urgent');
    triggerMobileVibration([180, 80, 180]);
    if (perm === 'granted') {
      showBrowserNotification({
        title: 'TABLEFLOW Waiter Alerts Ready',
        body: 'You will hear a beep and receive phone notifications when a table calls.',
        tag: 'waiter-test-alert',
      });
    }
    addToast({
      title: perm === 'granted' ? 'Phone Alerts & Beep Enabled!' : 'Beep Sound Enabled!',
      message:
        perm === 'denied'
          ? 'Browser notifications are blocked in phone settings, but in-app beep & vibration are active.'
          : 'You will receive sound beeps & alerts when customers call staff or waiter.',
      type: 'success',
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
          (o) => o.status === 'ready' && !seenReadyOrderIdsRef.current.has(String(o._id))
        );
        incomingOrders
          .filter((o) => o.status === 'ready')
          .forEach((o) => seenReadyOrderIdsRef.current.add(String(o._id)));

        if (newlyReadyOrders.length > 0 && newlyArrivedReqs.length === 0) {
          const ord = newlyReadyOrders[0];
          fireWaiterAlert({
            title: `Food Ready • Table ${ord.tableNumber}`,
            message: `Order ${ord.orderNumber} is ready for pickup at the kitchen pass.`,
            variant: 'order',
            tag: `ord-${ord._id}`,
          });
        }
      }

      setAssignedTables(data.assignedTables || []);
      setRequests(incomingRequests);
      setActiveOrders(incomingOrders);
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
    const checkUnlock = () => setAudioReady(isAudioUnlocked());
    window.addEventListener('pointerdown', checkUnlock, { passive: true });
    window.addEventListener('touchstart', checkUnlock, { passive: true });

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
      window.removeEventListener('pointerdown', checkUnlock);
      window.removeEventListener('touchstart', checkUnlock);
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
        if (payload.order.status === 'ready') {
          seenReadyOrderIdsRef.current.add(String(payload.order._id));
        }
        setActiveOrders((prev) => {
          const exists = prev.some((o) => o._id === payload.order._id);
          return exists
            ? prev.map((o) => (o._id === payload.order._id ? payload.order : o))
            : [payload.order, ...prev];
        });
      }
      if (payload?.order?.status === 'ready' || !payload?.order) {
        fireWaiterAlert({
          title: `Food Ready • Table ${payload.tableNumber}`,
          message: payload.message || 'Pick up from kitchen pass.',
          variant: 'order',
          tag: payload?.order?._id ? `ord-${payload.order._id}` : undefined,
        });
      }
    };

    socket.on('request:new', onRequestNew);
    socket.on('request:assigned', onRequestNew);
    socket.on('request:updated', onRequestUpdate);
    socket.on('request:escalated', onRequestUpdate);
    socket.on('order:ready', onOrderReady);
    socket.on('order:new', onOrderReady);
    socket.on('order:status', onOrderReady);

    return () => {
      socket.off('connect', join);
      socket.off('request:new', onRequestNew);
      socket.off('request:assigned', onRequestNew);
      socket.off('request:updated', onRequestUpdate);
      socket.off('request:escalated', onRequestUpdate);
      socket.off('order:ready', onOrderReady);
      socket.off('order:new', onOrderReady);
      socket.off('order:status', onOrderReady);
    };
  }, [user?.restaurantId]);

  const acceptRequest = async (requestId) => {
    try {
      const { data } = await api.post(`/service-requests/${requestId}/accept`);
      setRequests((prev) => prev.map((r) => (r._id === requestId ? data.request : r)));
      setLiveCallAlert((cur) => (cur && String(cur._id) === String(requestId) ? null : cur));
      addToast({ title: 'Request accepted!', type: 'success' });
    } catch (err) {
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

  const pendingOrActiveRequests = requests.filter((r) =>
    ['pending', 'escalated', 'accepted', 'in_progress'].includes(r.status)
  );
  const unacceptedCallsCount = requests.filter((r) =>
    ['pending', 'escalated'].includes(r.status)
  ).length;
  const readyOrders = activeOrders.filter((o) => o.status === 'ready');
  const deliveredOrders = activeOrders.filter(
    (o) => o.status === 'served' || o.status === 'completed'
  );
  const needsWaiterAcceptanceCount = unacceptedCallsCount + readyOrders.length;

  // Continuously loop beep alarm & phone vibration until every pending call / ready pickup is accepted
  useEffect(() => {
    if (needsWaiterAcceptanceCount === 0) {
      stopContinuousAlarm();
      setAlarmBlocked(false);
      return;
    }

    startContinuousAlarm((blocked) => setAlarmBlocked(Boolean(blocked)));
    return () => stopContinuousAlarm();
  }, [needsWaiterAcceptanceCount]);

  const waiterNavItems = [
    { id: 'requests', label: 'Incoming Requests', icon: FiBell, badge: pendingOrActiveRequests.length },
    { id: 'ready', label: 'Ready for Delivery', icon: FiTruck, badge: readyOrders.length },
    { id: 'tables', label: 'My Assigned Tables', icon: FiGrid, badge: assignedTables.length },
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
      {/* Mobile Phone Sound & Push Alert Activation Strip */}
      <div className="mb-4 p-3 rounded-2xl bg-white border border-[#b7a89a]/50 flex flex-wrap items-center justify-between gap-3 shadow-xs">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
              notifPermission === 'granted' && audioReady
                ? 'bg-emerald-100 text-emerald-700'
                : 'bg-[#FFF4DF] text-[#722f37]'
            }`}
          >
            <FiVolume2 className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-bold text-[#35251E] flex items-center gap-2 flex-wrap">
              <span>
                {notifPermission === 'granted' && audioReady
                  ? 'Phone Notifications & Alert Beep Active'
                  : 'Tap to Enable Phone Sound Beep & Mobile Notifications'}
              </span>
              {needsWaiterAcceptanceCount > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-red-600 text-white text-[10px] font-bold animate-pulse">
                  Ringing ({needsWaiterAcceptanceCount} pending acceptance)
                </span>
              )}
            </p>
            <p className="text-[11px] text-[#5c4b43] truncate">
              {alarmBlocked && needsWaiterAcceptanceCount > 0
                ? 'Browser paused sound autoplay — tap Enable Phone Alerts to ring continuously!'
                : 'Loops continuous beep sound until waiter accepts every call or ready order.'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={async () => {
            await handleEnablePhoneAlerts();
            if (needsWaiterAcceptanceCount > 0) {
              startContinuousAlarm((blocked) => setAlarmBlocked(Boolean(blocked)));
            }
          }}
          className={`px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 ${
            alarmBlocked && needsWaiterAcceptanceCount > 0
              ? 'bg-red-600 hover:bg-red-700 text-white animate-pulse'
              : 'bg-[#722f37] hover:bg-[#592128] text-[#e8dcc6]'
          }`}
        >
          <FiBell className="w-3.5 h-3.5" />
          {alarmBlocked && needsWaiterAcceptanceCount > 0
            ? 'Tap to Ring Alarm!'
            : notifPermission === 'granted' && audioReady
            ? 'Test Beep'
            : 'Enable Phone Alerts'}
        </button>
      </div>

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
              <button
                type="button"
                onClick={() => acceptRequest(liveCallAlert._id)}
                className="px-4 py-2 rounded-xl bg-[#D5A64A] hover:bg-[#c5963a] text-[#35251E] text-xs font-bold inline-flex items-center gap-1.5"
              >
                <FiCheck className="w-4 h-4" /> Accept Call
              </button>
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
        {readyOrders.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="mb-5 space-y-2.5"
          >
            {readyOrders.map((ord) => (
              <div
                key={ord._id}
                className="p-4 rounded-2xl bg-emerald-700 text-white border-2 border-[#D5A64A] shadow-md flex flex-wrap items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-[#D5A64A] text-[#35251E] flex items-center justify-center shrink-0 animate-bounce">
                    <FiTruck className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[10px] uppercase tracking-[0.18em] text-[#FFF4DF] font-bold">
                      Handed Over from KDS • Deliver to Table {ord.tableNumber}
                    </p>
                    <p className="font-serif text-base font-bold truncate">
                      Order {ord.orderNumber} ({ord.items?.map((i) => `${i.quantity}× ${i.name}`).join(', ')})
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={servingOrderId === ord._id}
                  onClick={() => markOrderServed(ord._id)}
                  className="px-4 py-2.5 rounded-xl bg-[#FFF4DF] hover:bg-white text-[#35251E] text-xs font-bold inline-flex items-center gap-1.5 shrink-0 disabled:opacity-60"
                >
                  <FiCheckCircle className="w-4 h-4 text-emerald-700" />
                  {servingOrderId === ord._id ? 'Updating...' : 'Delivered'}
                </button>
              </div>
            ))}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Top Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <div className="flex items-center gap-3">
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
          <span className="text-xs text-[#5c4b43]">
            Assigned Tables: <strong>{assignedTables.map((t) => `T${t.tableNumber}`).join(', ') || 'All Floor'}</strong>
          </span>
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

                        <div className="flex flex-wrap gap-2 mt-4">
                          {['pending', 'escalated'].includes(reqItem.status) && (
                            <>
                              <button
                                onClick={() => acceptRequest(reqItem._id)}
                                className="px-4 py-2 rounded-xl bg-[#722f37] hover:bg-[#592128] text-[#e8dcc6] text-xs font-semibold inline-flex items-center gap-1.5"
                              >
                                <FiCheck className="w-3.5 h-3.5" /> Accept Request
                              </button>
                              <button
                                onClick={() => updateReqStatus(reqItem._id, 'rejected')}
                                className="px-4 py-2 rounded-xl bg-[#e8dcc6] text-[#35251E] text-xs font-semibold inline-flex items-center gap-1.5"
                              >
                                <FiX className="w-3.5 h-3.5" /> Reject
                              </button>
                            </>
                          )}
                          {reqItem.status === 'accepted' && (
                            <button
                              onClick={() => updateReqStatus(reqItem._id, 'in_progress')}
                              className="px-4 py-2 rounded-xl bg-sky-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                            >
                              <FiPlay className="w-3.5 h-3.5" /> Mark In Progress
                            </button>
                          )}
                          {['accepted', 'in_progress'].includes(reqItem.status) && (
                            <button
                              onClick={() => updateReqStatus(reqItem._id, 'completed')}
                              className="px-4 py-2 rounded-xl bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                            >
                              <FiCheckCircle className="w-3.5 h-3.5" /> Mark Completed
                            </button>
                          )}
                        </div>
                      </motion.div>
                    );
                  })}
                </AnimatePresence>
              </div>
            )}
          </div>
          )}

          {/* Right Column: Kitchen Pickups & Assigned Tables */}
          {(showSection('ready') || showSection('tables')) && (
          <div className="space-y-5">
            {showSection('ready') && (
            <div className="bg-[#fbf8f2] border border-[#b7a89a]/50 rounded-2xl p-4">
              <h3 className="font-serif text-lg font-bold text-[#722f37] mb-3">
                Ready for Delivery ({readyOrders.length})
              </h3>
              {readyOrders.length === 0 ? (
                <p className="text-xs text-[#5c4b43]">
                  No dishes waiting at the kitchen pass right now.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {readyOrders.map((order) => (
                    <div
                      key={order._id}
                      className="p-3 rounded-xl bg-emerald-50 border border-emerald-300 space-y-2"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-sm text-emerald-900">
                          Table {order.tableNumber} • {order.orderNumber}
                        </span>
                        <span className="text-xs font-semibold text-emerald-800">
                          {formatINR(order.totalAmountINR)}
                        </span>
                      </div>
                      <p className="text-xs text-emerald-900">
                        {order.items.map((i) => `${i.quantity}× ${i.name}`).join(', ')}
                      </p>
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
                    </div>
                  ))}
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
            )}

            {showSection('tables') && (
            <div className="bg-[#fbf8f2] border border-[#b7a89a]/50 rounded-2xl p-4">
              <h3 className="font-serif text-lg font-bold text-[#722f37] mb-3">
                My Assigned Tables
              </h3>
              <div className="grid grid-cols-2 gap-2.5">
                {assignedTables.map((t) => (
                  <div
                    key={t._id}
                    className="p-3 rounded-xl bg-white border border-[#b7a89a]/40 flex flex-col justify-between"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-serif font-bold text-base text-[#722f37]">
                        T{t.tableNumber}
                      </span>
                      <StatusBadge status={t.status} />
                    </div>
                    <p className="text-[11px] text-[#5c4b43] mt-1">{t.floorZone}</p>
                  </div>
                ))}
              </div>
            </div>
            )}
          </div>
          )}
        </div>
      )}
    </DashboardLayout>
  );
}
