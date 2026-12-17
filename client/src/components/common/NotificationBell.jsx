import React, { useEffect, useState } from 'react';
import { FiBell, FiCheck, FiVolume2, FiVolumeX } from 'react-icons/fi';
import { AnimatePresence, motion } from 'framer-motion';
import api from '../../services/api';
import { isRealtimeSocketEnabled } from '../../services/socket';
import { formatTimeAgo } from '../../utils/format';
import { initAudioUnlockListeners, stopContinuousAlarm, unlockAudio } from '../../utils/sound';

export default function NotificationBell({ refreshTrigger = 0 }) {
  const [open, setOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [soundEnabled, setSoundEnabled] = useState(
    () => localStorage.getItem('tableflow_sound') !== 'false'
  );

  const loadNotifications = async () => {
    try {
      const { data } = await api.get('/notifications');
      setNotifications(data.notifications || []);
      setUnreadCount(data.unreadCount || 0);
    } catch {
      // super_admin without tenant scope may not have tenant notifications
    }
  };

  useEffect(() => {
    initAudioUnlockListeners();
    loadNotifications();
    const poll =
      !isRealtimeSocketEnabled() &&
      setInterval(() => {
        if (document.visibilityState === 'visible') loadNotifications();
      }, 5000);
    return () => {
      if (poll) clearInterval(poll);
    };
  }, [refreshTrigger]);

  const toggleSound = () => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    localStorage.setItem('tableflow_sound', String(next));
    if (next) unlockAudio();
    else stopContinuousAlarm();
  };

  const markRead = async (id) => {
    try {
      await api.patch(`/notifications/${id}/read`);
      setNotifications((prev) => prev.map((n) => (n._id === id ? { ...n, isRead: true } : n)));
      setUnreadCount((c) => Math.max(0, c - 1));
    } catch {
      // ignore
    }
  };

  const markAllRead = async () => {
    try {
      await api.patch('/notifications/read-all');
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
      setUnreadCount(0);
    } catch {
      // ignore
    }
  };

  return (
    <div className="flex items-center gap-2 relative">
      <button
        onClick={toggleSound}
        className="p-2 rounded-xl border border-[#b7a89a]/50 bg-[#fbf8f2] text-[#35251E] hover:border-[#722f37] hover:text-[#722f37] transition"
        title={soundEnabled ? 'Mute alert sounds' : 'Enable alert sounds'}
      >
        {soundEnabled ? <FiVolume2 className="w-4 h-4" /> : <FiVolumeX className="w-4 h-4 text-[#8d7d6f]" />}
      </button>

      <button
        onClick={() => {
          setOpen((v) => !v);
          if (!open) loadNotifications();
        }}
        className="relative p-2 rounded-xl border border-[#b7a89a]/50 bg-[#fbf8f2] text-[#35251E] hover:border-[#722f37] hover:text-[#722f37] transition"
        aria-label="Notifications"
      >
        <FiBell className="w-4 h-4" />
        {unreadCount > 0 && (
          <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#722f37] text-[#e8dcc6] text-[10px] font-bold flex items-center justify-center shadow">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      <AnimatePresence>
        {open && (
          <>
            <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
            <motion.div
              initial={{ opacity: 0, y: 8, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.97 }}
              className="absolute right-0 top-12 z-40 w-80 sm:w-96 bg-[#fbf8f2] border border-[#b7a89a]/70 rounded-2xl shadow-editorial overflow-hidden"
            >
              <div className="px-4 py-3 bg-[#e8dcc6]/70 border-b border-[#b7a89a]/40 flex items-center justify-between">
                <div>
                  <h4 className="font-serif font-bold text-[#722f37] text-sm">Live Notifications</h4>
                  <p className="text-[11px] text-[#5c4b43]">{unreadCount} unread alerts</p>
                </div>
                {unreadCount > 0 && (
                  <button
                    onClick={markAllRead}
                    className="text-xs font-semibold text-[#722f37] hover:underline inline-flex items-center gap-1"
                  >
                    <FiCheck className="w-3.5 h-3.5" /> Mark all read
                  </button>
                )}
              </div>

              <div className="max-h-80 overflow-y-auto divide-y divide-[#b7a89a]/25">
                {notifications.length === 0 ? (
                  <div className="p-6 text-center text-xs text-[#5c4b43]">
                    No notifications yet. Real-time kitchen & table alerts appear here.
                  </div>
                ) : (
                  notifications.map((n) => (
                    <div
                      key={n._id}
                      onClick={() => !n.isRead && markRead(n._id)}
                      className={`px-4 py-3 cursor-pointer transition hover:bg-[#e8dcc6]/35 ${
                        !n.isRead ? 'bg-[#722f37]/5 border-l-2 border-l-[#722f37]' : ''
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-xs font-semibold text-[#35251E]">{n.title}</p>
                        <span className="text-[10px] text-[#8d7d6f] whitespace-nowrap">
                          {formatTimeAgo(n.createdAt)}
                        </span>
                      </div>
                      <p className="text-xs text-[#5c4b43] mt-0.5 leading-snug">{n.message}</p>
                    </div>
                  ))
                )}
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}
