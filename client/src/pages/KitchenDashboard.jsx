import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  FiCheck,
  FiClock,
  FiCoffee,
  FiColumns,
  FiGrid,
  FiRefreshCw,
  FiSearch,
  FiTrash2,
  FiTruck,
  FiX,
  FiZap,
} from 'react-icons/fi';
import DashboardLayout from '../layouts/DashboardLayout';
import api, { getAuthToken } from '../services/api';
import { getSocket, isDuplicateSocketEvent, isRealtimeSocketEnabled } from '../services/socket';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import VegBadge from '../components/common/VegBadge';
import StatusBadge from '../components/common/StatusBadge';
import Modal from '../components/common/Modal';
import { DashboardSkeleton } from '../components/common/Skeleton';
import { playNotificationChime } from '../utils/sound';
import { formatINR, formatTimeAgo } from '../utils/format';

const KDS_COLUMNS = [
  {
    key: 'new',
    title: 'New Orders',
    accent: 'border-t-[#722f37]',
    headerBg: 'bg-[#722f37] text-[#e8dcc6]',
    nextStatus: 'accepted',
    actionLabel: 'Accept Order',
  },
  {
    key: 'accepted',
    title: 'Accepted',
    accent: 'border-t-[#D5A64A]',
    headerBg: 'bg-[#D5A64A] text-[#35251E]',
    nextStatus: 'preparing',
    actionLabel: 'Start Preparing',
  },
  {
    key: 'preparing',
    title: 'Preparing',
    accent: 'border-t-orange-600',
    headerBg: 'bg-orange-600 text-white',
    nextStatus: 'ready',
    actionLabel: 'Mark as Ready',
  },
  {
    key: 'ready',
    title: 'Ready to Serve',
    accent: 'border-t-emerald-600',
    headerBg: 'bg-emerald-700 text-white',
    nextStatus: null,
    actionLabel: null,
  },
  {
    key: 'completed',
    title: 'Completed',
    accent: 'border-t-[#b7a89a]',
    headerBg: 'bg-[#e8dcc6] text-[#35251E]',
    nextStatus: null,
    actionLabel: null,
  },
];

const NEXT_STAGE_MAP = Object.fromEntries(
  KDS_COLUMNS.map((c) => [c.key, { nextStatus: c.nextStatus, actionLabel: c.actionLabel, headerBg: c.headerBg }])
);

export default function KitchenDashboard() {
  const { user } = useAuth();
  const { addToast } = useToast();
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [updatingId, setUpdatingId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);
  const [clearingCompleted, setClearingCompleted] = useState(false);
  const [confirmClearModal, setConfirmClearModal] = useState(false);
  const [notifTick, setNotifTick] = useState(0);

  // KDS View Controls
  const [viewMode, setViewMode] = useState('grid'); // 'grid' | 'board'
  const [stageFilter, setStageFilter] = useState('active'); // 'active' | 'new' | 'accepted' | 'preparing' | 'ready' | 'completed'
  const [searchQuery, setSearchQuery] = useState('');
  const [, setClockTick] = useState(Date.now());

  const loadOrders = async () => {
    try {
      const { data } = await api.get('/orders');
      setOrders(data.orders || []);
    } catch (err) {
      addToast({
        title: 'Failed to load kitchen queue',
        message: err.response?.data?.message,
        type: 'error',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadOrders();
    const timer = setInterval(() => setClockTick(Date.now()), 30000);
    const poll =
      !isRealtimeSocketEnabled() &&
      setInterval(() => {
        if (document.visibilityState === 'visible') loadOrders();
      }, 5000);
    return () => {
      clearInterval(timer);
      if (poll) clearInterval(poll);
    };
  }, []);

  useEffect(() => {
    if (!user?.restaurantId) return;
    const socket = getSocket(getAuthToken());
    const join = () =>
      socket.emit('join:staff', {
        restaurantId: user.restaurantId,
        role: 'kitchen_staff',
        userId: user._id,
      });
    join();
    socket.on('connect', join);

    const onNewOrder = (payload) => {
      if (isDuplicateSocketEvent(payload?.eventId)) return;
      if (payload?.order) {
        setOrders((prev) => {
          if (prev.some((o) => o._id === payload.order._id)) return prev;
          return [payload.order, ...prev];
        });
      }
      setNotifTick((t) => t + 1);
      playNotificationChime('order');
      addToast({
        title: payload.title || `New Order • Table ${payload.tableNumber}`,
        message: payload.message || 'Incoming order queued in Kitchen Display.',
        type: 'warning',
      });
    };

    const onOrderStatus = (payload) => {
      if (!payload?.order) return;
      setOrders((prev) => {
        const exists = prev.some((o) => o._id === payload.order._id);
        return exists
          ? prev.map((o) => (o._id === payload.order._id ? payload.order : o))
          : [payload.order, ...prev];
      });
    };

    const onOrderKdsDeleted = (payload) => {
      if (!payload?.orderId) return;
      setOrders((prev) => prev.filter((o) => String(o._id) !== String(payload.orderId)));
    };

    const onOrdersKdsCleared = () => {
      setOrders((prev) => prev.filter((o) => !['completed', 'served'].includes(o.status)));
    };

    const onTableReset = (payload) => {
      const targetTableId = String(payload?.table?._id || payload?.tableId || '');
      if (!targetTableId) return;
      setOrders((prev) =>
        prev.map((o) =>
          String(o.tableId) === targetTableId &&
          ['new', 'accepted', 'preparing', 'ready', 'served'].includes(o.status)
            ? { ...o, status: 'completed', paymentStatus: 'paid' }
            : o
        )
      );
    };

    socket.on('order:new', onNewOrder);
    socket.on('order:status', onOrderStatus);
    socket.on('order:kds-deleted', onOrderKdsDeleted);
    socket.on('orders:kds-cleared', onOrdersKdsCleared);
    socket.on('table:reset', onTableReset);

    return () => {
      socket.off('connect', join);
      socket.off('order:new', onNewOrder);
      socket.off('order:status', onOrderStatus);
      socket.off('order:kds-deleted', onOrderKdsDeleted);
      socket.off('orders:kds-cleared', onOrdersKdsCleared);
      socket.off('table:reset', onTableReset);
    };
  }, [user?.restaurantId]);

  const handleAdvanceStatus = async (orderId, nextStatus) => {
    try {
      setUpdatingId(orderId);
      const { data } = await api.patch(`/orders/${orderId}/status`, { status: nextStatus });
      setOrders((prev) => prev.map((o) => (o._id === orderId ? data.order : o)));
      addToast({
        title:
          nextStatus === 'ready'
            ? `Order ${data.order.orderNumber} Ready & Handed to Waiter`
            : `Order ${data.order.orderNumber} → ${nextStatus.toUpperCase()}`,
        message:
          nextStatus === 'ready'
            ? `Waiter notified for Table ${data.order.tableNumber}. Status moves to Delivered once waiter serves it.`
            : undefined,
        type: 'success',
        duration: 3000,
      });
    } catch (err) {
      addToast({
        title: 'Status update failed',
        message: err.response?.data?.message,
        type: 'error',
      });
    } finally {
      setUpdatingId(null);
    }
  };

  const handleDeleteCompletedOrder = async (order) => {
    try {
      setDeletingId(order._id);
      await api.delete(`/orders/${order._id}`);
      setOrders((prev) => prev.filter((o) => o._id !== order._id));
      addToast({
        title: `Deleted Completed Order ${order.orderNumber}`,
        message: 'Removed from Kitchen Display System.',
        type: 'success',
        duration: 2500,
      });
    } catch (err) {
      addToast({
        title: 'Could not delete order',
        message: err.response?.data?.message || 'Try again.',
        type: 'error',
      });
    } finally {
      setDeletingId(null);
    }
  };

  const handleClearAllCompleted = async () => {
    try {
      setClearingCompleted(true);
      const { data } = await api.delete('/orders/completed/clear');
      setOrders((prev) => prev.filter((o) => !['completed', 'served'].includes(o.status)));
      setConfirmClearModal(false);
      addToast({
        title: 'Completed Queue Cleared',
        message: `${data.deletedCount || 0} completed order(s) deleted from KDS.`,
        type: 'success',
      });
    } catch (err) {
      addToast({
        title: 'Failed to clear completed orders',
        message: err.response?.data?.message || 'Try again.',
        type: 'error',
      });
    } finally {
      setClearingCompleted(false);
    }
  };

  const searchedOrders = useMemo(() => {
    if (!searchQuery.trim()) return orders;
    const q = searchQuery.toLowerCase();
    return orders.filter(
      (o) =>
        String(o.tableNumber).includes(q) ||
        (o.orderNumber || '').toLowerCase().includes(q) ||
        (o.items || []).some((i) => i.name.toLowerCase().includes(q))
    );
  }, [orders, searchQuery]);

  const stageCounts = useMemo(() => {
    const counts = {
      active: 0,
      new: 0,
      accepted: 0,
      preparing: 0,
      ready: 0,
      completed: 0,
    };
    for (const o of searchedOrders) {
      if (o.status === 'served' || o.status === 'completed') {
        counts.completed += 1;
      } else if (counts[o.status] !== undefined) {
        counts[o.status] += 1;
        counts.active += 1;
      }
    }
    return counts;
  }, [searchedOrders]);

  const gridOrders = useMemo(() => {
    if (stageFilter === 'active') {
      return searchedOrders.filter((o) =>
        ['new', 'accepted', 'preparing', 'ready'].includes(o.status)
      );
    }
    if (stageFilter === 'completed') {
      return searchedOrders
        .filter((o) => o.status === 'completed' || o.status === 'served')
        .slice(0, 16);
    }
    return searchedOrders.filter((o) => o.status === stageFilter);
  }, [searchedOrders, stageFilter]);

  const getColumnOrders = (key) => {
    if (key === 'completed') {
      return searchedOrders
        .filter((o) => o.status === 'completed' || o.status === 'served')
        .slice(0, 12);
    }
    return searchedOrders.filter((o) => o.status === key);
  };

  const renderTicketCard = (order, { compact = false } = {}) => {
    const stageKey = order.status === 'served' ? 'completed' : order.status;
    const stageMeta = NEXT_STAGE_MAP[stageKey] || NEXT_STAGE_MAP.completed;
    const ageMins = Math.floor((Date.now() - new Date(order.createdAt).getTime()) / 60000);
    const isDelayed =
      ['new', 'accepted', 'preparing'].includes(order.status) && ageMins >= 15;

    return (
      <motion.div
        key={order._id}
        layout
        initial={{ opacity: 0, scale: 0.97, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96 }}
        className={`bg-white border rounded-2xl shadow-sm overflow-hidden flex flex-col justify-between ${
          isDelayed ? 'border-red-400 ring-1 ring-red-200' : 'border-[#b7a89a]/50'
        }`}
      >
        <div>
          {/* Ticket Color-Coded Header */}
          <div className={`px-4 py-2.5 flex items-center justify-between gap-2 ${stageMeta.headerBg}`}>
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-serif font-bold text-base">Table {order.tableNumber}</span>
              <span className="text-xs opacity-85 font-mono truncate">• {order.orderNumber}</span>
            </div>
            <span className="text-[11px] font-bold inline-flex items-center gap-1 shrink-0 bg-black/15 px-2 py-0.5 rounded-full">
              <FiClock className="w-3 h-3" />
              {formatTimeAgo(order.createdAt)}
            </span>
          </div>

          {/* Items Body */}
          <div className={`${compact ? 'p-3' : 'p-4'} space-y-2.5`}>
            <div className="space-y-2">
              {order.items.map((it, idx) => (
                <div key={idx} className="text-xs sm:text-[13px]">
                  <div className="flex items-start gap-2 font-semibold text-[#35251E]">
                    <VegBadge isVeg={it.isVeg} />
                    <span className="leading-snug">
                      <span className="font-bold text-[#722f37]">{it.quantity}×</span> {it.name}
                    </span>
                  </div>
                  {it.selectedVariant?.name && (
                    <p className="text-[11px] text-[#5c4b43] ml-6">
                      Portion: {it.selectedVariant.name}
                    </p>
                  )}
                  {it.selectedAddOns?.length > 0 && (
                    <p className="text-[11px] text-[#5c4b43] ml-6">
                      + {it.selectedAddOns.map((a) => a.name).join(', ')}
                    </p>
                  )}
                  {it.specialInstructions && (
                    <p className="text-[11px] bg-amber-50 text-amber-900 px-2.5 py-1 rounded-lg mt-1 ml-6 border border-amber-200 font-medium">
                      {it.specialInstructions}
                    </p>
                  )}
                </div>
              ))}
            </div>

            {order.specialInstructions && (
              <div className="p-2.5 rounded-xl bg-[#722f37]/8 border border-[#722f37]/25 text-xs text-[#722f37] font-semibold">
                Chef Note: {order.specialInstructions}
              </div>
            )}
          </div>
        </div>

        {/* Ticket Footer & Action */}
        <div className={`${compact ? 'px-3 pb-3' : 'px-4 pb-4'} pt-2 border-t border-[#b7a89a]/25 space-y-2.5`}>
          <div className="flex items-center justify-between text-xs text-[#5c4b43]">
            <span className="font-semibold text-[#35251E]">{formatINR(order.totalAmountINR)}</span>
            <StatusBadge status={order.status} />
          </div>

          {stageMeta.nextStatus ? (
            <button
              disabled={updatingId === order._id}
              onClick={() => handleAdvanceStatus(order._id, stageMeta.nextStatus)}
              className="w-full py-2.5 rounded-xl bg-[#722f37] hover:bg-[#592128] active:scale-[0.99] text-[#e8dcc6] text-xs font-semibold flex items-center justify-center gap-1.5 transition disabled:opacity-50 shadow-sm"
            >
              <FiCheck className="w-3.5 h-3.5" />
              {updatingId === order._id ? 'Updating...' : stageMeta.actionLabel}
            </button>
          ) : order.status === 'ready' ? (
            <div className="w-full py-2.5 px-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold flex items-center justify-center gap-1.5">
              <FiTruck className="w-3.5 h-3.5 shrink-0" />
              <span>Handed to Waiter • Pending Delivery</span>
            </div>
          ) : (
            <button
              type="button"
              disabled={deletingId === order._id}
              onClick={() => handleDeleteCompletedOrder(order)}
              className="w-full py-2.5 rounded-xl bg-red-50 hover:bg-red-100 active:scale-[0.99] text-red-700 border border-red-200 text-xs font-semibold flex items-center justify-center gap-1.5 transition disabled:opacity-50"
            >
              <FiTrash2 className="w-3.5 h-3.5" />
              {deletingId === order._id ? 'Deleting...' : 'Delete Completed Order'}
            </button>
          )}
        </div>
      </motion.div>
    );
  };

  const kdsNavItems = [
    { id: 'active', label: 'All Active Queue', icon: FiZap, badge: stageCounts.active },
    { id: 'new', label: 'New Orders', icon: FiClock, badge: stageCounts.new },
    { id: 'accepted', label: 'Accepted', icon: FiCheck, badge: stageCounts.accepted },
    { id: 'preparing', label: 'Preparing', icon: FiCoffee, badge: stageCounts.preparing },
    { id: 'ready', label: 'Ready to Serve', icon: FiGrid, badge: stageCounts.ready },
    { id: 'completed', label: 'Completed Orders', icon: FiColumns, badge: stageCounts.completed },
  ];

  const handleKdsSidebarSelect = (stageId) => {
    setStageFilter(stageId);
    if (viewMode === 'board') setViewMode('grid');
  };

  return (
    <DashboardLayout
      title="Kitchen Display System (KDS)"
      subtitle="Real-time order orchestration synchronized across tables & waiters"
      navItems={kdsNavItems}
      activeTab={stageFilter}
      onTabChange={handleKdsSidebarSelect}
      notificationTrigger={notifTick}
    >
      {/* Top KDS Toolbar */}
      <div className="bg-[#fbf8f2] border border-[#b7a89a]/50 rounded-2xl p-3.5 sm:p-4 mb-5 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          {/* Search + Active Count */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 flex-1">
            <div className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-[#e8dcc6]/70 text-xs font-semibold text-[#35251E] shrink-0">
              <FiZap className="w-4 h-4 text-[#722f37]" />
              <span>
                Active Tickets: <strong className="text-[#722f37]">{stageCounts.active}</strong>
              </span>
            </div>

            <div className="relative flex-1 max-w-sm">
              <FiSearch className="w-4 h-4 text-[#8d7d6f] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter by table #, order #, dish..."
                className="w-full pl-9 pr-8 py-2 rounded-xl bg-white border border-[#b7a89a]/60 text-xs focus:outline-none focus:border-[#722f37]"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#8d7d6f]"
                >
                  <FiX className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* View Mode Switcher + Sync */}
          <div className="flex items-center gap-2 self-start lg:self-auto">
            <div className="inline-flex p-1 rounded-xl bg-[#e8dcc6]/80 border border-[#b7a89a]/50">
              <button
                onClick={() => setViewMode('grid')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition ${
                  viewMode === 'grid'
                    ? 'bg-[#722f37] text-[#e8dcc6] shadow-sm'
                    : 'text-[#5c4b43] hover:text-[#35251E]'
                }`}
              >
                <FiGrid className="w-3.5 h-3.5" />
                <span>Ticket Grid</span>
              </button>
              <button
                onClick={() => setViewMode('board')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition ${
                  viewMode === 'board'
                    ? 'bg-[#722f37] text-[#e8dcc6] shadow-sm'
                    : 'text-[#5c4b43] hover:text-[#35251E]'
                }`}
              >
                <FiColumns className="w-3.5 h-3.5" />
                <span>5-Col Board</span>
              </button>
            </div>

            {stageCounts.completed > 0 && (
              <button
                type="button"
                onClick={() => setConfirmClearModal(true)}
                className="px-3.5 py-2 rounded-xl bg-red-50 hover:bg-red-100 border border-red-200 text-xs font-semibold text-red-700 inline-flex items-center gap-1.5 transition"
              >
                <FiTrash2 className="w-3.5 h-3.5" />
                <span>Clear Completed ({stageCounts.completed})</span>
              </button>
            )}

            <button
              onClick={loadOrders}
              className="px-3.5 py-2 rounded-xl bg-white border border-[#b7a89a]/60 text-xs font-semibold text-[#722f37] hover:bg-[#e8dcc6] inline-flex items-center gap-1.5"
            >
              <FiRefreshCw className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sync</span>
            </button>
          </div>
        </div>

        {/* Stage Filter Pills (Shown in Grid View) */}
        {viewMode === 'grid' && (
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pt-1">
            {[
              { key: 'active', label: 'All Active', count: stageCounts.active },
              { key: 'new', label: 'New Orders', count: stageCounts.new },
              { key: 'accepted', label: 'Accepted', count: stageCounts.accepted },
              { key: 'preparing', label: 'Preparing', count: stageCounts.preparing },
              { key: 'ready', label: 'Ready to Serve', count: stageCounts.ready },
              { key: 'completed', label: 'Completed', count: stageCounts.completed },
            ].map((pill) => (
              <button
                key={pill.key}
                onClick={() => setStageFilter(pill.key)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap border transition inline-flex items-center gap-1.5 ${
                  stageFilter === pill.key
                    ? 'bg-[#722f37] text-[#e8dcc6] border-[#722f37]'
                    : 'bg-white text-[#35251E] border-[#b7a89a]/50 hover:border-[#722f37]'
                }`}
              >
                <span>{pill.label}</span>
                <span
                  className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                    stageFilter === pill.key
                      ? 'bg-[#D5A64A] text-[#35251E]'
                      : 'bg-[#e8dcc6] text-[#722f37]'
                  }`}
                >
                  {pill.count}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      {loading ? (
        <DashboardSkeleton />
      ) : viewMode === 'grid' ? (
        /* TICKET GRID VIEW (Clean spacious cards across Mobile, Tablet, Laptop & Big Screens) */
        gridOrders.length === 0 ? (
          <div className="bg-[#fbf8f2] border border-dashed border-[#b7a89a] rounded-2xl p-12 text-center">
            <FiCoffee className="w-8 h-8 text-[#8d7d6f] mx-auto mb-2" />
            <p className="font-serif text-lg font-bold text-[#722f37]">No tickets in this stage</p>
            <p className="text-xs text-[#5c4b43] mt-1">
              Incoming QR orders will chime and appear here automatically.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 gap-4 items-stretch">
            <AnimatePresence>
              {gridOrders.map((order) => renderTicketCard(order))}
            </AnimatePresence>
          </div>
        )
      ) : (
        /* 5-COLUMN KANBAN BOARD VIEW (Horizontally scrollable on smaller screens, full 5-col on 2xl) */
        <div className="flex 2xl:grid 2xl:grid-cols-5 gap-4 overflow-x-auto pb-4 items-start">
          {KDS_COLUMNS.map((col) => {
            const colOrders = getColumnOrders(col.key);
            return (
              <div
                key={col.key}
                className={`min-w-[275px] flex-1 2xl:min-w-0 bg-[#fbf8f2] border border-[#b7a89a]/50 border-t-4 ${col.accent} rounded-2xl p-3.5 min-h-[460px] flex flex-col`}
              >
                <div className="flex items-center justify-between mb-3 pb-2 border-b border-[#b7a89a]/30 gap-2">
                  <h3 className="font-serif font-bold text-base text-[#35251E]">{col.title}</h3>
                  <div className="flex items-center gap-1.5">
                    {col.key === 'completed' && colOrders.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setConfirmClearModal(true)}
                        title="Delete all completed orders from KDS"
                        className="px-2 py-1 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 text-[10px] font-bold inline-flex items-center gap-1"
                      >
                        <FiTrash2 className="w-3 h-3" />
                        Clear
                      </button>
                    )}
                    <span className="px-2 py-0.5 rounded-full bg-[#e8dcc6] text-[#722f37] text-xs font-bold">
                      {colOrders.length}
                    </span>
                  </div>
                </div>

                <div className="space-y-3 flex-1">
                  <AnimatePresence>
                    {colOrders.length === 0 ? (
                      <div className="py-10 text-center text-xs text-[#8d7d6f]">
                        <FiCoffee className="w-6 h-6 mx-auto mb-1.5 opacity-50" />
                        No {col.title.toLowerCase()}
                      </div>
                    ) : (
                      colOrders.map((order) => renderTicketCard(order, { compact: true }))
                    )}
                  </AnimatePresence>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Confirm Clear All Completed Orders Modal */}
      <Modal
        isOpen={confirmClearModal}
        onClose={() => setConfirmClearModal(false)}
        title="Delete All Completed Orders?"
        subtitle={`This removes ${stageCounts.completed} completed ticket(s) from the Kitchen Display while preserving restaurant billing and analytics records.`}
      >
        <div className="flex gap-2.5 pt-2">
          <button
            type="button"
            onClick={() => setConfirmClearModal(false)}
            className="flex-1 py-2.5 rounded-xl border border-[#b7a89a]/70 text-[#35251E] text-xs font-semibold hover:bg-[#e8dcc6]/40"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={clearingCompleted}
            onClick={handleClearAllCompleted}
            className="flex-1 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
          >
            <FiTrash2 className="w-3.5 h-3.5" />
            {clearingCompleted ? 'Deleting...' : `Delete All (${stageCounts.completed})`}
          </button>
        </div>
      </Modal>
    </DashboardLayout>
  );
}
