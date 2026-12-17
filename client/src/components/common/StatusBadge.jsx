import React from 'react';

const STATUS_STYLES = {
  // Orders
  new: 'bg-[#722f37]/12 text-[#722f37] border-[#722f37]/30',
  accepted: 'bg-amber-100 text-amber-900 border-amber-300',
  preparing: 'bg-orange-100 text-orange-900 border-orange-300',
  ready: 'bg-emerald-100 text-emerald-900 border-emerald-300',
  served: 'bg-teal-100 text-teal-900 border-teal-300',
  completed: 'bg-[#e8dcc6] text-[#35251E] border-[#b7a89a]',
  cancelled: 'bg-red-100 text-red-800 border-red-300',
  // Service requests
  pending: 'bg-amber-100 text-amber-900 border-amber-300',
  in_progress: 'bg-sky-100 text-sky-900 border-sky-300',
  escalated: 'bg-red-600 text-white border-red-700 animate-pulse',
  rejected: 'bg-stone-200 text-stone-700 border-stone-300',
  // Tables & subscriptions
  available: 'bg-emerald-100 text-emerald-900 border-emerald-300',
  occupied: 'bg-[#722f37] text-[#e8dcc6] border-[#592128]',
  reserved: 'bg-[#D5A64A]/25 text-[#35251E] border-[#D5A64A]/60',
  cleaning: 'bg-[#b7a89a]/35 text-[#35251E] border-[#b7a89a]',
  active: 'bg-emerald-100 text-emerald-900 border-emerald-300',
  trial: 'bg-[#D5A64A]/25 text-[#35251E] border-[#D5A64A]',
  suspended: 'bg-red-100 text-red-800 border-red-300',
  paid: 'bg-emerald-100 text-emerald-900 border-emerald-300',
};

export default function StatusBadge({ status, className = '' }) {
  const key = String(status || '').toLowerCase();
  const label =
    key === 'served'
      ? 'Delivered'
      : key.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  const style = STATUS_STYLES[key] || 'bg-[#e8dcc6] text-[#35251E] border-[#b7a89a]';

  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold tracking-wide border ${style} ${className}`}
    >
      {label}
    </span>
  );
}
