import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  FiCheckCircle,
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

export default function WaiterAttendanceReport({ refreshTrigger = 0 }) {
  const { addToast } = useToast();
  const [loading, setLoading] = useState(true);
  const [report, setReport] = useState({
    summary: {
      totalWaiters: 0,
      presentNow: 0,
      absentOrExpired: 0,
      totalCheckIns: 0,
      todayCheckIns: 0,
    },
    waiterSummaries: [],
    logs: [],
  });

  const [selectedWaiterId, setSelectedWaiterId] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [nowTick, setNowTick] = useState(Date.now());

  const loadReport = async () => {
    try {
      setLoading(true);
      const params = {};
      if (selectedWaiterId !== 'all') params.waiterId = selectedWaiterId;
      if (dateFrom) params.dateFrom = dateFrom;
      if (dateTo) params.dateTo = dateTo;

      const { data } = await api.get('/service-requests/attendance/report', { params });
      setReport({
        summary: data.summary || {
          totalWaiters: 0,
          presentNow: 0,
          absentOrExpired: 0,
          totalCheckIns: 0,
          todayCheckIns: 0,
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
  }, [selectedWaiterId, dateFrom, dateTo, refreshTrigger]);

  useEffect(() => {
    const t = setInterval(() => setNowTick(Date.now()), 30000);
    return () => clearInterval(t);
  }, []);

  const applyRangePreset = (preset) => {
    const today = new Date();
    if (preset === 'today') {
      const iso = toIsoDate(today);
      setDateFrom(iso);
      setDateTo(iso);
    } else if (preset === '7d') {
      const past = new Date(today.getTime() - 6 * 86400000);
      setDateFrom(toIsoDate(past));
      setDateTo(toIsoDate(today));
    } else {
      setDateFrom('');
      setDateTo('');
    }
  };

  const handleExportCsv = () => {
    const rows = [
      ['Waiter Name', 'Email', 'OTP Code', 'Marked At', 'Valid Until (6 Hrs)', 'Status'],
      ...report.logs.map((log) => {
        const active = new Date(log.expiresAt).getTime() > nowTick;
        return [
          log.waiterName || '',
          log.waiterEmail || '',
          log.otpCode || '',
          new Date(log.markedAt).toLocaleString(),
          new Date(log.expiresAt).toLocaleString(),
          active ? `Active (${formatRemaining6h(log.expiresAt, nowTick)})` : 'Expired',
        ];
      }),
    ];

    const csv = rows
      .map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `waiter-attendance-report-${toIsoDate(new Date())}.csv`;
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
              <FiShield className="w-5 h-5" />
              Waiter Attendance Report
            </h3>
            <p className="text-xs text-[#5c4b43]">
              OTP check-in shifts (6-hour validity per verification), live presence & exportable log.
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
              onClick={handleExportCsv}
              disabled={report.logs.length === 0}
              className="px-3.5 py-2 rounded-xl bg-[#722f37] hover:bg-[#592128] text-[#e8dcc6] text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <FiDownload className="w-3.5 h-3.5" />
              Export CSV
            </button>
          </div>
        </div>

        {/* Filter Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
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
            <label className="font-semibold text-[#5c4b43] block mb-1">From Date</label>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-white border border-[#b7a89a]/60"
            />
          </div>

          <div>
            <label className="font-semibold text-[#5c4b43] block mb-1">To Date</label>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-white border border-[#b7a89a]/60"
            />
          </div>

          <div className="flex items-end gap-1.5">
            {[
              { key: 'all', label: 'All' },
              { key: 'today', label: 'Today' },
              { key: '7d', label: '7 Days' },
            ].map((p) => (
              <button
                key={p.key}
                type="button"
                onClick={() => applyRangePreset(p.key)}
                className="flex-1 py-2 px-2.5 rounded-xl bg-white border border-[#b7a89a]/60 hover:border-[#722f37] font-semibold text-[#35251E]"
              >
                {p.label}
              </button>
            ))}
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
              label: 'Logged Shifts (Range)',
              value: report.summary.totalCheckIns,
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

      {/* Per-Waiter Summary Table */}
      <div className="bg-[#fbf8f2] border border-[#b7a89a]/50 rounded-2xl p-4 sm:p-5 space-y-3">
        <h4 className="font-serif text-base sm:text-lg font-bold text-[#722f37]">
          Waiter Attendance Summary
        </h4>
        <div className="overflow-x-auto rounded-xl border border-[#b7a89a]/40 bg-white">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#e8dcc6]/70 text-[#722f37] uppercase">
              <tr>
                <th className="px-4 py-3">Waiter</th>
                <th className="px-4 py-3">Shift</th>
                <th className="px-4 py-3">Live 6h Status</th>
                <th className="px-4 py-3">Today Check-Ins</th>
                <th className="px-4 py-3">Total Check-Ins</th>
                <th className="px-4 py-3">Credited Hours</th>
                <th className="px-4 py-3">Last Check-In</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#b7a89a]/30">
              {report.waiterSummaries.map((w) => (
                <tr key={w.waiterId}>
                  <td className="px-4 py-3">
                    <p className="font-bold text-[#35251E]">{w.name}</p>
                    <p className="text-[11px] text-[#5c4b43]">{w.email}</p>
                  </td>
                  <td className="px-4 py-3">{w.shift}</td>
                  <td className="px-4 py-3">
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                        w.currentlyPresent
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-stone-200 text-stone-700'
                      }`}
                    >
                      {w.currentlyPresent
                        ? `Present (${formatRemaining6h(w.currentExpiresAt, nowTick)})`
                        : 'Absent / Expired'}
                    </span>
                  </td>
                  <td className="px-4 py-3 font-bold text-[#722f37]">{w.todayCheckIns}</td>
                  <td className="px-4 py-3 font-semibold">{w.totalCheckIns}</td>
                  <td className="px-4 py-3 font-semibold">{w.totalValidHours} hrs</td>
                  <td className="px-4 py-3 text-[#5c4b43]">
                    {w.lastMarkedAt ? new Date(w.lastMarkedAt).toLocaleString() : 'Never'}
                  </td>
                </tr>
              ))}
              {report.waiterSummaries.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-6 text-center text-[#5c4b43]">
                    No waiters found for this filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Detailed Check-In Sessions Table */}
      <div className="bg-[#fbf8f2] border border-[#b7a89a]/50 rounded-2xl p-4 sm:p-5 space-y-3">
        <h4 className="font-serif text-base sm:text-lg font-bold text-[#722f37]">
          Detailed 6-Hour Attendance Verification Log ({report.logs.length})
        </h4>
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
                    No verified attendance logs in the selected range.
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
