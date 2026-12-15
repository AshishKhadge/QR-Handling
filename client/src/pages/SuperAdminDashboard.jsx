import React, { useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import {
  FiActivity,
  FiCalendar,
  FiCreditCard,
  FiEdit2,
  FiLayers,
  FiPackage,
  FiPlus,
  FiSearch,
} from 'react-icons/fi';
import DashboardLayout from '../layouts/DashboardLayout';
import api from '../services/api';
import { useToast } from '../context/ToastContext';
import StatusBadge from '../components/common/StatusBadge';
import Modal from '../components/common/Modal';
import { DashboardSkeleton } from '../components/common/Skeleton';
import { formatINR, formatTimeAgo } from '../utils/format';

const ADMIN_TABS = [
  { id: 'overview', label: 'Platform Overview', icon: FiActivity },
  { id: 'restaurants', label: 'Restaurants & Partners', icon: FiLayers },
  { id: 'plans', label: 'Pricing Plans (INR)', icon: FiPackage },
  { id: 'payments', label: 'Subscription Payments', icon: FiCreditCard },
];

function DaysLeftBadge({ daysLeft, status }) {
  if (status === 'suspended') {
    return (
      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-red-100 text-red-800">
        Suspended
      </span>
    );
  }
  const d = Number(daysLeft);
  if (Number.isNaN(d)) return null;
  if (d <= 0) {
    return (
      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-red-100 text-red-800">
        Expired
      </span>
    );
  }
  if (d <= 7) {
    return (
      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900">
        {d}d left
      </span>
    );
  }
  return (
    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">
      {d} days left
    </span>
  );
}

export default function SuperAdminDashboard() {
  const { addToast } = useToast();
  const [activeTab, setActiveTab] = useState('overview');
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState(null);
  const [editingPlans, setEditingPlans] = useState({});

  // Search & Payment View Toggle
  const [partnerSearch, setPartnerSearch] = useState('');
  const [subSearch, setSubSearch] = useState('');
  const [paymentView, setPaymentView] = useState('subscription'); // 'subscription' | 'order'

  // Add Restaurant & Partner Modal
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [creatingPartner, setCreatingPartner] = useState(false);
  const [addForm, setAddForm] = useState({
    restaurantName: '',
    ownerName: '',
    email: '',
    password: 'Password@123',
    phone: '',
    city: 'Mumbai',
    tagline: 'Heritage Dining & Digital Hospitality',
    planName: 'Professional',
    billingCycle: 'monthly',
    status: 'active',
    durationDays: 30,
    initialTablesCount: 6,
  });

  // Manage Partner & Subscription Modal
  const [managingTenant, setManagingTenant] = useState(null);
  const [partnerEditForm, setPartnerEditForm] = useState({});
  const [savingPartner, setSavingPartner] = useState(false);

  // Record Subscription Payment Modal
  const [recordPayModal, setRecordPayModal] = useState(false);
  const [recordPayForm, setRecordPayForm] = useState({
    subscriptionId: '',
    amountINR: '',
    method: 'razorpay',
    billingCycle: 'monthly',
    extendDays: 30,
  });

  const loadData = async () => {
    try {
      setLoading(true);
      const res = await api.get('/super-admin/overview');
      setData(res.data);
      const map = {};
      for (const p of res.data.plans || []) {
        map[p._id] = {
          monthlyPriceINR: p.monthlyPriceINR,
          annualPriceINR: p.annualPriceINR,
          maxTables: p.maxTables,
          maxBranches: p.maxBranches,
          tagline: p.tagline,
        };
      }
      setEditingPlans(map);
    } catch (err) {
      addToast({
        title: 'Failed to load SaaS admin data',
        message: err.response?.data?.message,
        type: 'error',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleCreateRestaurantAndPartner = async (e) => {
    e.preventDefault();
    try {
      setCreatingPartner(true);
      await api.post('/super-admin/restaurants', addForm);
      addToast({
        title: `${addForm.restaurantName} & Partner Created!`,
        message: `${addForm.initialTablesCount} QR tables provisioned.`,
        type: 'success',
      });
      setAddModalOpen(false);
      setAddForm({
        restaurantName: '',
        ownerName: '',
        email: '',
        password: 'Password@123',
        phone: '',
        city: 'Mumbai',
        tagline: 'Heritage Dining & Digital Hospitality',
        planName: 'Professional',
        billingCycle: 'monthly',
        status: 'active',
        durationDays: 30,
        initialTablesCount: 6,
      });
      loadData();
    } catch (err) {
      addToast({
        title: 'Creation failed',
        message: err.response?.data?.message || 'Check inputs.',
        type: 'error',
      });
    } finally {
      setCreatingPartner(false);
    }
  };

  const openManagePartner = (restaurant) => {
    const sub = (data?.subscriptions || []).find(
      (s) => String(s.restaurantId?._id || s.restaurantId) === String(restaurant._id)
    );
    setManagingTenant({ restaurant, subscription: sub });
    setPartnerEditForm({
      restaurantName: restaurant.name || '',
      tagline: restaurant.tagline || '',
      city: restaurant.address?.city || '',
      phone: restaurant.phone || '',
      status: restaurant.status || 'active',
      ownerName: restaurant.ownerId?.name || '',
      ownerEmail: restaurant.ownerId?.email || '',
      ownerPhone: restaurant.ownerId?.phone || '',
      ownerIsActive: restaurant.ownerId?.isActive ?? true,
    });
  };

  const handleSavePartner = async (e) => {
    e.preventDefault();
    if (!managingTenant) return;
    try {
      setSavingPartner(true);
      await api.patch(`/super-admin/restaurants/${managingTenant.restaurant._id}`, partnerEditForm);
      addToast({ title: 'Partner & restaurant details updated', type: 'success' });
      setManagingTenant(null);
      loadData();
    } catch (err) {
      addToast({
        title: 'Update failed',
        message: err.response?.data?.message,
        type: 'error',
      });
    } finally {
      setSavingPartner(false);
    }
  };

  const extendSubscriptionDays = async (subId, days) => {
    try {
      await api.patch(`/super-admin/subscriptions/${subId}`, { extendDays: days });
      addToast({ title: `Extended subscription by +${days} days`, type: 'success' });
      setManagingTenant(null);
      loadData();
    } catch (err) {
      addToast({ title: 'Extend failed', message: err.response?.data?.message, type: 'error' });
    }
  };

  const openRecordSubPayment = (sub = null) => {
    const targetSub = sub || data?.subscriptions?.[0] || null;
    setRecordPayForm({
      subscriptionId: targetSub?._id || '',
      amountINR: targetSub?.amountINR || 4999,
      method: 'razorpay',
      billingCycle: targetSub?.billingCycle || 'monthly',
      extendDays: targetSub?.billingCycle === 'annual' ? 365 : 30,
    });
    setRecordPayModal(true);
  };

  const handleRecordSubPayment = async (e) => {
    e.preventDefault();
    if (!recordPayForm.subscriptionId) return;
    try {
      await api.post(
        `/super-admin/subscriptions/${recordPayForm.subscriptionId}/record-payment`,
        recordPayForm
      );
      addToast({ title: 'Subscription payment recorded & renewed!', type: 'success' });
      setRecordPayModal(false);
      setManagingTenant(null);
      loadData();
    } catch (err) {
      addToast({ title: 'Payment failed', message: err.response?.data?.message, type: 'error' });
    }
  };

  const changeRestaurantStatus = async (restaurantId, status) => {
    try {
      await api.patch(`/super-admin/restaurants/${restaurantId}/status`, { status });
      addToast({ title: `Restaurant marked ${status}`, type: 'success' });
      loadData();
    } catch (err) {
      addToast({ title: 'Update failed', message: err.response?.data?.message, type: 'error' });
    }
  };

  const changeSubscriptionPlan = async (subId, planName, status) => {
    try {
      await api.patch(`/super-admin/subscriptions/${subId}`, { planName, status });
      addToast({ title: 'Subscription plan updated', type: 'success' });
      loadData();
    } catch (err) {
      addToast({ title: 'Update failed', message: err.response?.data?.message, type: 'error' });
    }
  };

  const savePlanConfig = async (planId) => {
    try {
      await api.patch(`/super-admin/plans/${planId}`, editingPlans[planId]);
      addToast({ title: 'Pricing plan updated live on landing page!', type: 'success' });
      loadData();
    } catch (err) {
      addToast({ title: 'Plan save failed', message: err.response?.data?.message, type: 'error' });
    }
  };

  const metrics = data?.metrics || {};
  const filteredRestaurants = (data?.restaurants || []).filter((r) => {
    if (!partnerSearch.trim()) return true;
    const q = partnerSearch.toLowerCase();
    return (
      r.name.toLowerCase().includes(q) ||
      r.slug.toLowerCase().includes(q) ||
      (r.ownerId?.name || '').toLowerCase().includes(q) ||
      (r.ownerId?.email || '').toLowerCase().includes(q)
    );
  });

  const filteredSubscriptions = (data?.subscriptions || []).filter((s) => {
    if (!subSearch.trim()) return true;
    const q = subSearch.toLowerCase();
    return (
      (s.restaurantId?.name || '').toLowerCase().includes(q) ||
      (s.planName || '').toLowerCase().includes(q) ||
      (s.status || '').toLowerCase().includes(q)
    );
  });

  const displayedPayments =
    paymentView === 'subscription' ? data?.subscriptionPayments || [] : data?.orderPayments || [];

  return (
    <DashboardLayout
      title="TABLEFLOW Super Admin"
      subtitle="Multi-tenant SaaS governance, partner onboarding & subscription billing"
      navItems={ADMIN_TABS}
      activeTab={activeTab}
      onTabChange={setActiveTab}
    >
      {loading ? (
        <DashboardSkeleton />
      ) : (
        <>
          {activeTab === 'overview' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {[
                  {
                    label: 'Total Restaurants',
                    val: metrics.totalRestaurants,
                    sub: `${metrics.activeSubscriptions} Active • ${metrics.trialAccounts} Trial`,
                  },
                  {
                    label: 'Monthly Recurring (MRR)',
                    val: formatINR(metrics.mrrINR),
                    sub: `Sub Revenue: ${formatINR(metrics.subscriptionRevenueINR)}`,
                  },
                  {
                    label: 'Platform Order GMV',
                    val: formatINR(metrics.platformGMV),
                    sub: `${metrics.totalOrders} total orders processed`,
                  },
                  {
                    label: 'Registered Staff/Users',
                    val: metrics.totalUsers,
                    sub: `${metrics.expiringSoonCount || 0} expiring in ≤ 7 days`,
                  },
                ].map((k) => (
                  <div
                    key={k.label}
                    className="bg-[#fbf8f2] border border-[#b7a89a]/50 rounded-2xl p-5 shadow-sm"
                  >
                    <p className="text-xs font-semibold uppercase tracking-wider text-[#8d7d6f]">
                      {k.label}
                    </p>
                    <p className="font-serif text-3xl font-bold text-[#722f37] mt-1">{k.val}</p>
                    <p className="text-xs text-[#5c4b43] mt-1">{k.sub}</p>
                  </div>
                ))}
              </div>

              <div className="bg-[#fbf8f2] border border-[#b7a89a]/50 rounded-2xl p-5">
                <h3 className="font-serif text-lg font-bold text-[#722f37] mb-4">
                  Subscriptions & MRR by Plan Tier
                </h3>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data?.planDistribution || []}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e8dcc6" />
                      <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#35251E' }} />
                      <YAxis tick={{ fontSize: 11, fill: '#5c4b43' }} />
                      <Tooltip />
                      <Bar dataKey="mrr" name="MRR (₹)" fill="#722f37" radius={[8, 8, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'restaurants' && (
            <div className="space-y-4">
              <div className="bg-[#fbf8f2] border border-[#b7a89a]/50 rounded-2xl overflow-hidden">
                <div className="px-5 py-4 border-b border-[#b7a89a]/35 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-serif text-xl font-bold text-[#722f37]">
                      Restaurants & Partners ({filteredRestaurants.length})
                    </h2>
                    <p className="text-xs text-[#5c4b43]">
                      Onboard new restaurant partners, edit partner accounts, and track subscription expiry.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    <div className="relative">
                      <FiSearch className="w-4 h-4 text-[#8d7d6f] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        value={partnerSearch}
                        onChange={(e) => setPartnerSearch(e.target.value)}
                        placeholder="Search restaurant or partner..."
                        className="pl-9 pr-3 py-2 rounded-xl bg-white border border-[#b7a89a]/60 text-xs"
                      />
                    </div>
                    <button
                      onClick={() => setAddModalOpen(true)}
                      className="px-4 py-2.5 rounded-xl bg-[#722f37] hover:bg-[#592128] text-[#e8dcc6] text-xs font-semibold inline-flex items-center gap-1.5 shadow-wine"
                    >
                      <FiPlus className="w-4 h-4" /> Add Restaurant & Partner
                    </button>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#e8dcc6]/70 text-[#722f37] uppercase">
                      <tr>
                        <th className="px-4 py-3">Restaurant</th>
                        <th className="px-4 py-3">Partner / Owner</th>
                        <th className="px-4 py-3">Plan</th>
                        <th className="px-4 py-3">Subscription End</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3 text-right">Controls</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#b7a89a]/30 bg-white">
                      {filteredRestaurants.map((r) => {
                        const sub = (data?.subscriptions || []).find(
                          (s) => String(s.restaurantId?._id || s.restaurantId) === String(r._id)
                        );
                        return (
                          <tr key={r._id}>
                            <td className="px-4 py-3">
                              <p className="font-bold text-[#35251E]">{r.name}</p>
                              <p className="text-[#5c4b43]">
                                /{r.slug} • {r.address?.city || 'India'}
                              </p>
                            </td>
                            <td className="px-4 py-3">
                              <p className="font-semibold text-[#35251E]">{r.ownerId?.name}</p>
                              <p className="text-[#5c4b43]">{r.ownerId?.email}</p>
                              {r.ownerId?.phone && (
                                <p className="text-[11px] text-[#8d7d6f]">{r.ownerId.phone}</p>
                              )}
                            </td>
                            <td className="px-4 py-3">
                              {sub ? (
                                <div className="space-y-1">
                                  <select
                                    value={sub.planName}
                                    onChange={(e) =>
                                      changeSubscriptionPlan(sub._id, e.target.value, sub.status)
                                    }
                                    className="px-2.5 py-1 rounded-lg bg-[#fbf8f2] border border-[#b7a89a] font-semibold"
                                  >
                                    <option value="Starter">Starter</option>
                                    <option value="Professional">Professional</option>
                                    <option value="Enterprise">Enterprise</option>
                                  </select>
                                  <p className="text-[10px] text-[#5c4b43] capitalize">
                                    {formatINR(sub.amountINR)} / {sub.billingCycle}
                                  </p>
                                </div>
                              ) : (
                                '—'
                              )}
                            </td>
                            <td className="px-4 py-3">
                              {sub ? (
                                <div className="space-y-1">
                                  <DaysLeftBadge daysLeft={sub.daysLeft} status={r.status} />
                                  {sub.expiresAt && (
                                    <p className="text-[10px] text-[#5c4b43]">
                                      Ends {new Date(sub.expiresAt).toLocaleDateString('en-IN')}
                                    </p>
                                  )}
                                </div>
                              ) : (
                                '—'
                              )}
                            </td>
                            <td className="px-4 py-3">
                              <StatusBadge status={r.status} />
                            </td>
                            <td className="px-4 py-3 text-right">
                              <div className="inline-flex flex-wrap justify-end gap-1.5">
                                <button
                                  onClick={() => openManagePartner(r)}
                                  className="px-3 py-1.5 rounded-lg bg-[#e8dcc6] hover:bg-[#b7a89a]/50 text-[#722f37] font-semibold inline-flex items-center gap-1"
                                >
                                  <FiEdit2 className="w-3 h-3" /> Manage
                                </button>
                                {r.status !== 'active' && (
                                  <button
                                    onClick={() => changeRestaurantStatus(r._id, 'active')}
                                    className="px-3 py-1.5 rounded-lg bg-emerald-100 text-emerald-800 font-semibold"
                                  >
                                    Activate
                                  </button>
                                )}
                                {r.status !== 'suspended' && (
                                  <button
                                    onClick={() => changeRestaurantStatus(r._id, 'suspended')}
                                    className="px-3 py-1.5 rounded-lg bg-red-100 text-red-800 font-semibold"
                                  >
                                    Suspend
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'plans' && (
            <div className="space-y-4">
              <div>
                <h2 className="font-serif text-xl font-bold text-[#722f37]">
                  Configurable SaaS Pricing Plans (INR)
                </h2>
                <p className="text-xs text-[#5c4b43]">
                  Changes saved here immediately update the public pricing section and new restaurant checkouts.
                </p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                {(data?.plans || []).map((plan) => {
                  const edit = editingPlans[plan._id] || {};
                  return (
                    <div
                      key={plan._id}
                      className="bg-[#fbf8f2] border border-[#b7a89a]/55 rounded-2xl p-5 space-y-3"
                    >
                      <div className="flex items-center justify-between">
                        <h3 className="font-serif text-xl font-bold text-[#722f37]">{plan.name}</h3>
                        {plan.isPopular && (
                          <span className="px-2.5 py-0.5 rounded-full bg-[#D5A64A] text-[#35251E] text-[10px] font-bold">
                            POPULAR
                          </span>
                        )}
                      </div>
                      <div className="space-y-2 text-xs">
                        <div>
                          <label className="font-semibold block mb-1">Monthly Price (₹)</label>
                          <input
                            type="number"
                            value={edit.monthlyPriceINR ?? 0}
                            onChange={(e) =>
                              setEditingPlans((prev) => ({
                                ...prev,
                                [plan._id]: {
                                  ...prev[plan._id],
                                  monthlyPriceINR: Number(e.target.value),
                                },
                              }))
                            }
                            className="w-full px-3 py-2 rounded-xl bg-white border border-[#b7a89a]/60"
                          />
                        </div>
                        <div>
                          <label className="font-semibold block mb-1">Annual Price (₹)</label>
                          <input
                            type="number"
                            value={edit.annualPriceINR ?? 0}
                            onChange={(e) =>
                              setEditingPlans((prev) => ({
                                ...prev,
                                [plan._id]: {
                                  ...prev[plan._id],
                                  annualPriceINR: Number(e.target.value),
                                },
                              }))
                            }
                            className="w-full px-3 py-2 rounded-xl bg-white border border-[#b7a89a]/60"
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="font-semibold block mb-1">Max Tables</label>
                            <input
                              type="number"
                              value={edit.maxTables ?? 15}
                              onChange={(e) =>
                                setEditingPlans((prev) => ({
                                  ...prev,
                                  [plan._id]: {
                                    ...prev[plan._id],
                                    maxTables: Number(e.target.value),
                                  },
                                }))
                              }
                              className="w-full px-3 py-2 rounded-xl bg-white border border-[#b7a89a]/60"
                            />
                          </div>
                          <div>
                            <label className="font-semibold block mb-1">Max Branches</label>
                            <input
                              type="number"
                              value={edit.maxBranches ?? 1}
                              onChange={(e) =>
                                setEditingPlans((prev) => ({
                                  ...prev,
                                  [plan._id]: {
                                    ...prev[plan._id],
                                    maxBranches: Number(e.target.value),
                                  },
                                }))
                              }
                              className="w-full px-3 py-2 rounded-xl bg-white border border-[#b7a89a]/60"
                            />
                          </div>
                        </div>
                      </div>
                      <button
                        onClick={() => savePlanConfig(plan._id)}
                        className="w-full py-2.5 rounded-xl bg-[#722f37] text-[#e8dcc6] text-xs font-semibold shadow-wine"
                      >
                        Save {plan.name} Pricing
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {activeTab === 'payments' && (
            <div className="space-y-6">
              {/* Subscription Summary KPIs */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="bg-[#fbf8f2] border border-[#b7a89a]/50 rounded-2xl p-4">
                  <p className="text-xs text-[#8d7d6f] font-semibold">Subscription Payments Collected</p>
                  <p className="font-serif text-2xl font-bold text-[#722f37] mt-1">
                    {formatINR(metrics.subscriptionRevenueINR || 0)}
                  </p>
                </div>
                <div className="bg-[#fbf8f2] border border-[#b7a89a]/50 rounded-2xl p-4">
                  <p className="text-xs text-[#8d7d6f] font-semibold">Active & Trial Subscriptions</p>
                  <p className="font-serif text-2xl font-bold text-[#722f37] mt-1">
                    {(metrics.activeSubscriptions || 0) + (metrics.trialAccounts || 0)}
                  </p>
                </div>
                <div className="bg-[#fbf8f2] border border-[#b7a89a]/50 rounded-2xl p-4">
                  <p className="text-xs text-[#8d7d6f] font-semibold">Expiring Within 7 Days</p>
                  <p className="font-serif text-2xl font-bold text-[#722f37] mt-1">
                    {metrics.expiringSoonCount || 0}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Payments Panel (Subscription Payments + Order Payments Switcher) */}
                <div className="bg-[#fbf8f2] border border-[#b7a89a]/50 rounded-2xl overflow-hidden flex flex-col">
                  <div className="px-5 py-3.5 border-b border-[#b7a89a]/35 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="font-serif text-lg font-bold text-[#722f37]">
                        {paymentView === 'subscription' ? 'Subscription Payments' : 'Restaurant Order Payments'}
                      </h3>
                      <p className="text-[11px] text-[#5c4b43]">
                        {paymentView === 'subscription'
                          ? 'SaaS plan payments with remaining subscription days'
                          : 'Customer dining bill settlements'}
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <div className="inline-flex p-0.5 rounded-xl bg-[#e8dcc6]/80 border border-[#b7a89a]/50 text-[11px] font-semibold">
                        <button
                          onClick={() => setPaymentView('subscription')}
                          className={`px-2.5 py-1 rounded-lg transition ${
                            paymentView === 'subscription'
                              ? 'bg-[#722f37] text-[#e8dcc6]'
                              : 'text-[#5c4b43]'
                          }`}
                        >
                          Subscriptions ({data?.subscriptionPayments?.length || 0})
                        </button>
                        <button
                          onClick={() => setPaymentView('order')}
                          className={`px-2.5 py-1 rounded-lg transition ${
                            paymentView === 'order'
                              ? 'bg-[#722f37] text-[#e8dcc6]'
                              : 'text-[#5c4b43]'
                          }`}
                        >
                          Orders ({data?.orderPayments?.length || 0})
                        </button>
                      </div>

                      {paymentView === 'subscription' && (
                        <button
                          onClick={() => openRecordSubPayment(null)}
                          className="px-2.5 py-1.5 rounded-lg bg-[#722f37] text-[#e8dcc6] text-[11px] font-semibold inline-flex items-center gap-1"
                        >
                          <FiPlus className="w-3 h-3" /> Record
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="divide-y divide-[#b7a89a]/30 bg-white max-h-[420px] overflow-y-auto">
                    {displayedPayments.length === 0 ? (
                      <div className="p-8 text-center text-xs text-[#5c4b43]">
                        No {paymentView} payments recorded yet.
                      </div>
                    ) : (
                      displayedPayments.map((p) => (
                        <div
                          key={p._id}
                          className="px-4 py-3 flex items-center justify-between gap-3 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <p className="font-bold text-[#35251E] truncate">
                                {p.restaurantId?.name || 'Restaurant'}
                              </p>
                              {p.planName && (
                                <span className="px-2 py-0.5 rounded-full bg-[#e8dcc6] text-[#722f37] text-[10px] font-bold">
                                  {p.planName}
                                </span>
                              )}
                            </div>
                            <p className="text-[#5c4b43] mt-0.5">
                              {p.receipt} • {p.method?.toUpperCase()} • {formatTimeAgo(p.paidAt || p.createdAt)}
                            </p>
                            {paymentView === 'subscription' && p.expiresAt && (
                              <p className="text-[11px] text-[#5c4b43] mt-0.5 inline-flex items-center gap-1">
                                <FiCalendar className="w-3 h-3 text-[#722f37]" />
                                Ends {new Date(p.expiresAt).toLocaleDateString('en-IN')}
                              </p>
                            )}
                          </div>
                          <div className="text-right space-y-1 shrink-0">
                            <p className="font-bold text-[#722f37]">{formatINR(p.amountINR)}</p>
                            <div className="flex items-center justify-end gap-1">
                              {paymentView === 'subscription' && (
                                <DaysLeftBadge daysLeft={p.daysLeft} status={p.subscriptionId?.status} />
                              )}
                              <StatusBadge status={p.status} />
                            </div>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                {/* Restaurant Subscriptions & Expiry Panel (No Personal User Info) */}
                <div className="bg-[#fbf8f2] border border-[#b7a89a]/50 rounded-2xl overflow-hidden flex flex-col">
                  <div className="px-5 py-3.5 border-b border-[#b7a89a]/35 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <FiCalendar className="w-4 h-4 text-[#722f37]" />
                      <div>
                        <h3 className="font-serif text-lg font-bold text-[#722f37]">
                          Subscriptions & Expiry ({filteredSubscriptions.length})
                        </h3>
                        <p className="text-[11px] text-[#5c4b43]">
                          Active plans, renewal dates & lock status per restaurant
                        </p>
                      </div>
                    </div>
                    <input
                      value={subSearch}
                      onChange={(e) => setSubSearch(e.target.value)}
                      placeholder="Filter restaurant or plan..."
                      className="px-3 py-1.5 rounded-xl bg-white border border-[#b7a89a]/60 text-xs"
                    />
                  </div>
                  <div className="divide-y divide-[#b7a89a]/30 bg-white max-h-[420px] overflow-y-auto">
                    {filteredSubscriptions.length === 0 ? (
                      <div className="p-8 text-center text-xs text-[#5c4b43]">
                        No subscriptions match your search.
                      </div>
                    ) : (
                      filteredSubscriptions.map((s) => (
                        <div
                          key={s._id}
                          className="px-4 py-3 flex items-center justify-between gap-3 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <p className="font-bold text-[#35251E] truncate">
                                {s.restaurantId?.name || 'Restaurant'}
                              </p>
                              <span className="px-2 py-0.5 rounded-full bg-[#e8dcc6] text-[#722f37] text-[10px] font-bold">
                                {s.planName} • {s.billingCycle}
                              </span>
                              <StatusBadge status={s.status} />
                            </div>
                            <div className="flex items-center gap-2 mt-1 flex-wrap text-[11px] text-[#5c4b43]">
                              <span className="font-semibold text-[#722f37]">
                                {formatINR(s.amountINR || 0)}
                              </span>
                              {s.expiresAt && (
                                <span>
                                  • Ends {new Date(s.expiresAt).toLocaleDateString('en-IN')}
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <DaysLeftBadge
                              daysLeft={s.daysLeft}
                              status={s.status}
                            />
                            <button
                              onClick={() => openRecordSubPayment(s)}
                              className="px-3 py-1.5 rounded-lg bg-[#722f37] text-[#e8dcc6] font-semibold hover:bg-[#5b232a] transition"
                            >
                              Renew
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {/* Add Restaurant & Partner Modal */}
      <Modal
        isOpen={addModalOpen}
        onClose={() => setAddModalOpen(false)}
        title="Add Restaurant & Partner"
        subtitle="Creates the restaurant tenant, partner owner account, subscription & starter QR tables"
      >
        <form onSubmit={handleCreateRestaurantAndPartner} className="space-y-3 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="font-semibold block mb-1">Restaurant Name *</label>
              <input
                required
                value={addForm.restaurantName}
                onChange={(e) => setAddForm((f) => ({ ...f, restaurantName: e.target.value }))}
                placeholder="e.g., Spice Heritage"
                className="w-full px-3 py-2 rounded-xl bg-white border border-[#b7a89a]/60"
              />
            </div>
            <div>
              <label className="font-semibold block mb-1">City</label>
              <input
                value={addForm.city}
                onChange={(e) => setAddForm((f) => ({ ...f, city: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl bg-white border border-[#b7a89a]/60"
              />
            </div>
            <div>
              <label className="font-semibold block mb-1">Partner / Owner Name *</label>
              <input
                required
                value={addForm.ownerName}
                onChange={(e) => setAddForm((f) => ({ ...f, ownerName: e.target.value }))}
                placeholder="e.g., Karan Oberoi"
                className="w-full px-3 py-2 rounded-xl bg-white border border-[#b7a89a]/60"
              />
            </div>
            <div>
              <label className="font-semibold block mb-1">Partner Email *</label>
              <input
                required
                type="email"
                value={addForm.email}
                onChange={(e) => setAddForm((f) => ({ ...f, email: e.target.value }))}
                placeholder="partner@restaurant.in"
                className="w-full px-3 py-2 rounded-xl bg-white border border-[#b7a89a]/60"
              />
            </div>
            <div>
              <label className="font-semibold block mb-1">Phone</label>
              <input
                value={addForm.phone}
                onChange={(e) => setAddForm((f) => ({ ...f, phone: e.target.value }))}
                placeholder="+91 98200 11223"
                className="w-full px-3 py-2 rounded-xl bg-white border border-[#b7a89a]/60"
              />
            </div>
            <div>
              <label className="font-semibold block mb-1">Initial Password</label>
              <input
                type="password"
                required
                minLength={6}
                value={addForm.password}
                onChange={(e) => setAddForm((f) => ({ ...f, password: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl bg-white border border-[#b7a89a]/60"
              />
            </div>
            <div>
              <label className="font-semibold block mb-1">Subscription Plan</label>
              <select
                value={addForm.planName}
                onChange={(e) => setAddForm((f) => ({ ...f, planName: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl bg-white border border-[#b7a89a]/60"
              >
                <option value="Starter">Starter</option>
                <option value="Professional">Professional</option>
                <option value="Enterprise">Enterprise</option>
              </select>
            </div>
            <div>
              <label className="font-semibold block mb-1">Billing Cycle</label>
              <select
                value={addForm.billingCycle}
                onChange={(e) => {
                  const cycle = e.target.value;
                  setAddForm((f) => ({
                    ...f,
                    billingCycle: cycle,
                    durationDays: f.status === 'trial' ? 14 : cycle === 'annual' ? 365 : 30,
                  }));
                }}
                className="w-full px-3 py-2 rounded-xl bg-white border border-[#b7a89a]/60"
              >
                <option value="monthly">Monthly</option>
                <option value="annual">Annual</option>
              </select>
            </div>
            <div>
              <label className="font-semibold block mb-1">Account Status</label>
              <select
                value={addForm.status}
                onChange={(e) => {
                  const st = e.target.value;
                  setAddForm((f) => ({
                    ...f,
                    status: st,
                    durationDays: st === 'trial' ? 14 : f.billingCycle === 'annual' ? 365 : 30,
                  }));
                }}
                className="w-full px-3 py-2 rounded-xl bg-white border border-[#b7a89a]/60"
              >
                <option value="active">Active (Paid)</option>
                <option value="trial">Trial</option>
              </select>
            </div>
            <div>
              <label className="font-semibold block mb-1">Duration (Days) & Starter Tables</label>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  min={1}
                  value={addForm.durationDays}
                  onChange={(e) => setAddForm((f) => ({ ...f, durationDays: Number(e.target.value) }))}
                  title="Subscription duration days"
                  className="px-3 py-2 rounded-xl bg-white border border-[#b7a89a]/60"
                />
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={addForm.initialTablesCount}
                  onChange={(e) =>
                    setAddForm((f) => ({ ...f, initialTablesCount: Number(e.target.value) }))
                  }
                  title="Initial QR tables"
                  className="px-3 py-2 rounded-xl bg-white border border-[#b7a89a]/60"
                />
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={creatingPartner}
            className="w-full py-3 rounded-xl bg-[#722f37] text-[#e8dcc6] font-semibold text-sm shadow-wine disabled:opacity-60 mt-2"
          >
            {creatingPartner ? 'Provisioning Restaurant...' : 'Create Restaurant & Partner Account'}
          </button>
        </form>
      </Modal>

      {/* Manage Partner & Subscription Modal */}
      <Modal
        isOpen={Boolean(managingTenant)}
        onClose={() => setManagingTenant(null)}
        title={`Manage Partner • ${managingTenant?.restaurant?.name || ''}`}
        subtitle={`Slug: /${managingTenant?.restaurant?.slug || ''}`}
      >
        {managingTenant && (
          <div className="space-y-4 text-xs">
            <form onSubmit={handleSavePartner} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold block mb-1">Restaurant Name</label>
                  <input
                    required
                    value={partnerEditForm.restaurantName || ''}
                    onChange={(e) =>
                      setPartnerEditForm((f) => ({ ...f, restaurantName: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-xl bg-white border border-[#b7a89a]/60"
                  />
                </div>
                <div>
                  <label className="font-semibold block mb-1">City</label>
                  <input
                    value={partnerEditForm.city || ''}
                    onChange={(e) => setPartnerEditForm((f) => ({ ...f, city: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl bg-white border border-[#b7a89a]/60"
                  />
                </div>
                <div>
                  <label className="font-semibold block mb-1">Partner / Owner Name</label>
                  <input
                    required
                    value={partnerEditForm.ownerName || ''}
                    onChange={(e) =>
                      setPartnerEditForm((f) => ({ ...f, ownerName: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-xl bg-white border border-[#b7a89a]/60"
                  />
                </div>
                <div>
                  <label className="font-semibold block mb-1">Partner Email</label>
                  <input
                    required
                    type="email"
                    value={partnerEditForm.ownerEmail || ''}
                    onChange={(e) =>
                      setPartnerEditForm((f) => ({ ...f, ownerEmail: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-xl bg-white border border-[#b7a89a]/60"
                  />
                </div>
                <div>
                  <label className="font-semibold block mb-1">Partner Phone</label>
                  <input
                    value={partnerEditForm.ownerPhone || ''}
                    onChange={(e) =>
                      setPartnerEditForm((f) => ({ ...f, ownerPhone: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-xl bg-white border border-[#b7a89a]/60"
                  />
                </div>
                <div>
                  <label className="font-semibold block mb-1">Tenant Status</label>
                  <select
                    value={partnerEditForm.status || 'active'}
                    onChange={(e) => setPartnerEditForm((f) => ({ ...f, status: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl bg-white border border-[#b7a89a]/60"
                  >
                    <option value="active">Active</option>
                    <option value="trial">Trial</option>
                    <option value="suspended">Suspended</option>
                  </select>
                </div>
              </div>

              <button
                type="submit"
                disabled={savingPartner}
                className="w-full py-2.5 rounded-xl bg-[#722f37] text-[#e8dcc6] font-semibold"
              >
                {savingPartner ? 'Saving...' : 'Save Partner Details'}
              </button>
            </form>

            {managingTenant.subscription && (
              <div className="p-4 rounded-2xl bg-[#e8dcc6]/60 border border-[#b7a89a] space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="font-bold text-[#722f37]">
                      {managingTenant.subscription.planName} Plan ({managingTenant.subscription.billingCycle})
                    </p>
                    <p className="text-[11px] text-[#5c4b43]">
                      Ends{' '}
                      {managingTenant.subscription.expiresAt
                        ? new Date(managingTenant.subscription.expiresAt).toLocaleDateString('en-IN')
                        : '—'}
                    </p>
                  </div>
                  <DaysLeftBadge
                    daysLeft={managingTenant.subscription.daysLeft}
                    status={managingTenant.restaurant.status}
                  />
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => extendSubscriptionDays(managingTenant.subscription._id, 14)}
                    className="px-3 py-1.5 rounded-lg bg-white border border-[#b7a89a] font-semibold hover:border-[#722f37]"
                  >
                    +14 Days
                  </button>
                  <button
                    type="button"
                    onClick={() => extendSubscriptionDays(managingTenant.subscription._id, 30)}
                    className="px-3 py-1.5 rounded-lg bg-white border border-[#b7a89a] font-semibold hover:border-[#722f37]"
                  >
                    +30 Days
                  </button>
                  <button
                    type="button"
                    onClick={() => openRecordSubPayment(managingTenant.subscription)}
                    className="ml-auto px-3.5 py-1.5 rounded-lg bg-emerald-700 text-white font-semibold"
                  >
                    Record Payment & Renew
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Record Subscription Payment Modal */}
      <Modal
        isOpen={recordPayModal}
        onClose={() => setRecordPayModal(false)}
        title="Record Subscription Payment"
        subtitle="Logs SaaS payment and extends active subscription end date"
      >
        <form onSubmit={handleRecordSubPayment} className="space-y-3 text-xs">
          <div>
            <label className="font-semibold block mb-1">Restaurant Subscription</label>
            <select
              value={recordPayForm.subscriptionId}
              onChange={(e) => {
                const sub = (data?.subscriptions || []).find((s) => s._id === e.target.value);
                setRecordPayForm((f) => ({
                  ...f,
                  subscriptionId: e.target.value,
                  amountINR: sub?.amountINR || f.amountINR,
                  billingCycle: sub?.billingCycle || 'monthly',
                  extendDays: sub?.billingCycle === 'annual' ? 365 : 30,
                }));
              }}
              className="w-full px-3 py-2.5 rounded-xl bg-white border border-[#b7a89a]/60"
            >
              {(data?.subscriptions || []).map((s) => (
                <option key={s._id} value={s._id}>
                  {s.restaurantId?.name || 'Restaurant'} — {s.planName} ({s.daysLeft}d left)
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="font-semibold block mb-1">Amount (INR)</label>
              <input
                required
                type="number"
                value={recordPayForm.amountINR}
                onChange={(e) =>
                  setRecordPayForm((f) => ({ ...f, amountINR: Number(e.target.value) }))
                }
                className="w-full px-3 py-2.5 rounded-xl bg-white border border-[#b7a89a]/60"
              />
            </div>
            <div>
              <label className="font-semibold block mb-1">Extend By (Days)</label>
              <input
                required
                type="number"
                min={1}
                value={recordPayForm.extendDays}
                onChange={(e) =>
                  setRecordPayForm((f) => ({ ...f, extendDays: Number(e.target.value) }))
                }
                className="w-full px-3 py-2.5 rounded-xl bg-white border border-[#b7a89a]/60"
              />
            </div>
          </div>

          <div>
            <label className="font-semibold block mb-1">Payment Method</label>
            <select
              value={recordPayForm.method}
              onChange={(e) => setRecordPayForm((f) => ({ ...f, method: e.target.value }))}
              className="w-full px-3 py-2.5 rounded-xl bg-white border border-[#b7a89a]/60"
            >
              <option value="razorpay">Razorpay (Online)</option>
              <option value="upi">UPI Transfer</option>
              <option value="card">Corporate Card</option>
              <option value="cash">Manual / Bank Wire</option>
            </select>
          </div>

          <button className="w-full py-3 rounded-xl bg-[#722f37] text-[#e8dcc6] font-semibold text-sm shadow-wine">
            Record Payment & Renew Subscription
          </button>
        </form>
      </Modal>
    </DashboardLayout>
  );
}
