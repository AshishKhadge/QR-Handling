import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  FiChevronLeft,
  FiChevronRight,
  FiGrid,
  FiLogOut,
  FiMenu,
  FiX,
} from 'react-icons/fi';
import { useAuth } from '../context/AuthContext';
import BrandLogo from '../components/common/BrandLogo';
import NotificationBell from '../components/common/NotificationBell';
import { ROLE_LABELS } from '../utils/format';

export default function DashboardLayout({
  title,
  subtitle = '',
  children,
  navItems = null,
  activeTab = null,
  onTabChange = null,
  notificationTrigger = 0,
}) {
  const { user, restaurant, logout } = useAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  return (
    <div className="min-h-screen bg-[#e8dcc6]/35 flex text-[#35251E] overflow-x-clip">
      {/* Mobile Sidebar Backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-[#35251E]/50 z-40 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Fixed Mobile / Sticky Desktop Sidebar */}
      <aside
        className={`fixed lg:sticky top-0 left-0 z-50 h-screen shrink-0 bg-[#722f37] text-[#e8dcc6] flex flex-col justify-between transition-all duration-300 shadow-wine ${
          collapsed ? 'w-72 lg:w-20' : 'w-72'
        } ${sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}`}
      >
        {/* Top Brand + Collapse Control */}
        <div className={`px-4 pt-5 pb-3 flex items-center ${collapsed ? 'lg:justify-center justify-between' : 'justify-between'} border-b border-[#b7a89a]/15`}>
          {collapsed ? (
            <Link
              to="/"
              className="hidden lg:flex w-10 h-10 rounded-xl bg-[#e8dcc6] text-[#722f37] font-serif font-bold text-lg items-center justify-center shadow"
              title="TABLEFLOW"
            >
              T
            </Link>
          ) : null}
          <div className={collapsed ? 'lg:hidden' : ''}>
            <BrandLogo dark size="sm" />
          </div>

          <button
            onClick={() => setSidebarOpen(false)}
            className="lg:hidden p-1.5 rounded-lg text-[#e8dcc6]/80 hover:bg-white/10"
            aria-label="Close sidebar"
          >
            <FiX className="w-5 h-5" />
          </button>

          <button
            onClick={() => setCollapsed((c) => !c)}
            className="hidden lg:flex p-1.5 rounded-lg text-[#e8dcc6]/80 hover:bg-white/10 hover:text-white transition"
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {collapsed ? <FiChevronRight className="w-4 h-4" /> : <FiChevronLeft className="w-4 h-4" />}
          </button>
        </div>

        {/* Scrollable Navigation Area */}
        <div className="flex-1 min-h-0 overflow-y-auto px-3.5 py-4 space-y-5">
          {restaurant && !collapsed && (
            <div className="p-3.5 rounded-2xl bg-[#592128]/90 border border-[#b7a89a]/25">
              <p className="text-[10px] uppercase tracking-[0.2em] text-[#b7a89a] font-semibold">
                Active Restaurant
              </p>
              <p className="font-serif font-bold text-base text-[#FFF4DF] mt-0.5 truncate">
                {restaurant.name}
              </p>
              <div className="flex items-center justify-between mt-2 text-[11px] text-[#e8dcc6]/80">
                <span className="truncate">/{restaurant.slug}</span>
                <Link
                  to={`/restaurant/${restaurant.slug}/table/1`}
                  target="_blank"
                  className="text-[#D5A64A] hover:underline font-medium shrink-0"
                >
                  Test QR →
                </Link>
              </div>
            </div>
          )}

          {/* Optional in-dashboard tabs (used by Owner/SuperAdmin consoles) */}
          {navItems && navItems.length > 0 && (
            <div>
              {!collapsed && (
                <p className="px-3 text-[10px] uppercase tracking-[0.2em] text-[#b7a89a] font-semibold mb-2">
                  Workspace
                </p>
              )}
              <nav className="space-y-1">
                {navItems.map((item) => {
                  const Icon = item.icon || FiGrid;
                  const isActive = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      title={collapsed ? item.label : undefined}
                      onClick={() => {
                        onTabChange?.(item.id);
                        setSidebarOpen(false);
                      }}
                      className={`w-full flex items-center ${
                        collapsed ? 'lg:justify-center lg:px-2 px-3.5' : 'px-3.5'
                      } gap-3 py-2.5 rounded-xl text-sm font-medium transition-all ${
                        isActive
                          ? 'bg-[#e8dcc6] text-[#722f37] shadow-sm font-semibold'
                          : 'text-[#e8dcc6]/85 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      {!collapsed && <span className="truncate text-left flex-1">{item.label}</span>}
                      {!collapsed && item.badge > 0 && (
                        <span className="ml-auto shrink-0 px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#D5A64A] text-[#35251E]">
                          {item.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </nav>
            </div>
          )}
        </div>

        {/* User Footer (Pinned at bottom) */}
        <div className="p-3.5 border-t border-[#b7a89a]/20 bg-[#592128]/55 shrink-0">
          <div className={`flex items-center ${collapsed ? 'lg:justify-center' : 'gap-3'}`}>
            <div
              className="w-9 h-9 rounded-full bg-[#e8dcc6] text-[#722f37] font-serif font-bold flex items-center justify-center shrink-0"
              title={user?.name}
            >
              {user?.name?.charAt(0)?.toUpperCase() || 'T'}
            </div>
            {!collapsed && (
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[#FFF4DF] truncate">{user?.name}</p>
                <p className="text-[11px] text-[#b7a89a] truncate">
                  {ROLE_LABELS[user?.role] || user?.role}
                </p>
              </div>
            )}
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-20 bg-[#fbf8f2]/92 backdrop-blur-md border-b border-[#b7a89a]/35 px-4 sm:px-6 lg:px-8 py-3.5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-2 rounded-xl border border-[#b7a89a]/50 bg-white text-[#722f37] shrink-0"
              aria-label="Open menu"
            >
              <FiMenu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="font-serif text-lg sm:text-2xl font-bold text-[#722f37] truncate">
                {title}
              </h1>
              {subtitle && <p className="text-xs sm:text-sm text-[#5c4b43] truncate">{subtitle}</p>}
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <div className="hidden md:flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#e8dcc6]/70 border border-[#b7a89a]/40 text-xs font-medium text-[#35251E]">
              <span className="w-2 h-2 rounded-full bg-emerald-600 animate-pulse" />
              Live Sync
            </div>
            {user?.role !== 'super_admin' && <NotificationBell refreshTrigger={notificationTrigger} />}
            <button
              type="button"
              onClick={handleLogout}
              title="Logout"
              aria-label="Logout"
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3.5 py-2 rounded-xl bg-[#722f37] hover:bg-[#592128] text-[#e8dcc6] text-xs font-semibold shadow-sm transition shrink-0"
            >
              <FiLogOut className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">Logout</span>
            </button>
          </div>
        </header>

        <motion.main
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22 }}
          className="flex-1 p-3.5 sm:p-6 lg:p-8 max-w-[1800px] w-full mx-auto min-w-0"
        >
          {children}
        </motion.main>
      </div>
    </div>
  );
}
