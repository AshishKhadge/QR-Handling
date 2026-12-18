import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  FiCalendar,
  FiCheckCircle,
  FiChevronLeft,
  FiChevronRight,
  FiClock,
  FiDownload,
  FiRefreshCw,
  FiShield,
  FiUsers,
} from 'react-icons/fi';
import api from '../../services/api';
import { useToast } from '../../context/ToastContext';

const formatRemaining6h = (expiresAt, nowTick) => {
  if (!expiresAt) return 'Expired';
  const diff = new Date(expiresAt).getTime() - nowTick;
  if (diff <= 0) return 'Expired';
  const h = Math.floor(diff / 3600000);
  const m = Math.floor((diff % 3600000) / 60000);
  return `${h}h ${m}m left`;
};

const toIsoDate = (d) => {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

const getCurrentIstMonthKey = () => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(new Date());
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${map.year}-${map.month}`;
};

const shiftMonthKey = (monthKey, delta) => {
  const [y, m] = String(monthKey || getCurrentIstMonthKey())
    .split('-')
    .map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
};

export default function WaiterAttendanceReport({ refreshTrigger = 0 }) {
  const { addToast } = useToast();
  const [loading, setLoading] = useState(true);
  const [selectedMonth, setSelectedMonth] = useState(() => getCurrentIstMonthKey());
  const [selectedWaiterId, setSelectedWaiterId] = useState('all');
  const [selectedDayInfo, setSelectedDayInfo] = useState(null);
  const [nowTick, setNowTick] = useState(Date.now());

  const [report, setReport] = useState({
    summary: {
      totalWaiters: 0,
      presentNow: 0,
      absentOrExpired: 0,
      totalCheckIns: 0,
      todayCheckIns: 0,
    },
    monthlySheet: {
      month: getCurrentIstMonthKey(),
      monthLabel: '',
      daysInMonth: 30,
      todayDateKey: toIsoDate(new Date()),
      waiters: [],
    },
    waiterSummaries: [],
    logs: [],
  });

  const loadReport = async () => {
    try {
      setLoading(true);
      const params = { month: selectedMonth };
      if (selectedWaiterId !== 'all') params.waiterId = selectedWaiterId;

      const { data } = await api.get('/service-requests/attendance/report', { params });
      setReport({
        summary: data.summary || {
          totalWaiters: 0,
          presentNow: 0,
          absentOrExpired: 0,
          totalCheckIns: 0,
          todayCheckIns: 0,
        },
        monthlySheet: data.monthlySheet || {
          month: selectedMonth,
          monthLabel: selectedMonth,
          daysInMonth: 30,
          todayDateKey: toIsoDate(new Date()),
          waiters: [],
        },
        waiterSummaries: data.waiterSummaries || [],
        logs: data.logs || [],
      });
    } catch (err) {
      addToast({
        title: 'Could not load attendance report',
        message: err.response?.data?.message || 'Try again.',
        type: 'error',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadReport();
  }, [selectedWaiterId, selectedMonth, refreshTrigger]);

  useEffect(() => {
    const t = setInterval(() => setNowTick(Date.now()), 30000);
    return () => clearInterval(t);
  }, []);

  const handleExportMonthlyCsv = () => {
    const daysCount = report.monthlySheet?.daysInMonth || 30;
    const dayHeaders = Array.from({ length: daysCount }, (_, i) => `Day ${i + 1}`);
    const rows = [
      ['Waiter Name', 'Email', 'Shift', ...dayHeaders, 'Present Days', 'Absent Days', 'Attendance %'],
      ...(report.monthlySheet?.waiters || []).map((w) => [
        w.name,
        w.email,
        w.shift,
        ...w.days.map((d) => (d.state === 'present' ? 'P' : d.state === 'absent' ? 'A' : '-')),
        w.presentDaysCount,
        w.absentDaysCount,
        `${w.attendancePercent}%`,
      ]),
    ];

    const csv = rows
      .map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `waiter-attendance-sheet-${selectedMonth}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      {/* Filter & Export Header */}
      <div className="bg-[#fbf8f2] border border-[#b7a89a]/50 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-serif text-lg sm:text-xl font-bold text-[#722f37] flex items-center gap-2">
              <FiCalendar className="w-5 h-5" />
              Waiter Attendance Sheet & 24h Log
            </h3>
            <p className="text-xs text-[#5c4b43]">
              Monthly 30/31-day attendance sheet (Green = Present, Red = Absent). Recent check-in logs clear automatically after 24 hours.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={loadReport}
              className="px-3 py-2 rounded-xl bg-white border border-[#b7a89a]/60 text-xs font-semibold text-[#722f37] hover:bg-[#e8dcc6]/50 inline-flex items-center gap-1.5"
            >
              <FiRefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={handleExportMonthlyCsv}
              disabled={!report.monthlySheet?.waiters?.length}
              className="px-3.5 py-2 rounded-xl bg-[#722f37] hover:bg-[#592128] text-[#e8dcc6] text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <FiDownload className="w-3.5 h-3.5" />
              Export Sheet CSV
            </button>
          </div>
        </div>

        {/* Filter Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
          <div>
            <label className="font-semibold text-[#5c4b43] block mb-1">Filter Waiter</label>
            <select
              value={selectedWaiterId}
              onChange={(e) => setSelectedWaiterId(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-white border border-[#b7a89a]/60 font-medium"
            >
              <option value="all">All Waiters</option>
              {report.waiterSummaries.map((w) => (
                <option key={w.waiterId} value={w.waiterId}>
                  {w.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="font-semibold text-[#5c4b43] block mb-1">Select Month</label>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setSelectedMonth((m) => shiftMonthKey(m, -1))}
                className="p-2 rounded-xl bg-white border border-[#b7a89a]/60 hover:border-[#722f37] text-[#722f37]"
                aria-label="Previous month"
              >
                <FiChevronLeft className="w-4 h-4" />
              </button>
              <input
                type="month"
                value={selectedMonth}
                onChange={(e) => e.target.value && setSelectedMonth(e.target.value)}
                className="flex-1 px-3 py-2 rounded-xl bg-white border border-[#b7a89a]/60 font-semibold text-[#35251E]"
              />
              <button
                type="button"
                onClick={() => setSelectedMonth((m) => shiftMonthKey(m, 1))}
                className="p-2 rounded-xl bg-white border border-[#b7a89a]/60 hover:border-[#722f37] text-[#722f37]"
                aria-label="Next month"
              >
                <FiChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="flex items-end">
            <button
              type="button"
              onClick={() => setSelectedMonth(getCurrentIstMonthKey())}
              className="w-full py-2 px-3 rounded-xl bg-[#e8dcc6]/70 border border-[#b7a89a]/60 hover:bg-[#e8dcc6] font-semibold text-[#722f37]"
            >
              Jump to Current Month
            </button>
          </div>
        </div>

        {/* KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[
            {
              label: 'Total Waiters',
              value: report.summary.totalWaiters,
              icon: FiUsers,
              tone: 'bg-white border-[#b7a89a]/40 text-[#722f37]',
            },
            {
              label: 'Present Now (6h)',
              value: report.summary.presentNow,
              icon: FiCheckCircle,
              tone: 'bg-emerald-50 border-emerald-200 text-emerald-800',
            },
            {
              label: 'Check-Ins Today',
              value: report.summary.todayCheckIns,
              icon: FiClock,
              tone: 'bg-[#FFF4DF] border-[#D5A64A]/60 text-[#8a6116]',
            },
            {
              label: 'Recent Logs (24h)',
              value: report.logs.length,
              icon: FiShield,
              tone: 'bg-white border-[#b7a89a]/40 text-[#35251E]',
            },
          ].map((kpi) => {
            const Icon = kpi.icon;
            return (
              <motion.div
                key={kpi.label}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                className={`p-3.5 rounded-2xl border ${kpi.tone}`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold opacity-80">{kpi.label}</span>
                  <Icon className="w-4 h-4 opacity-80" />
                </div>
                <p className="font-serif text-2xl font-bold mt-1">{kpi.value}</p>
              </motion.div>
            );
          })}
        </div>
      </div>

      {/* Monthly 30/31-Day Waiter Attendance Sheet */}
      <div className="bg-[#fbf8f2] border border-[#b7a89a]/50 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h4 className="font-serif text-base sm:text-lg font-bold text-[#722f37]">
              {report.monthlySheet?.monthLabel || selectedMonth} Attendance Sheet (
              {report.monthlySheet?.daysInMonth || 30} Days)
            </h4>
            <p className="text-[11px] text-[#5c4b43]">
              Tap or hover any day box to inspect check-in time & status.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold">
            <span className="inline-flex items-center gap-1.5 text-emerald-800">
              <span className="w-3.5 h-3.5 rounded bg-emerald-600 inline-block border border-emerald-700" />
              Present
            </span>
            <span className="inline-flex items-center gap-1.5 text-red-700">
              <span className="w-3.5 h-3.5 rounded bg-red-600 inline-block border border-red-700" />
              Absent
            </span>
            <span className="inline-flex items-center gap-1.5 text-stone-500">
              <span className="w-3.5 h-3.5 rounded bg-stone-100 inline-block border border-stone-300" />
              Upcoming
            </span>
          </div>
        </div>

        {selectedDayInfo && (
          <div className="p-3 rounded-xl bg-white border border-[#D5A64A] flex flex-wrap items-center justify-between gap-2 text-xs">
            <div>
              <span className="font-bold text-[#722f37]">{selectedDayInfo.waiterName}</span> •{' '}
              <span className="font-mono font-semibold">{selectedDayInfo.dateKey}</span>:{' '}
              <span
                className={`font-bold uppercase ${
                  selectedDayInfo.state === 'present'
                    ? 'text-emerald-700'
                    : selectedDayInfo.state === 'absent'
                    ? 'text-red-600'
                    : 'text-stone-500'
                }`}
              >
                {selectedDayInfo.state}
              </span>
              {selectedDayInfo.firstMarkedAt && (
                <span className="text-[#5c4b43]">
                  {' '}
                  • First verified at{' '}
                  {new Date(selectedDayInfo.firstMarkedAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}{' '}
                  ({selectedDayInfo.checkInCount} check-in{selectedDayInfo.checkInCount > 1 ? 's' : ''})
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setSelectedDayInfo(null)}
              className="text-[11px] font-semibold text-[#722f37] hover:underline"
            >
              Close
            </button>
          </div>
        )}

        <div className="space-y-3">
          {(report.monthlySheet?.waiters || []).map((waiterRow) => (
            <div
              key={waiterRow.waiterId}
              className="bg-white border border-[#b7a89a]/45 rounded-2xl p-4 space-y-3 shadow-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#b7a89a]/25">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h5 className="font-serif font-bold text-base text-[#35251E]">
                      {waiterRow.name}
                    </h5>
                    <span className="px-2 py-0.5 rounded-full bg-[#e8dcc6]/70 text-[#722f37] text-[10px] font-bold">
                      {waiterRow.shift}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                        waiterRow.currentlyPresent
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-red-100 text-red-700'
                      }`}
                    >
                      {waiterRow.currentlyPresent ? 'On Shift (6h)' : 'Not Checked In'}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#5c4b43] mt-0.5">{waiterRow.email}</p>
                </div>

                <div className="flex items-center gap-2 text-xs">
                  <span className="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold">
                    {waiterRow.presentDaysCount} Present
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-red-50 border border-red-200 text-red-700 font-bold">
                    {waiterRow.absentDaysCount} Absent
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-[#FFF4DF] border border-[#D5A64A]/60 text-[#722f37] font-bold">
                    {waiterRow.attendancePercent}%
                  </span>
                </div>
              </div>

              {/* 30/31 Day Boxes */}
              <div className="flex flex-wrap gap-1.5">
                {waiterRow.days.map((cell) => {
                  const boxClass =
                    cell.state === 'present'
                      ? 'bg-emerald-600 text-white border-emerald-700 hover:bg-emerald-700'
                      : cell.state === 'absent'
                      ? 'bg-red-600 text-white border-red-700 hover:bg-red-700'
                      : 'bg-stone-100 text-stone-400 border-stone-200 hover:bg-stone-200';
                  const isToday = cell.dateKey === report.monthlySheet?.todayDateKey;

                  return (
                    <button
                      key={cell.dateKey}
                      type="button"
                      onClick={() =>
                        setSelectedDayInfo({
                          ...cell,
                          waiterName: waiterRow.name,
                        })
                      }
                      title={`${waiterRow.name} • ${cell.dateKey} • ${cell.state.toUpperCase()}`}
                      className={`w-9 h-9 sm:w-10 sm:h-10 rounded-xl border flex flex-col items-center justify-center text-[11px] font-bold transition shadow-xs ${boxClass} ${
                        isToday ? 'ring-2 ring-[#D5A64A] ring-offset-1' : ''
                      }`}
                    >
                      <span className="leading-none">{String(cell.day).padStart(2, '0')}</span>
                      <span className="text-[8px] uppercase leading-none mt-0.5 opacity-90">
                        {cell.state === 'present' ? 'P' : cell.state === 'absent' ? 'A' : '·'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}

          {(!report.monthlySheet?.waiters || report.monthlySheet.waiters.length === 0) && (
            <div className="bg-white border border-[#b7a89a]/40 rounded-2xl p-6 text-center text-xs text-[#5c4b43]">
              No waiters found for this restaurant.
            </div>
          )}
        </div>
      </div>

      {/* Recent Waiter Attendance Log (Auto-Cleared After 24 Hours) */}
      <div className="bg-[#fbf8f2] border border-[#b7a89a]/50 rounded-2xl p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="font-serif text-base sm:text-lg font-bold text-[#722f37]">
              Recent Waiter Attendance Log ({report.logs.length})
            </h4>
            <p className="text-[11px] text-[#5c4b43]">
              Shows OTP verifications from the last 24 hours. Entries older than 24 hours are automatically cleared while monthly attendance boxes remain saved.
            </p>
          </div>
          <span className="px-3 py-1 rounded-full bg-amber-100 text-amber-900 text-[10px] font-bold uppercase">
            Auto-Clears After 24 Hrs
          </span>
        </div>

        <div className="overflow-x-auto rounded-xl border border-[#b7a89a]/40 bg-white">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#e8dcc6]/70 text-[#722f37] uppercase">
              <tr>
                <th className="px-4 py-3">Waiter</th>
                <th className="px-4 py-3">OTP Verified</th>
                <th className="px-4 py-3">Marked At</th>
                <th className="px-4 py-3">Valid Until (6 Hrs)</th>
                <th className="px-4 py-3">Session Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#b7a89a]/30">
              {report.logs.map((log) => {
                const active = new Date(log.expiresAt).getTime() > nowTick;
                return (
                  <tr key={log._id}>
                    <td className="px-4 py-3">
                      <p className="font-bold text-[#35251E]">{log.waiterName}</p>
                      <p className="text-[11px] text-[#5c4b43]">{log.waiterEmail}</p>
                    </td>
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
                        {active ? `Active • ${formatRemaining6h(log.expiresAt, nowTick)}` : 'Expired'}
                      </span>
                    </td>
                  </tr>
                );
              })}
              {report.logs.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-[#5c4b43]">
                    No recent waiter attendance check-ins in the last 24 hours.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
