import React, { useEffect, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  FiBarChart2,
  FiBookOpen,
  FiCheck,
  FiCreditCard,
  FiDownload,
  FiEdit2,
  FiExternalLink,
  FiFileText,
  FiGrid,
  FiLock,
  FiMapPin,
  FiPlus,
  FiPrinter,
  FiRefreshCw,
  FiSearch,
  FiSettings,
  FiShield,
  FiStar,
  FiTrash2,
  FiUpload,
  FiUsers,
} from 'react-icons/fi';
import DashboardLayout from '../layouts/DashboardLayout';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import StatusBadge from '../components/common/StatusBadge';
import VegBadge from '../components/common/VegBadge';
import Modal from '../components/common/Modal';
import { SubscriptionRenewModal } from '../components/common/SubscriptionLockOverlay';
import { DashboardSkeleton } from '../components/common/Skeleton';
import WaiterAttendanceReport from '../components/common/WaiterAttendanceReport';
import { formatINR, formatTimeAgo, ROLE_LABELS } from '../utils/format';

const NAV_TABS = [
  { id: 'overview', label: 'Overview & Analytics', icon: FiBarChart2 },
  { id: 'tables', label: 'Tables & QR Codes', icon: FiGrid },
  { id: 'menu', label: 'Menu & Add-Ons', icon: FiBookOpen },
  { id: 'staff', label: 'Staff & Roles', icon: FiUsers },
  { id: 'attendance', label: 'Waiter Attendance Report', icon: FiShield },
  { id: 'financials', label: 'Bills & Financials', icon: FiCreditCard },
  { id: 'branches', label: 'Branches', icon: FiMapPin },
  { id: 'settings', label: 'Restaurant Profile', icon: FiSettings },
];

export default function OwnerDashboard() {
  const { user, subscription, entitlements, setRestaurant: setGlobalRestaurant } = useAuth();
  const { addToast } = useToast();

  const [activeTab, setActiveTab] = useState('overview');
  const [loading, setLoading] = useState(true);
  const [renewModalOpen, setRenewModalOpen] = useState(false);

  const [overview, setOverview] = useState(null);
  const [tables, setTables] = useState([]);
  const [menuData, setMenuData] = useState({ categories: [], items: [], addOns: [] });
  const [staff, setStaff] = useState([]);
  const [branches, setBranches] = useState([]);
  const [financials, setFinancials] = useState({
    orders: [],
    payments: [],
    invoices: [],
    summary: { billCount: 0, totalBilledINR: 0, onlinePaidINR: 0, cashPaidINR: 0, totalTaxINR: 0 },
  });
  const [billRange, setBillRange] = useState('7d');
  const [billDateFrom, setBillDateFrom] = useState('');
  const [billDateTo, setBillDateTo] = useState('');
  const [billMethod, setBillMethod] = useState('all');
  const [loadingBills, setLoadingBills] = useState(false);
  const [previewInvoice, setPreviewInvoice] = useState(null);

  // Modals / Forms
  const [tableModal, setTableModal] = useState(false);
  const [newTable, setNewTable] = useState({ tableNumber: '', capacity: 4, floorZone: 'Main Dining' });
  const [previewQrTable, setPreviewQrTable] = useState(null);

  const [categoryName, setCategoryName] = useState('');
  const [selectedOwnerCategory, setSelectedOwnerCategory] = useState('all');
  const [menuSearch, setMenuSearch] = useState('');
  const [editingCategory, setEditingCategory] = useState(null);
  const [catEditForm, setCatEditForm] = useState({ name: '', sortOrder: 0, isActive: true });
  const [itemModal, setItemModal] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [itemForm, setItemForm] = useState({
    name: '',
    description: '',
    priceINR: '',
    categoryId: '',
    isVeg: true,
    spiceLevel: 'Medium',
    prepTimeMins: 15,
    isPopular: false,
    isAvailable: true,
    addOnIds: [],
    image: '',
  });
  const [addOnForm, setAddOnForm] = useState({ name: '', priceINR: '', isVeg: true });

  const [staffModal, setStaffModal] = useState(false);
  const [staffForm, setStaffForm] = useState({
    name: '',
    email: '',
    password: 'Password@123',
    phone: '',
    role: 'waiter',
    shift: 'Morning',
  });
  const [assignModalWaiter, setAssignModalWaiter] = useState(null);
  const [assignTableIds, setAssignTableIds] = useState([]);

  const [branchForm, setBranchForm] = useState({ name: '', code: '', city: '', address: '', phone: '' });
  const [profileForm, setProfileForm] = useState(null);

  const loadAll = async () => {
    try {
      setLoading(true);
      const [ovRes, tblRes, menuRes, staffRes, brRes, finRes] = await Promise.all([
        api.get('/restaurant/overview'),
        api.get('/restaurant/tables'),
        api.get('/restaurant/menu'),
        api.get('/restaurant/staff'),
        api.get('/restaurant/branches'),
        api.get('/restaurant/financials', {
          params: {
            range: billRange === 'custom' ? 'all' : billRange,
            ...(billDateFrom ? { dateFrom: billDateFrom } : {}),
            ...(billDateTo ? { dateTo: billDateTo } : {}),
            method: billMethod,
          },
        }),
      ]);

      setOverview(ovRes.data);
      setTables(tblRes.data.tables || []);
      setMenuData(menuRes.data);
      setStaff(staffRes.data.staff || []);
      setBranches(brRes.data.branches || []);
      setFinancials(finRes.data);

      if (ovRes.data.restaurant) {
        setProfileForm(ovRes.data.restaurant);
        setGlobalRestaurant(ovRes.data.restaurant);
      }
      if (menuRes.data.categories?.[0] && !itemForm.categoryId) {
        setItemForm((f) => ({ ...f, categoryId: menuRes.data.categories[0]._id }));
      }
    } catch (err) {
      addToast({
        title: 'Failed to load restaurant console',
        message: err.response?.data?.message,
        type: 'error',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const loadFilteredBills = async (
    nextRange = billRange,
    nextFrom = billDateFrom,
    nextTo = billDateTo,
    nextMethod = billMethod
  ) => {
    try {
      setLoadingBills(true);
      const { data } = await api.get('/restaurant/financials', {
        params: {
          range: nextRange === 'custom' ? 'all' : nextRange,
          ...(nextFrom ? { dateFrom: nextFrom } : {}),
          ...(nextTo ? { dateTo: nextTo } : {}),
          method: nextMethod,
        },
      });
      setFinancials(data);
    } catch (err) {
      addToast({
        title: 'Failed to filter bills',
        message: err.response?.data?.message || 'Try again.',
        type: 'error',
      });
    } finally {
      setLoadingBills(false);
    }
  };

  const handleBillRangeSelect = (rangeKey) => {
    setBillRange(rangeKey);
    setBillDateFrom('');
    setBillDateTo('');
    loadFilteredBills(rangeKey, '', '', billMethod);
  };

  const handleExportBillsCsv = () => {
    const bills = financials.invoices || [];
    const rows = [
      ['Bill #', 'Order #', 'Table', 'Subtotal (INR)', 'CGST', 'SGST', 'Service Charge', 'Grand Total (INR)', 'Method', 'Issued At'],
      ...bills.map((b) => [
        b.invoiceNumber || '',
        b.orderId?.orderNumber || '',
        `Table ${b.tableNumber}`,
        b.subtotalINR ?? 0,
        b.cgstINR ?? 0,
        b.sgstINR ?? 0,
        b.serviceChargeINR ?? 0,
        b.grandTotalINR ?? 0,
        (b.paymentMethod || 'razorpay').toUpperCase(),
        new Date(b.issuedAt || b.createdAt).toLocaleString(),
      ]),
    ];
    const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tableflow-bills-${billRange}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // File Download with JWT
  const downloadAuthenticatedFile = async (url, filename) => {
    try {
      const response = await api.get(url, { responseType: 'blob' });
      const blobUrl = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement('a');
      link.href = blobUrl;
      link.setAttribute('download', filename);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(blobUrl);
    } catch (err) {
      addToast({ title: 'Download failed', message: err.message, type: 'error' });
    }
  };

  const handleUploadImage = async (file, onSuccessUrl) => {
    if (!file) return;
    try {
      const fd = new FormData();
      fd.append('image', file);
      const { data } = await api.post('/restaurant/upload', fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      onSuccessUrl(data.url);
      addToast({ title: 'Image uploaded', type: 'success' });
    } catch (err) {
      addToast({ title: 'Upload failed', message: err.response?.data?.message, type: 'error' });
    }
  };

  // Tables & QR Handlers
  const handleCreateTable = async (e) => {
    e.preventDefault();
    try {
      const { data } = await api.post('/restaurant/tables', newTable);
      setTables((prev) => [...prev, data.table].sort((a, b) => a.tableNumber - b.tableNumber));
      setTableModal(false);
      setNewTable({ tableNumber: '', capacity: 4, floorZone: 'Main Dining' });
      addToast({ title: `Table ${data.table.tableNumber} & QR Code Created!`, type: 'success' });
    } catch (err) {
      addToast({ title: 'Could not create table', message: err.response?.data?.message, type: 'error' });
    }
  };

  const handleRegenerateQR = async (tableId) => {
    try {
      const { data } = await api.post(`/restaurant/tables/${tableId}/qr/regenerate`);
      setTables((prev) =>
        prev.map((t) => (t._id === tableId ? { ...t, qrCode: data.qrCode } : t))
      );
      addToast({ title: 'QR Token Regenerated', message: 'Old QR invalidated.', type: 'success' });
    } catch (err) {
      addToast({ title: 'Regeneration failed', message: err.response?.data?.message, type: 'error' });
    }
  };

  const handleDeleteTable = async (tableId) => {
    try {
      await api.delete(`/restaurant/tables/${tableId}`);
      setTables((prev) => prev.filter((t) => t._id !== tableId));
      addToast({ title: 'Table deleted', type: 'info' });
    } catch (err) {
      addToast({ title: 'Delete failed', message: err.response?.data?.message, type: 'error' });
    }
  };

  // Menu Handlers
  const handleCreateCategory = async (e) => {
    e.preventDefault();
    if (!categoryName.trim()) return;
    try {
      const sortOrder = (menuData.categories?.length || 0) + 1;
      const { data } = await api.post('/restaurant/categories', {
        name: categoryName.trim(),
        sortOrder,
      });
      setMenuData((m) => ({
        ...m,
        categories: [...m.categories, data.category].sort(
          (a, b) => (a.sortOrder || 0) - (b.sortOrder || 0)
        ),
      }));
      setCategoryName('');
      addToast({ title: `Category "${data.category.name}" created`, type: 'success' });
    } catch (err) {
      addToast({ title: 'Failed', message: err.response?.data?.message, type: 'error' });
    }
  };

  const openCategoryEditModal = (cat) => {
    setEditingCategory(cat);
    setCatEditForm({
      name: cat.name,
      sortOrder: cat.sortOrder ?? 0,
      isActive: cat.isActive ?? true,
    });
  };

  const handleSaveCategory = async (e) => {
    e.preventDefault();
    if (!editingCategory) return;
    try {
      const { data } = await api.patch(`/restaurant/categories/${editingCategory._id}`, {
        name: catEditForm.name.trim(),
        sortOrder: Number(catEditForm.sortOrder) || 0,
        isActive: catEditForm.isActive,
      });
      setMenuData((m) => ({
        ...m,
        categories: m.categories
          .map((c) => (c._id === editingCategory._id ? data.category : c))
          .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0)),
        items: m.items.map((it) =>
          String(it.categoryId?._id || it.categoryId) === String(editingCategory._id)
            ? { ...it, categoryId: data.category }
            : it
        ),
      }));
      setEditingCategory(null);
      addToast({ title: 'Category updated', type: 'success' });
    } catch (err) {
      addToast({ title: 'Update failed', message: err.response?.data?.message, type: 'error' });
    }
  };

  const handleDeleteCategory = async (cat) => {
    const count = menuData.items.filter(
      (i) => String(i.categoryId?._id || i.categoryId) === String(cat._id)
    ).length;
    if (count > 0) {
      addToast({
        title: `Cannot delete "${cat.name}"`,
        message: `Move or delete its ${count} dish(es) first.`,
        type: 'warning',
      });
      return;
    }
    try {
      await api.delete(`/restaurant/categories/${cat._id}`);
      setMenuData((m) => ({
        ...m,
        categories: m.categories.filter((c) => c._id !== cat._id),
      }));
      if (selectedOwnerCategory === cat._id) setSelectedOwnerCategory('all');
      addToast({ title: 'Category deleted', type: 'info' });
    } catch (err) {
      addToast({ title: 'Delete failed', message: err.response?.data?.message, type: 'error' });
    }
  };

  const openItemModal = (item = null, defaultCategoryId = null) => {
    if (item) {
      setEditingItem(item);
      setItemForm({
        name: item.name,
        description: item.description || '',
        priceINR: item.priceINR,
        categoryId: item.categoryId?._id || item.categoryId,
        isVeg: item.isVeg,
        spiceLevel: item.spiceLevel || 'Medium',
        prepTimeMins: item.prepTimeMins || 15,
        isPopular: item.isPopular,
        isAvailable: item.isAvailable ?? true,
        addOnIds: (item.addOnIds || []).map((a) => a._id || a),
        image: item.image || '',
      });
    } else {
      setEditingItem(null);
      setItemForm({
        name: '',
        description: '',
        priceINR: '',
        categoryId: defaultCategoryId || menuData.categories[0]?._id || '',
        isVeg: true,
        spiceLevel: 'Medium',
        prepTimeMins: 15,
        isPopular: false,
        isAvailable: true,
        addOnIds: [],
        image: '',
      });
    }
    setItemModal(true);
  };

  const handleSaveMenuItem = async (e) => {
    e.preventDefault();
    try {
      const payload = {
        ...itemForm,
        priceINR: Number(itemForm.priceINR),
        prepTimeMins: Number(itemForm.prepTimeMins) || 15,
      };
      if (editingItem) {
        const { data } = await api.patch(`/restaurant/menu-items/${editingItem._id}`, payload);
        setMenuData((m) => ({
          ...m,
          items: m.items.map((it) => (it._id === editingItem._id ? data.item : it)),
        }));
        addToast({ title: 'Dish updated', type: 'success' });
      } else {
        const { data } = await api.post('/restaurant/menu-items', payload);
        setMenuData((m) => ({ ...m, items: [data.item, ...m.items] }));
        addToast({ title: 'Dish added to menu', type: 'success' });
      }
      setItemModal(false);
    } catch (err) {
      addToast({ title: 'Save failed', message: err.response?.data?.message, type: 'error' });
    }
  };

  const handleMoveItemCategory = async (item, newCategoryId) => {
    try {
      const { data } = await api.patch(`/restaurant/menu-items/${item._id}`, {
        categoryId: newCategoryId,
      });
      setMenuData((m) => ({
        ...m,
        items: m.items.map((it) => (it._id === item._id ? data.item : it)),
      }));
      addToast({
        title: `Moved "${item.name}" to ${data.item.categoryId?.name || 'category'}`,
        type: 'success',
      });
    } catch (err) {
      addToast({ title: 'Move failed', message: err.response?.data?.message, type: 'error' });
    }
  };

  const toggleItemAvailability = async (item) => {
    try {
      const { data } = await api.patch(`/restaurant/menu-items/${item._id}`, {
        isAvailable: !item.isAvailable,
      });
      setMenuData((m) => ({
        ...m,
        items: m.items.map((it) => (it._id === item._id ? data.item : it)),
      }));
    } catch {
      // ignore
    }
  };

  const deleteMenuItem = async (itemId) => {
    try {
      await api.delete(`/restaurant/menu-items/${itemId}`);
      setMenuData((m) => ({ ...m, items: m.items.filter((i) => i._id !== itemId) }));
      addToast({ title: 'Dish removed', type: 'info' });
    } catch {
      // ignore
    }
  };

  const handleCreateAddOn = async (e) => {
    e.preventDefault();
    try {
      const { data } = await api.post('/restaurant/addons', {
        ...addOnForm,
        priceINR: Number(addOnForm.priceINR),
      });
      setMenuData((m) => ({ ...m, addOns: [...m.addOns, data.addOn] }));
      setAddOnForm({ name: '', priceINR: '', isVeg: true });
      addToast({ title: 'Add-on created', type: 'success' });
    } catch (err) {
      addToast({ title: 'Failed', message: err.response?.data?.message, type: 'error' });
    }
  };

  const handleDeleteAddOn = async (addOnId) => {
    try {
      await api.delete(`/restaurant/addons/${addOnId}`);
      setMenuData((m) => ({
        ...m,
        addOns: m.addOns.filter((a) => a._id !== addOnId),
      }));
      addToast({ title: 'Add-on deleted', type: 'info' });
    } catch {
      // ignore
    }
  };

  // Staff Handlers
  const handleCreateStaff = async (e) => {
    e.preventDefault();
    try {
      const { data } = await api.post('/restaurant/staff', staffForm);
      setStaff((prev) => [data.staff, ...prev]);
      setStaffModal(false);
      setStaffForm({
        name: '',
        email: '',
        password: 'Password@123',
        phone: '',
        role: 'waiter',
        shift: 'Morning',
      });
      addToast({ title: 'Staff account created', type: 'success' });
    } catch (err) {
      addToast({ title: 'Failed', message: err.response?.data?.message, type: 'error' });
    }
  };

  const toggleStaffActive = async (member) => {
    try {
      const { data } = await api.patch(`/restaurant/staff/${member._id}`, {
        isActive: !member.isActive,
      });
      setStaff((prev) => prev.map((s) => (s._id === member._id ? { ...s, ...data.staff } : s)));
      addToast({
        title: `${member.name} ${data.staff.isActive ? 'activated' : 'deactivated'}`,
        type: 'info',
      });
    } catch (err) {
      addToast({ title: 'Update failed', message: err.response?.data?.message, type: 'error' });
    }
  };

  const saveWaiterAssignments = async () => {
    if (!assignModalWaiter) return;
    try {
      const { data } = await api.post('/restaurant/staff/assign-tables', {
        waiterId: assignModalWaiter._id,
        tableIds: assignTableIds,
      });
      setStaff((prev) =>
        prev.map((s) =>
          s._id === assignModalWaiter._id ? { ...s, assignment: data.assignment } : s
        )
      );
      setAssignModalWaiter(null);
      addToast({ title: 'Table assignments saved', type: 'success' });
    } catch (err) {
      addToast({ title: 'Assignment failed', message: err.response?.data?.message, type: 'error' });
    }
  };

  // Branch Handler
  const handleCreateBranch = async (e) => {
    e.preventDefault();
    try {
      const { data } = await api.post('/restaurant/branches', branchForm);
      setBranches((prev) => [...prev, data.branch]);
      setBranchForm({ name: '', code: '', city: '', address: '', phone: '' });
      addToast({ title: 'Branch added', type: 'success' });
    } catch (err) {
      addToast({ title: 'Failed', message: err.response?.data?.message, type: 'error' });
    }
  };

  // Profile Save
  const handleSaveProfile = async (e) => {
    e.preventDefault();
    try {
      const { data } = await api.patch('/restaurant/profile', profileForm);
      setGlobalRestaurant(data.restaurant);
      setProfileForm(data.restaurant);
      addToast({ title: 'Restaurant profile updated!', type: 'success' });
    } catch (err) {
      addToast({ title: 'Save failed', message: err.response?.data?.message, type: 'error' });
    }
  };

  const metrics = overview?.metrics || {};
  const activeEntitlements = overview?.entitlements || entitlements || {};
  const activeSub = overview?.subscription || subscription || {};

  const roleLabel = ROLE_LABELS[user?.role] || 'Restaurant Owner';
  const consoleTitle = `${roleLabel} Console`;
  const consoleSubtitle =
    user?.role === 'manager'
      ? 'Operational control over tables, QR codes, digital menu, staff, and analytics'
      : 'Complete control over tables, QR codes, digital menu, staff, and analytics';

  return (
    <DashboardLayout
      title={consoleTitle}
      subtitle={consoleSubtitle}
      navItems={NAV_TABS}
      activeTab={activeTab}
      onTabChange={setActiveTab}
    >
      {loading ? (
        <DashboardSkeleton />
      ) : (
        <>
          {/* Active Subscription Plan & Service Limits Strip */}
          <div className="mb-5 bg-[#fbf8f2] border border-[#b7a89a]/60 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs shadow-sm">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="px-2.5 py-1 rounded-full bg-[#722f37] text-[#e8dcc6] font-bold">
                {activeSub?.planName || 'Starter'} Plan
              </span>
              <span className="font-semibold text-[#35251E]">
                {activeSub?.daysLeft > 0
                  ? `${activeSub.daysLeft} days remaining`
                  : 'Renewal Needed'}
              </span>
              <span className="text-[#5c4b43] hidden sm:inline">
                • Tables: <strong>{tables.length}/{activeEntitlements.maxTables || '∞'}</strong>
                {' '}• Branches: <strong>{branches.length}/{activeEntitlements.maxBranches || '∞'}</strong>
                {' '}• Staff: <strong>{staff.length}/{activeEntitlements.maxStaff || '∞'}</strong>
              </span>
            </div>
            <button
              onClick={() => setRenewModalOpen(true)}
              className="px-3.5 py-1.5 rounded-xl bg-[#D5A64A] hover:bg-[#c59638] text-[#35251E] font-bold inline-flex items-center gap-1.5 transition"
            >
              <FiCreditCard className="w-3.5 h-3.5" />
              Upgrade / Renew Plan
            </button>
          </div>
          {/* TAB 1: OVERVIEW & ANALYTICS */}
          {activeTab === 'overview' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {[
                  { label: 'Total Revenue', val: formatINR(metrics.totalRevenue), sub: `Avg Order ${formatINR(metrics.avgOrderValue)}` },
                  { label: "Today's Orders", val: metrics.todaysOrders, sub: `${metrics.pendingOrders} pending • ${metrics.completedOrders} done` },
                  { label: 'Active Tables', val: `${metrics.activeTables} / ${metrics.totalTables}`, sub: 'Live dining occupancy' },
                  { label: 'Guest Satisfaction', val: `${metrics.avgRating} ★`, sub: `${overview?.requestStats?.total || 0} service requests handled` },
                ].map((kpi) => (
                  <div
                    key={kpi.label}
                    className="bg-[#fbf8f2] border border-[#b7a89a]/50 rounded-2xl p-5 shadow-sm"
                  >
                    <p className="text-xs font-semibold uppercase tracking-wider text-[#8d7d6f]">
                      {kpi.label}
                    </p>
                    <p className="font-serif text-3xl font-bold text-[#722f37] mt-1">{kpi.val}</p>
                    <p className="text-xs text-[#5c4b43] mt-1">{kpi.sub}</p>
                  </div>
                ))}
              </div>

              {activeEntitlements.advancedAnalytics === false ? (
                <div className="bg-[#fbf8f2] border border-[#b7a89a]/60 rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-xl bg-[#e8dcc6] text-[#722f37] flex items-center justify-center shrink-0">
                      <FiLock className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="font-serif text-lg font-bold text-[#722f37]">
                        7-Day Revenue & Peak Hours Analytics Locked
                      </h3>
                      <p className="text-xs text-[#5c4b43] mt-0.5">
                        Upgrade to the Professional or Enterprise plan to unlock interactive charts, peak-hour demand heatmaps, and staff performance analytics.
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={() => setRenewModalOpen(true)}
                    className="px-4 py-2.5 rounded-xl bg-[#722f37] text-[#e8dcc6] text-xs font-semibold shrink-0 shadow-wine"
                  >
                    Upgrade Plan
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  <div className="bg-[#fbf8f2] border border-[#b7a89a]/50 rounded-2xl p-5">
                    <h3 className="font-serif text-lg font-bold text-[#722f37] mb-4">
                      7-Day Revenue Trend (INR)
                    </h3>
                    <div className="h-64">
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart data={overview?.dailyRevenue || []}>
                          <defs>
                            <linearGradient id="wineFill" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor="#722f37" stopOpacity={0.35} />
                              <stop offset="95%" stopColor="#722f37" stopOpacity={0.02} />
                            </linearGradient>
                          </defs>
                          <CartesianGrid strokeDasharray="3 3" stroke="#e8dcc6" />
                          <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#5c4b43' }} />
                          <YAxis tick={{ fontSize: 11, fill: '#5c4b43' }} />
                          <Tooltip />
                          <Area
                            type="monotone"
                            dataKey="revenue"
                            stroke="#722f37"
                            strokeWidth={2.5}
                            fill="url(#wineFill)"
                          />
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>
                  </div>

                  <div className="bg-[#fbf8f2] border border-[#b7a89a]/50 rounded-2xl p-5">
                    <h3 className="font-serif text-lg font-bold text-[#722f37] mb-4">
                      Peak Ordering Hours
                    </h3>
                    <div className="h-64">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={overview?.peakHours || []}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#e8dcc6" />
                          <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#5c4b43' }} />
                          <YAxis tick={{ fontSize: 11, fill: '#5c4b43' }} />
                          <Tooltip />
                          <Bar dataKey="orders" fill="#D5A64A" radius={[6, 6, 0, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                {/* Popular Dishes */}
                <div className="bg-[#fbf8f2] border border-[#b7a89a]/50 rounded-2xl p-5">
                  <h3 className="font-serif text-lg font-bold text-[#722f37] mb-3">
                    Most Popular Dishes
                  </h3>
                  <div className="space-y-2.5">
                    {(overview?.popularItems || []).map((dish, i) => (
                      <div
                        key={dish.name}
                        className="flex items-center justify-between p-2.5 rounded-xl bg-white border border-[#b7a89a]/35 text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="w-5 h-5 rounded-full bg-[#e8dcc6] text-[#722f37] font-bold flex items-center justify-center shrink-0">
                            {i + 1}
                          </span>
                          <VegBadge isVeg={dish.isVeg} />
                          <span className="font-semibold truncate">{dish.name}</span>
                        </div>
                        <span className="font-bold text-[#722f37] shrink-0">
                          {dish.quantity} sold
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Staff Performance & Request Stats */}
                <div className="bg-[#fbf8f2] border border-[#b7a89a]/50 rounded-2xl p-5">
                  <h3 className="font-serif text-lg font-bold text-[#722f37] mb-3">
                    Waiter Performance & SLA
                  </h3>
                  <div className="space-y-2.5">
                    {(overview?.staffPerformance || []).map((w) => (
                      <div
                        key={w._id}
                        className="p-3 rounded-xl bg-white border border-[#b7a89a]/35 flex items-center justify-between text-xs"
                      >
                        <div>
                          <p className="font-bold text-[#35251E]">{w.name}</p>
                          <p className="text-[#5c4b43]">
                            {w.completed} completed / {w.handled} assigned
                          </p>
                        </div>
                        <StatusBadge status={w.isAvailable ? 'available' : 'cleaning'} />
                      </div>
                    ))}
                  </div>
                  <div className="mt-4 pt-3 border-t border-[#b7a89a]/30 text-xs flex justify-between text-[#5c4b43]">
                    <span>Escalated Requests:</span>
                    <strong className="text-[#722f37]">{overview?.requestStats?.escalated || 0}</strong>
                  </div>
                </div>

                {/* Guest Feedback */}
                <div className="bg-[#fbf8f2] border border-[#b7a89a]/50 rounded-2xl p-5">
                  <h3 className="font-serif text-lg font-bold text-[#722f37] mb-3">
                    Recent Guest Reviews
                  </h3>
                  <div className="space-y-2.5 max-h-72 overflow-y-auto">
                    {(overview?.reviews || []).map((rev) => (
                      <div
                        key={rev._id}
                        className="p-3 rounded-xl bg-white border border-[#b7a89a]/35 text-xs"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-bold">{rev.customerName}</span>
                          <span className="text-[#D5A64A] font-bold inline-flex items-center gap-0.5">
                            {rev.rating} <FiStar className="w-3 h-3 fill-current" />
                          </span>
                        </div>
                        <p className="text-[#5c4b43] mt-1">{rev.comment}</p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: TABLES & QR MANAGEMENT */}
          {activeTab === 'tables' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-serif text-xl font-bold text-[#722f37]">
                    Smart Table & QR Code Management
                  </h2>
                  <p className="text-xs text-[#5c4b43]">
                    Every table gets an isolated, dynamic QR code linked to its live menu & service desk.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() => {
                      if (activeEntitlements.pdfAndZipQr === false) {
                        addToast({
                          title: 'Upgrade Required',
                          message: 'Bulk ZIP QR export is included in Professional & Enterprise plans.',
                          type: 'info',
                        });
                        setRenewModalOpen(true);
                        return;
                      }
                      downloadAuthenticatedFile(
                        '/restaurant/qr/download-all',
                        `${profileForm?.slug || 'restaurant'}-all-qrs.zip`
                      );
                    }}
                    className="px-4 py-2.5 rounded-xl bg-[#e8dcc6] hover:bg-[#b7a89a]/40 border border-[#b7a89a] text-[#35251E] text-xs font-semibold inline-flex items-center gap-2"
                  >
                    {activeEntitlements.pdfAndZipQr === false ? (
                      <FiLock className="w-3.5 h-3.5 text-[#722f37]" />
                    ) : (
                      <FiDownload className="w-4 h-4" />
                    )}
                    Download All (ZIP)
                  </button>
                  <button
                    onClick={() => {
                      if (activeEntitlements.maxTables && tables.length >= activeEntitlements.maxTables) {
                        addToast({
                          title: 'Table Limit Reached',
                          message: `Your ${activeSub?.planName || 'current'} plan supports up to ${activeEntitlements.maxTables} tables.`,
                          type: 'info',
                        });
                        setRenewModalOpen(true);
                        return;
                      }
                      setTableModal(true);
                    }}
                    className="px-4 py-2.5 rounded-xl bg-[#722f37] hover:bg-[#592128] text-[#e8dcc6] text-xs font-semibold inline-flex items-center gap-2 shadow-wine"
                  >
                    <FiPlus className="w-4 h-4" /> Add Table
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                {tables.map((t) => (
                  <div
                    key={t._id}
                    className="bg-[#fbf8f2] border border-[#b7a89a]/55 rounded-2xl p-4 flex flex-col justify-between gap-3 shadow-sm"
                  >
                    <div className="flex items-start justify-between">
                      <div>
                        <h3 className="font-serif text-xl font-bold text-[#722f37]">
                          Table {t.tableNumber}
                        </h3>
                        <p className="text-xs text-[#5c4b43]">
                          {t.floorZone} • {t.capacity} Seats
                        </p>
                      </div>
                      <StatusBadge status={t.status} />
                    </div>

                    {t.qrCode?.qrDataUrl && (
                      <div className="bg-white rounded-xl p-3 border border-[#b7a89a]/40 flex flex-col items-center">
                        <img
                          src={t.qrCode.qrDataUrl}
                          alt={`Table ${t.tableNumber} QR`}
                          className="w-36 h-36 object-contain"
                        />
                        <p className="text-[10px] text-[#8d7d6f] mt-1 truncate max-w-full">
                          Scans: {t.qrCode.scanCount} • v{t.qrCode.version}
                        </p>
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                      <button
                        onClick={() =>
                          downloadAuthenticatedFile(
                            `/restaurant/tables/${t._id}/qr/download?format=png`,
                            `table-${t.tableNumber}-qr.png`
                          )
                        }
                        className="py-2 px-2.5 rounded-lg bg-white border border-[#b7a89a]/60 hover:border-[#722f37] font-semibold inline-flex items-center justify-center gap-1"
                      >
                        <FiDownload className="w-3 h-3" /> PNG
                      </button>
                      <button
                        onClick={() => {
                          if (activeEntitlements.pdfAndZipQr === false) {
                            addToast({
                              title: 'Pro+ Plan Feature',
                              message: 'Printable PDF table cards require Professional or Enterprise.',
                              type: 'info',
                            });
                            setRenewModalOpen(true);
                            return;
                          }
                          downloadAuthenticatedFile(
                            `/restaurant/tables/${t._id}/qr/download?format=pdf`,
                            `table-${t.tableNumber}-card.pdf`
                          );
                        }}
                        className="py-2 px-2.5 rounded-lg bg-white border border-[#b7a89a]/60 hover:border-[#722f37] font-semibold inline-flex items-center justify-center gap-1"
                      >
                        {activeEntitlements.pdfAndZipQr === false ? (
                          <FiLock className="w-3 h-3 text-[#722f37]" />
                        ) : (
                          <FiPrinter className="w-3 h-3" />
                        )}{' '}
                        PDF Card
                      </button>
                      <button
                        onClick={() => setPreviewQrTable(t)}
                        className="py-2 px-2.5 rounded-lg bg-[#e8dcc6]/70 hover:bg-[#e8dcc6] font-semibold inline-flex items-center justify-center gap-1"
                      >
                        <FiExternalLink className="w-3 h-3" /> Open Menu
                      </button>
                      <button
                        onClick={() => handleRegenerateQR(t._id)}
                        className="py-2 px-2.5 rounded-lg bg-[#e8dcc6]/70 hover:bg-[#e8dcc6] font-semibold inline-flex items-center justify-center gap-1"
                      >
                        <FiRefreshCw className="w-3 h-3" /> Regen QR
                      </button>
                    </div>

                    <button
                      onClick={() => handleDeleteTable(t._id)}
                      className="text-[11px] text-red-700 hover:underline inline-flex items-center justify-center gap-1 pt-1"
                    >
                      <FiTrash2 className="w-3 h-3" /> Delete Table
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 3: MENU & ADD-ONS (Category-Organized Manager) */}
          {activeTab === 'menu' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-serif text-xl font-bold text-[#722f37]">
                    Digital Menu, Categories & Add-Ons
                  </h2>
                  <p className="text-xs text-[#5c4b43]">
                    Organize dishes by category, update INR pricing, toggle availability, or add new categories.
                  </p>
                </div>
                <button
                  onClick={() =>
                    openItemModal(
                      null,
                      selectedOwnerCategory !== 'all' ? selectedOwnerCategory : null
                    )
                  }
                  className="px-4 py-2.5 rounded-xl bg-[#722f37] text-[#e8dcc6] text-xs font-semibold inline-flex items-center gap-1.5 shadow-wine"
                >
                  <FiPlus className="w-4 h-4" /> Add New Dish
                </button>
              </div>

              {/* Categories & Search Bar */}
              <div className="bg-[#fbf8f2] border border-[#b7a89a]/50 rounded-2xl p-4 space-y-4">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <form onSubmit={handleCreateCategory} className="flex gap-2 flex-1 max-w-md">
                    <input
                      value={categoryName}
                      onChange={(e) => setCategoryName(e.target.value)}
                      placeholder="New category (e.g., Soups, Roti & Naan, Chinese)"
                      className="flex-1 px-3 py-2 rounded-xl bg-white border border-[#b7a89a]/60 text-xs"
                    />
                    <button className="px-4 py-2 rounded-xl bg-[#722f37] text-[#e8dcc6] text-xs font-semibold whitespace-nowrap">
                      + Add Category
                    </button>
                  </form>

                  <div className="relative flex-1 max-w-xs">
                    <FiSearch className="w-4 h-4 text-[#8d7d6f] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      value={menuSearch}
                      onChange={(e) => setMenuSearch(e.target.value)}
                      placeholder="Search dishes in menu..."
                      className="w-full pl-9 pr-3 py-2 rounded-xl bg-white border border-[#b7a89a]/60 text-xs"
                    />
                  </div>
                </div>

                {/* Category Filter Pills */}
                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() => setSelectedOwnerCategory('all')}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-semibold border transition ${
                      selectedOwnerCategory === 'all'
                        ? 'bg-[#722f37] text-[#e8dcc6] border-[#722f37]'
                        : 'bg-white text-[#35251E] border-[#b7a89a]/50 hover:border-[#722f37]'
                    }`}
                  >
                    All Categories ({menuData.items.length})
                  </button>
                  {menuData.categories.map((c) => {
                    const count = menuData.items.filter(
                      (it) => String(it.categoryId?._id || it.categoryId) === String(c._id)
                    ).length;
                    return (
                      <button
                        key={c._id}
                        onClick={() => setSelectedOwnerCategory(c._id)}
                        className={`px-3.5 py-1.5 rounded-full text-xs font-semibold border transition inline-flex items-center gap-1.5 ${
                          selectedOwnerCategory === c._id
                            ? 'bg-[#722f37] text-[#e8dcc6] border-[#722f37]'
                            : 'bg-white text-[#35251E] border-[#b7a89a]/50 hover:border-[#722f37]'
                        } ${!c.isActive ? 'opacity-60' : ''}`}
                      >
                        <span>{c.name}</span>
                        <span className="text-[10px] opacity-80">({count})</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Dishes Grouped Inside Category Sections */}
              <div className="space-y-6">
                {menuData.categories
                  .filter((c) =>
                    selectedOwnerCategory === 'all' ? true : String(c._id) === selectedOwnerCategory
                  )
                  .map((cat) => {
                    const catItems = menuData.items
                      .filter((it) => String(it.categoryId?._id || it.categoryId) === String(cat._id))
                      .filter((it) =>
                        menuSearch.trim()
                          ? it.name.toLowerCase().includes(menuSearch.toLowerCase()) ||
                            (it.description || '').toLowerCase().includes(menuSearch.toLowerCase())
                          : true
                      );

                    return (
                      <div
                        key={cat._id}
                        className="bg-[#fbf8f2] border border-[#b7a89a]/50 rounded-2xl p-4 sm:p-5 space-y-4"
                      >
                        {/* Category Header */}
                        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#b7a89a]/35">
                          <div className="flex items-center gap-2.5 flex-wrap">
                            <h3 className="font-serif text-lg sm:text-xl font-bold text-[#722f37]">
                              {cat.name}
                            </h3>
                            <span className="px-2.5 py-0.5 rounded-full bg-[#e8dcc6] text-[#722f37] text-xs font-bold">
                              {catItems.length} dish{catItems.length === 1 ? '' : 'es'}
                            </span>
                            {!cat.isActive && (
                              <span className="px-2 py-0.5 rounded-full bg-stone-200 text-stone-700 text-[10px] font-bold">
                                Hidden from Guests
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <button
                              onClick={() => openCategoryEditModal(cat)}
                              className="px-3 py-1.5 rounded-xl bg-white border border-[#b7a89a]/60 hover:border-[#722f37] font-semibold text-[#35251E] inline-flex items-center gap-1"
                            >
                              <FiEdit2 className="w-3.5 h-3.5" /> Edit Category
                            </button>
                            <button
                              onClick={() => handleDeleteCategory(cat)}
                              className="px-3 py-1.5 rounded-xl bg-white border border-red-200 text-red-700 hover:bg-red-50 font-semibold inline-flex items-center gap-1"
                            >
                              <FiTrash2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => openItemModal(null, cat._id)}
                              className="px-3.5 py-1.5 rounded-xl bg-[#722f37] text-[#e8dcc6] font-semibold inline-flex items-center gap-1"
                            >
                              <FiPlus className="w-3.5 h-3.5" /> Add Dish
                            </button>
                          </div>
                        </div>

                        {catItems.length === 0 ? (
                          <div className="p-6 text-center bg-white rounded-xl border border-dashed border-[#b7a89a]/60 text-xs text-[#5c4b43]">
                            No dishes in <strong>{cat.name}</strong>
                            {menuSearch ? ' matching your search.' : ' yet.'}{' '}
                            <button
                              onClick={() => openItemModal(null, cat._id)}
                              className="text-[#722f37] font-semibold hover:underline"
                            >
                              Add one now →
                            </button>
                          </div>
                        ) : (
                          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
                            {catItems.map((item) => (
                              <div
                                key={item._id}
                                className="bg-white border border-[#b7a89a]/45 rounded-2xl p-3.5 flex flex-col justify-between gap-3 shadow-sm"
                              >
                                <div className="flex gap-3">
                                  <img
                                    src={
                                      item.image ||
                                      'https://images.unsplash.com/photo-1546833999-b9f581a1996d?auto=format&fit=crop&w=300&q=80'
                                    }
                                    alt={item.name}
                                    className="w-20 h-20 rounded-xl object-cover shrink-0 bg-[#e8dcc6]"
                                  />
                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-center justify-between gap-1.5">
                                      <div className="flex items-center gap-1.5">
                                        <VegBadge isVeg={item.isVeg} />
                                        <span className="text-[10px] font-semibold text-[#8d7d6f]">
                                          {item.spiceLevel} • {item.prepTimeMins}m
                                        </span>
                                      </div>
                                      {item.isPopular && (
                                        <span className="px-1.5 py-0.5 rounded bg-[#D5A64A]/30 text-[#35251E] text-[9px] font-bold">
                                          POPULAR
                                        </span>
                                      )}
                                    </div>
                                    <h4 className="font-serif font-bold text-base text-[#35251E] truncate mt-0.5">
                                      {item.name}
                                    </h4>
                                    <p className="font-bold text-sm text-[#722f37]">
                                      {formatINR(item.priceINR)}
                                    </p>
                                  </div>
                                </div>

                                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#b7a89a]/30 text-xs">
                                  <div className="flex items-center gap-1.5">
                                    <button
                                      onClick={() => toggleItemAvailability(item)}
                                      className={`px-2.5 py-1 rounded-full font-semibold ${
                                        item.isAvailable
                                          ? 'bg-emerald-100 text-emerald-800'
                                          : 'bg-red-100 text-red-800'
                                      }`}
                                    >
                                      {item.isAvailable ? 'Available' : 'Sold Out'}
                                    </button>
                                    <select
                                      value={String(item.categoryId?._id || item.categoryId)}
                                      onChange={(e) => handleMoveItemCategory(item, e.target.value)}
                                      title="Move dish to another category"
                                      className="px-2 py-1 rounded-lg bg-[#fbf8f2] border border-[#b7a89a]/60 text-[11px] max-w-[115px]"
                                    >
                                      {menuData.categories.map((optCat) => (
                                        <option key={optCat._id} value={optCat._id}>
                                          {optCat.name}
                                        </option>
                                      ))}
                                    </select>
                                  </div>

                                  <div className="flex gap-2">
                                    <button
                                      onClick={() => openItemModal(item)}
                                      className="text-[#722f37] font-semibold hover:underline"
                                    >
                                      Edit
                                    </button>
                                    <button
                                      onClick={() => deleteMenuItem(item._id)}
                                      className="text-red-700 font-semibold hover:underline"
                                    >
                                      Delete
                                    </button>
                                  </div>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
              </div>

              {/* Add-ons Section */}
              <div className="bg-[#fbf8f2] border border-[#b7a89a]/50 rounded-2xl p-4">
                <p className="text-xs font-bold uppercase tracking-wider text-[#722f37] mb-3">
                  Customizations & Add-Ons
                </p>
                <div className="flex flex-wrap gap-2 mb-3">
                  {menuData.addOns.map((a) => (
                    <span
                      key={a._id}
                      className="px-3 py-1.5 rounded-xl bg-white border border-[#b7a89a]/50 text-xs font-medium inline-flex items-center gap-2"
                    >
                      <span>
                        {a.name} (+{formatINR(a.priceINR)})
                      </span>
                      <button
                        type="button"
                        onClick={() => handleDeleteAddOn(a._id)}
                        className="text-red-600 hover:text-red-800"
                        title="Delete add-on"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
                <form onSubmit={handleCreateAddOn} className="flex flex-wrap gap-2 max-w-lg">
                  <input
                    required
                    value={addOnForm.name}
                    onChange={(e) => setAddOnForm((f) => ({ ...f, name: e.target.value }))}
                    placeholder="Add-on name"
                    className="flex-1 px-3 py-2 rounded-xl bg-white border border-[#b7a89a]/60 text-xs"
                  />
                  <input
                    required
                    type="number"
                    value={addOnForm.priceINR}
                    onChange={(e) => setAddOnForm((f) => ({ ...f, priceINR: e.target.value }))}
                    placeholder="Price ₹"
                    className="w-28 px-3 py-2 rounded-xl bg-white border border-[#b7a89a]/60 text-xs"
                  />
                  <button className="px-4 py-2 rounded-xl bg-[#722f37] text-[#e8dcc6] text-xs font-semibold">
                    Add
                  </button>
                </form>
              </div>
            </div>
          )}

          {/* TAB 4: STAFF MANAGEMENT */}
          {activeTab === 'staff' && (
            <div className="space-y-5">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="font-serif text-xl font-bold text-[#722f37]">
                    Staff, Roles & Table Assignments
                  </h2>
                  <p className="text-xs text-[#5c4b43]">
                    Add waiters, receptionists, and kitchen chefs with role-based permissions.
                  </p>
                </div>
                <button
                  onClick={() => {
                    if (activeEntitlements.maxStaff && staff.length >= activeEntitlements.maxStaff) {
                      addToast({
                        title: 'Staff Limit Reached',
                        message: `Your ${activeSub?.planName || 'current'} plan allows up to ${activeEntitlements.maxStaff} staff accounts.`,
                        type: 'info',
                      });
                      setRenewModalOpen(true);
                      return;
                    }
                    setStaffModal(true);
                  }}
                  className="px-4 py-2.5 rounded-xl bg-[#722f37] text-[#e8dcc6] text-xs font-semibold inline-flex items-center gap-1.5 shadow-wine"
                >
                  <FiPlus className="w-4 h-4" /> Add Staff Member
                </button>
              </div>

              <div className="bg-[#fbf8f2] border border-[#b7a89a]/50 rounded-2xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#e8dcc6]/70 text-[#722f37] uppercase tracking-wider">
                      <tr>
                        <th className="px-4 py-3">Name</th>
                        <th className="px-4 py-3">Role</th>
                        <th className="px-4 py-3">Shift</th>
                        <th className="px-4 py-3">Assigned Tables</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#b7a89a]/30 bg-white">
                      {staff.map((member) => (
                        <tr key={member._id}>
                          <td className="px-4 py-3">
                            <p className="font-bold text-[#35251E]">{member.name}</p>
                            <p className="text-[#5c4b43]">{member.email}</p>
                          </td>
                          <td className="px-4 py-3 capitalize font-semibold text-[#722f37]">
                            {member.role.replace('_', ' ')}
                          </td>
                          <td className="px-4 py-3">{member.shift}</td>
                          <td className="px-4 py-3">
                            {member.role === 'waiter' ? (
                              <button
                                onClick={() => {
                                  setAssignModalWaiter(member);
                                  setAssignTableIds(
                                    member.assignment?.tableIds?.map((t) => t._id || t) || []
                                  );
                                }}
                                className="text-[#722f37] font-semibold hover:underline"
                              >
                                {member.assignment?.tableIds?.length
                                  ? member.assignment.tableIds
                                      .map((t) => `T${t.tableNumber || '?'}`)
                                      .join(', ')
                                  : 'Assign Tables'}
                              </button>
                            ) : (
                              <span className="text-[#8d7d6f]">All Floor</span>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <StatusBadge status={member.isActive ? 'active' : 'suspended'} />
                          </td>
                          <td className="px-4 py-3 text-right">
                            <button
                              onClick={() => toggleStaffActive(member)}
                              className="px-3 py-1 rounded-lg bg-[#e8dcc6] hover:bg-[#b7a89a]/50 font-semibold"
                            >
                              {member.isActive ? 'Deactivate' : 'Activate'}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* TAB 4B: WAITER ATTENDANCE REPORT */}
          {activeTab === 'attendance' && (
            <WaiterAttendanceReport refreshTrigger={staff.length} />
          )}

          {/* TAB 5: FINANCIALS & DATE-RANGE BILLS */}
          {activeTab === 'financials' && (
            <div className="space-y-6">
              {/* Timeframe Selector & Export Bar */}
              <div className="bg-[#fbf8f2] border border-[#b7a89a]/50 rounded-2xl p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-serif text-xl font-bold text-[#722f37]">
                      Customer Bills & Tax Invoices
                    </h2>
                    <p className="text-xs text-[#5c4b43]">
                      View settled restaurant bills across last 7 days, 15 days, 30 days, 90 days, 1 year, or custom dates.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => loadFilteredBills()}
                      className="px-3 py-2 rounded-xl bg-white border border-[#b7a89a]/60 text-xs font-semibold text-[#722f37] hover:bg-[#e8dcc6]/50 inline-flex items-center gap-1.5"
                    >
                      <FiRefreshCw className={`w-3.5 h-3.5 ${loadingBills ? 'animate-spin' : ''}`} />
                      Refresh
                    </button>
                    <button
                      type="button"
                      onClick={handleExportBillsCsv}
                      disabled={!(financials.invoices?.length > 0)}
                      className="px-3.5 py-2 rounded-xl bg-[#722f37] hover:bg-[#592128] text-[#e8dcc6] text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <FiDownload className="w-3.5 h-3.5" />
                      Export CSV
                    </button>
                  </div>
                </div>

                {/* Preset Duration Pills */}
                <div className="flex flex-wrap items-center gap-2">
                  {[
                    { key: '7d', label: 'Last 7 Days' },
                    { key: '15d', label: 'Last 15 Days' },
                    { key: '30d', label: 'Last 30 Days' },
                    { key: '90d', label: 'Last 90 Days' },
                    { key: '1y', label: 'Last 1 Year' },
                    { key: 'all', label: 'All Bills' },
                  ].map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => handleBillRangeSelect(opt.key)}
                      className={`px-3.5 py-1.5 rounded-full text-xs font-semibold border transition ${
                        billRange === opt.key
                          ? 'bg-[#722f37] text-[#e8dcc6] border-[#722f37] shadow-xs'
                          : 'bg-white text-[#35251E] border-[#b7a89a]/60 hover:border-[#722f37]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                {/* Custom Date & Payment Method Filters */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs pt-1">
                  <div>
                    <label className="font-semibold text-[#5c4b43] block mb-1">From Date</label>
                    <input
                      type="date"
                      value={billDateFrom}
                      onChange={(e) => {
                        const val = e.target.value;
                        setBillDateFrom(val);
                        setBillRange('custom');
                        loadFilteredBills('custom', val, billDateTo, billMethod);
                      }}
                      className="w-full px-3 py-2 rounded-xl bg-white border border-[#b7a89a]/60"
                    />
                  </div>
                  <div>
                    <label className="font-semibold text-[#5c4b43] block mb-1">To Date</label>
                    <input
                      type="date"
                      value={billDateTo}
                      onChange={(e) => {
                        const val = e.target.value;
                        setBillDateTo(val);
                        setBillRange('custom');
                        loadFilteredBills('custom', billDateFrom, val, billMethod);
                      }}
                      className="w-full px-3 py-2 rounded-xl bg-white border border-[#b7a89a]/60"
                    />
                  </div>
                  <div>
                    <label className="font-semibold text-[#5c4b43] block mb-1">Payment Method</label>
                    <select
                      value={billMethod}
                      onChange={(e) => {
                        const val = e.target.value;
                        setBillMethod(val);
                        loadFilteredBills(billRange, billDateFrom, billDateTo, val);
                      }}
                      className="w-full px-3 py-2 rounded-xl bg-white border border-[#b7a89a]/60 font-medium"
                    >
                      <option value="all">All Methods</option>
                      <option value="razorpay">Online (Razorpay)</option>
                      <option value="cash">Cash</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* Range Totals */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-[#fbf8f2] border border-[#b7a89a]/50 rounded-2xl p-4">
                  <p className="text-xs text-[#8d7d6f] font-semibold">Bills Issued</p>
                  <p className="font-serif text-2xl font-bold text-[#722f37] mt-1">
                    {financials.summary?.billCount ?? financials.invoices?.length ?? 0}
                  </p>
                </div>
                <div className="bg-[#fbf8f2] border border-[#b7a89a]/50 rounded-2xl p-4">
                  <p className="text-xs text-[#8d7d6f] font-semibold">Total Billed Amount</p>
                  <p className="font-serif text-2xl font-bold text-[#722f37] mt-1">
                    {formatINR(financials.summary?.totalBilledINR ?? 0)}
                  </p>
                </div>
                <div className="bg-[#fbf8f2] border border-[#b7a89a]/50 rounded-2xl p-4">
                  <p className="text-xs text-[#8d7d6f] font-semibold">Online (Razorpay) Settled</p>
                  <p className="font-serif text-2xl font-bold text-[#722f37] mt-1">
                    {formatINR(financials.summary?.onlinePaidINR ?? 0)}
                  </p>
                </div>
                <div className="bg-[#fbf8f2] border border-[#b7a89a]/50 rounded-2xl p-4">
                  <p className="text-xs text-[#8d7d6f] font-semibold">Cash Settled</p>
                  <p className="font-serif text-2xl font-bold text-[#722f37] mt-1">
                    {formatINR(financials.summary?.cashPaidINR ?? 0)}
                  </p>
                </div>
              </div>

              {/* Bills Table */}
              <div className="bg-[#fbf8f2] border border-[#b7a89a]/50 rounded-2xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#e8dcc6]/70 text-[#722f37] uppercase">
                      <tr>
                        <th className="px-4 py-3">Bill #</th>
                        <th className="px-4 py-3">Table</th>
                        <th className="px-4 py-3">Order #</th>
                        <th className="px-4 py-3">Subtotal</th>
                        <th className="px-4 py-3">GST + Svc</th>
                        <th className="px-4 py-3">Total (INR)</th>
                        <th className="px-4 py-3">Method</th>
                        <th className="px-4 py-3">Date & Time</th>
                        <th className="px-4 py-3 text-right">Details</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#b7a89a]/30 bg-white">
                      {(financials.invoices || []).map((inv) => (
                        <tr key={inv._id}>
                          <td className="px-4 py-3 font-bold text-[#722f37]">
                            {inv.invoiceNumber}
                          </td>
                          <td className="px-4 py-3">Table {inv.tableNumber}</td>
                          <td className="px-4 py-3 font-mono text-[#5c4b43]">
                            {inv.orderId?.orderNumber || '—'}
                          </td>
                          <td className="px-4 py-3">{formatINR(inv.subtotalINR)}</td>
                          <td className="px-4 py-3 text-[#5c4b43]">
                            {formatINR(
                              (inv.cgstINR || 0) + (inv.sgstINR || 0) + (inv.serviceChargeINR || 0)
                            )}
                          </td>
                          <td className="px-4 py-3 font-bold text-[#35251E]">
                            {formatINR(inv.grandTotalINR)}
                          </td>
                          <td className="px-4 py-3 uppercase font-semibold text-[#5c4b43]">
                            {inv.paymentMethod || 'razorpay'}
                          </td>
                          <td className="px-4 py-3 text-[#5c4b43]">
                            {new Date(inv.issuedAt || inv.createdAt).toLocaleString()}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              onClick={() => setPreviewInvoice(inv)}
                              className="px-3 py-1.5 rounded-lg bg-[#e8dcc6] hover:bg-[#d6c5a7] text-[#722f37] font-semibold inline-flex items-center gap-1"
                            >
                              <FiFileText className="w-3.5 h-3.5" /> View
                            </button>
                          </td>
                        </tr>
                      ))}
                      {(financials.invoices || []).length === 0 && (
                        <tr>
                          <td colSpan={9} className="px-4 py-8 text-center text-[#5c4b43]">
                            No bills found for the selected timeframe.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* TAB 6: BRANCHES */}
          {activeTab === 'branches' && (
            <div className="space-y-5">
              <h2 className="font-serif text-xl font-bold text-[#722f37]">Multi-Branch Locations</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {branches.map((b) => (
                  <div
                    key={b._id}
                    className="bg-[#fbf8f2] border border-[#b7a89a]/50 rounded-2xl p-5 space-y-2"
                  >
                    <div className="flex items-center justify-between">
                      <span className="px-2.5 py-0.5 rounded-full bg-[#722f37] text-[#e8dcc6] text-[10px] font-bold">
                        {b.code}
                      </span>
                      {b.isMain && <StatusBadge status="active" />}
                    </div>
                    <h4 className="font-serif text-lg font-bold text-[#35251E]">{b.name}</h4>
                    <p className="text-xs text-[#5c4b43]">{b.address || b.city}</p>
                    <p className="text-xs text-[#722f37] font-medium">{b.phone}</p>
                  </div>
                ))}
              </div>

              {activeEntitlements.multiBranch === false ? (
                <div className="bg-[#fbf8f2] border border-[#b7a89a]/60 rounded-2xl p-6 max-w-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-xl bg-[#e8dcc6] text-[#722f37] flex items-center justify-center shrink-0">
                      <FiLock className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="font-serif text-base font-bold text-[#722f37]">
                        Add More Branches (Professional / Enterprise)
                      </h3>
                      <p className="text-xs text-[#5c4b43] mt-0.5">
                        Your Starter plan includes 1 branch. Upgrade to add multiple branches with centralized reporting.
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={() => setRenewModalOpen(true)}
                    className="px-4 py-2.5 rounded-xl bg-[#722f37] text-[#e8dcc6] text-xs font-semibold shrink-0"
                  >
                    Upgrade Plan
                  </button>
                </div>
              ) : (
                <form
                  onSubmit={handleCreateBranch}
                  className="bg-[#fbf8f2] border border-[#b7a89a]/50 rounded-2xl p-5 max-w-2xl space-y-3"
                >
                  <h3 className="font-serif text-base font-bold text-[#722f37]">Add New Branch</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <input
                      required
                      value={branchForm.name}
                      onChange={(e) => setBranchForm((f) => ({ ...f, name: e.target.value }))}
                      placeholder="Branch Name"
                      className="px-3.5 py-2.5 rounded-xl bg-white border border-[#b7a89a]/60 text-xs"
                    />
                    <input
                      value={branchForm.code}
                      onChange={(e) => setBranchForm((f) => ({ ...f, code: e.target.value }))}
                      placeholder="Branch Code (e.g., DEL-CP)"
                      className="px-3.5 py-2.5 rounded-xl bg-white border border-[#b7a89a]/60 text-xs"
                    />
                    <input
                      value={branchForm.city}
                      onChange={(e) => setBranchForm((f) => ({ ...f, city: e.target.value }))}
                      placeholder="City"
                      className="px-3.5 py-2.5 rounded-xl bg-white border border-[#b7a89a]/60 text-xs"
                    />
                    <input
                      value={branchForm.phone}
                      onChange={(e) => setBranchForm((f) => ({ ...f, phone: e.target.value }))}
                      placeholder="Phone"
                      className="px-3.5 py-2.5 rounded-xl bg-white border border-[#b7a89a]/60 text-xs"
                    />
                  </div>
                  <button className="px-5 py-2.5 rounded-xl bg-[#722f37] text-[#e8dcc6] text-xs font-semibold">
                    Create Branch
                  </button>
                </form>
              )}
            </div>
          )}

          {/* TAB 7: SETTINGS */}
          {activeTab === 'settings' && profileForm && (
            <form
              onSubmit={handleSaveProfile}
              className="bg-[#fbf8f2] border border-[#b7a89a]/50 rounded-2xl p-6 max-w-3xl space-y-4"
            >
              <h2 className="font-serif text-xl font-bold text-[#722f37]">
                Restaurant Branding & Tax Configuration
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div>
                  <label className="font-semibold block mb-1">Restaurant Name</label>
                  <input
                    value={profileForm.name || ''}
                    onChange={(e) => setProfileForm((p) => ({ ...p, name: e.target.value }))}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#b7a89a]/60"
                  />
                </div>
                <div>
                  <label className="font-semibold block mb-1">Tagline</label>
                  <input
                    value={profileForm.tagline || ''}
                    onChange={(e) => setProfileForm((p) => ({ ...p, tagline: e.target.value }))}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#b7a89a]/60"
                  />
                </div>
                <div>
                  <label className="font-semibold block mb-1">GST Rate (%)</label>
                  <input
                    type="number"
                    value={profileForm.taxRatePercent ?? 5}
                    onChange={(e) =>
                      setProfileForm((p) => ({ ...p, taxRatePercent: Number(e.target.value) }))
                    }
                    className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#b7a89a]/60"
                  />
                </div>
                <div>
                  <label className="font-semibold block mb-1">Service Charge (%)</label>
                  <input
                    type="number"
                    value={profileForm.serviceChargePercent ?? 5}
                    onChange={(e) =>
                      setProfileForm((p) => ({
                        ...p,
                        serviceChargePercent: Number(e.target.value),
                      }))
                    }
                    className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#b7a89a]/60"
                  />
                </div>
                <div>
                  <label className="font-semibold block mb-1">Logo Upload</label>
                  <label className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-white border border-[#b7a89a]/60 cursor-pointer">
                    <FiUpload className="w-4 h-4 text-[#722f37]" />
                    <span>Upload Logo Image</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) =>
                        handleUploadImage(e.target.files?.[0], (url) =>
                          setProfileForm((p) => ({ ...p, logo: url }))
                        )
                      }
                    />
                  </label>
                </div>
                <div>
                  <label className="font-semibold block mb-1">GSTIN</label>
                  <input
                    value={profileForm.gstNumber || ''}
                    onChange={(e) => setProfileForm((p) => ({ ...p, gstNumber: e.target.value }))}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#b7a89a]/60"
                  />
                </div>
              </div>

              <button className="px-6 py-3 rounded-xl bg-[#722f37] text-[#e8dcc6] text-xs font-semibold shadow-wine">
                Save Restaurant Settings
              </button>
            </form>
          )}
        </>
      )}

      {/* Add Table Modal */}
      <Modal isOpen={tableModal} onClose={() => setTableModal(false)} title="Add Smart QR Table">
        <form onSubmit={handleCreateTable} className="space-y-4">
          <div>
            <label className="text-xs font-semibold block mb-1">Table Number</label>
            <input
              type="number"
              required
              min={1}
              value={newTable.tableNumber}
              onChange={(e) => setNewTable((t) => ({ ...t, tableNumber: e.target.value }))}
              className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#b7a89a]/60 text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold block mb-1">Capacity</label>
              <input
                type="number"
                min={1}
                value={newTable.capacity}
                onChange={(e) => setNewTable((t) => ({ ...t, capacity: e.target.value }))}
                className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#b7a89a]/60 text-sm"
              />
            </div>
            <div>
              <label className="text-xs font-semibold block mb-1">Floor Zone</label>
              <input
                value={newTable.floorZone}
                onChange={(e) => setNewTable((t) => ({ ...t, floorZone: e.target.value }))}
                className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#b7a89a]/60 text-sm"
              />
            </div>
          </div>
          <button className="w-full py-3 rounded-xl bg-[#722f37] text-[#e8dcc6] text-sm font-semibold">
            Create Table & Generate QR Code
          </button>
        </form>
      </Modal>

      {/* Edit Category Modal */}
      <Modal
        isOpen={Boolean(editingCategory)}
        onClose={() => setEditingCategory(null)}
        title={`Edit Category • ${editingCategory?.name || ''}`}
      >
        <form onSubmit={handleSaveCategory} className="space-y-3.5 text-xs">
          <div>
            <label className="font-semibold block mb-1">Category Name</label>
            <input
              required
              value={catEditForm.name}
              onChange={(e) => setCatEditForm((f) => ({ ...f, name: e.target.value }))}
              className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#b7a89a]/60"
            />
          </div>
          <div>
            <label className="font-semibold block mb-1">Display Order (1 = first)</label>
            <input
              type="number"
              value={catEditForm.sortOrder}
              onChange={(e) => setCatEditForm((f) => ({ ...f, sortOrder: e.target.value }))}
              className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#b7a89a]/60"
            />
          </div>
          <label className="flex items-center gap-2 font-semibold">
            <input
              type="checkbox"
              checked={catEditForm.isActive}
              onChange={(e) => setCatEditForm((f) => ({ ...f, isActive: e.target.checked }))}
              className="accent-[#722f37]"
            />
            Visible on Customer QR Menu
          </label>
          <button className="w-full py-3 rounded-xl bg-[#722f37] text-[#e8dcc6] font-semibold text-sm">
            Save Category
          </button>
        </form>
      </Modal>

      {/* Menu Item Modal */}
      <Modal
        isOpen={itemModal}
        onClose={() => setItemModal(false)}
        title={editingItem ? 'Edit Dish' : 'Add New Menu Dish'}
      >
        <form onSubmit={handleSaveMenuItem} className="space-y-3.5 text-xs">
          <input
            required
            value={itemForm.name}
            onChange={(e) => setItemForm((f) => ({ ...f, name: e.target.value }))}
            placeholder="Dish Name"
            className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#b7a89a]/60"
          />
          <textarea
            rows={2}
            value={itemForm.description}
            onChange={(e) => setItemForm((f) => ({ ...f, description: e.target.value }))}
            placeholder="Ingredients & tasting notes"
            className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#b7a89a]/60"
          />
          <div className="grid grid-cols-2 gap-3">
            <input
              required
              type="number"
              value={itemForm.priceINR}
              onChange={(e) => setItemForm((f) => ({ ...f, priceINR: e.target.value }))}
              placeholder="Price (INR)"
              className="px-3.5 py-2.5 rounded-xl bg-white border border-[#b7a89a]/60"
            />
            <select
              value={itemForm.categoryId}
              onChange={(e) => setItemForm((f) => ({ ...f, categoryId: e.target.value }))}
              className="px-3.5 py-2.5 rounded-xl bg-white border border-[#b7a89a]/60"
            >
              {menuData.categories.map((c) => (
                <option key={c._id} value={c._id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="font-semibold block mb-1">Spice Level</label>
              <select
                value={itemForm.spiceLevel}
                onChange={(e) => setItemForm((f) => ({ ...f, spiceLevel: e.target.value }))}
                className="w-full px-3.5 py-2 rounded-xl bg-white border border-[#b7a89a]/60"
              >
                <option value="Mild">Mild</option>
                <option value="Medium">Medium</option>
                <option value="Spicy">Spicy</option>
                <option value="Chef Special">Chef Special</option>
              </select>
            </div>
            <div>
              <label className="font-semibold block mb-1">Prep Time (mins)</label>
              <input
                type="number"
                min={1}
                value={itemForm.prepTimeMins}
                onChange={(e) => setItemForm((f) => ({ ...f, prepTimeMins: e.target.value }))}
                className="w-full px-3.5 py-2 rounded-xl bg-white border border-[#b7a89a]/60"
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <label className="flex items-center gap-1.5 font-semibold">
              <input
                type="checkbox"
                checked={itemForm.isVeg}
                onChange={(e) => setItemForm((f) => ({ ...f, isVeg: e.target.checked }))}
                className="accent-[#722f37]"
              />
              Vegetarian
            </label>
            <label className="flex items-center gap-1.5 font-semibold">
              <input
                type="checkbox"
                checked={itemForm.isPopular}
                onChange={(e) => setItemForm((f) => ({ ...f, isPopular: e.target.checked }))}
                className="accent-[#722f37]"
              />
              Popular Dish
            </label>
            <label className="flex items-center gap-1.5 font-semibold">
              <input
                type="checkbox"
                checked={itemForm.isAvailable}
                onChange={(e) => setItemForm((f) => ({ ...f, isAvailable: e.target.checked }))}
                className="accent-[#722f37]"
              />
              Available
            </label>
          </div>
          {menuData.addOns?.length > 0 && (
            <div>
              <label className="font-semibold block mb-1.5">Allowed Add-Ons</label>
              <div className="flex flex-wrap gap-2">
                {menuData.addOns.map((a) => {
                  const checked = (itemForm.addOnIds || []).includes(a._id);
                  return (
                    <label
                      key={a._id}
                      className={`px-2.5 py-1 rounded-lg border cursor-pointer inline-flex items-center gap-1.5 ${
                        checked
                          ? 'bg-[#e8dcc6] border-[#722f37] text-[#722f37] font-semibold'
                          : 'bg-white border-[#b7a89a]/50'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setItemForm((f) => ({
                            ...f,
                            addOnIds: checked
                              ? f.addOnIds.filter((id) => id !== a._id)
                              : [...f.addOnIds, a._id],
                          }))
                        }
                        className="accent-[#722f37]"
                      />
                      <span>
                        {a.name} (+{formatINR(a.priceINR)})
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}
          <div>
            <label className="font-semibold block mb-1">Dish Image URL or Upload</label>
            <div className="flex gap-2">
              <input
                value={itemForm.image}
                onChange={(e) => setItemForm((f) => ({ ...f, image: e.target.value }))}
                placeholder="https://..."
                className="flex-1 px-3 py-2 rounded-xl bg-white border border-[#b7a89a]/60"
              />
              <label className="px-3 py-2 rounded-xl bg-[#e8dcc6] font-semibold cursor-pointer">
                Upload
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) =>
                    handleUploadImage(e.target.files?.[0], (url) =>
                      setItemForm((f) => ({ ...f, image: url }))
                    )
                  }
                />
              </label>
            </div>
          </div>
          <button className="w-full py-3 rounded-xl bg-[#722f37] text-[#e8dcc6] font-semibold text-sm">
            {editingItem ? 'Save Dish Changes' : 'Publish Dish'}
          </button>
        </form>
      </Modal>

      {/* Staff Modal */}
      <Modal isOpen={staffModal} onClose={() => setStaffModal(false)} title="Add Team Member">
        <form onSubmit={handleCreateStaff} className="space-y-3 text-xs">
          <input
            required
            value={staffForm.name}
            onChange={(e) => setStaffForm((s) => ({ ...s, name: e.target.value }))}
            placeholder="Full Name"
            className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#b7a89a]/60"
          />
          <input
            required
            type="email"
            value={staffForm.email}
            onChange={(e) => setStaffForm((s) => ({ ...s, email: e.target.value }))}
            placeholder="Staff Email"
            className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#b7a89a]/60"
          />
          <div className="grid grid-cols-2 gap-3">
            <select
              value={staffForm.role}
              onChange={(e) => setStaffForm((s) => ({ ...s, role: e.target.value }))}
              className="px-3.5 py-2.5 rounded-xl bg-white border border-[#b7a89a]/60"
            >
              <option value="waiter">Waiter</option>
              <option value="kitchen_staff">Kitchen Staff</option>
              <option value="receptionist">Receptionist</option>
              <option value="manager">Manager</option>
            </select>
            <select
              value={staffForm.shift}
              onChange={(e) => setStaffForm((s) => ({ ...s, shift: e.target.value }))}
              aria-label="Staff Shift"
              className="px-3.5 py-2.5 rounded-xl bg-white border border-[#b7a89a]/60"
            >
              <option value="Morning">Morning</option>
              <option value="Afternoon">Afternoon</option>
              <option value="Evening">Evening</option>
              <option value="Night">Night</option>
            </select>
          </div>
          <input
            type="password"
            value={staffForm.password}
            onChange={(e) => setStaffForm((s) => ({ ...s, password: e.target.value }))}
            placeholder="Initial Password"
            className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#b7a89a]/60"
          />
          <button className="w-full py-3 rounded-xl bg-[#722f37] text-[#e8dcc6] font-semibold text-sm">
            Create Staff Account
          </button>
        </form>
      </Modal>

      {/* Assign Tables Modal */}
      <Modal
        isOpen={Boolean(assignModalWaiter)}
        onClose={() => setAssignModalWaiter(null)}
        title={`Assign Tables to ${assignModalWaiter?.name}`}
      >
        <div className="grid grid-cols-2 gap-2 mb-4">
          {tables.map((t) => {
            const selected = assignTableIds.includes(t._id);
            return (
              <button
                type="button"
                key={t._id}
                onClick={() =>
                  setAssignTableIds((prev) =>
                    selected ? prev.filter((id) => id !== t._id) : [...prev, t._id]
                  )
                }
                className={`p-3 rounded-xl border text-xs font-semibold flex items-center justify-between ${
                  selected ? 'bg-[#722f37] text-[#e8dcc6] border-[#722f37]' : 'bg-white border-[#b7a89a]/60'
                }`}
              >
                <span>Table {t.tableNumber}</span>
                {selected && <FiCheck className="w-4 h-4" />}
              </button>
            );
          })}
        </div>
        <button
          onClick={saveWaiterAssignments}
          className="w-full py-3 rounded-xl bg-[#722f37] text-[#e8dcc6] text-sm font-semibold"
        >
          Save Assignments
        </button>
      </Modal>

      {/* QR Table Preview Modal */}
      <Modal
        isOpen={Boolean(previewQrTable)}
        onClose={() => setPreviewQrTable(null)}
        title={`Table ${previewQrTable?.tableNumber} • Customer QR Link`}
      >
        {previewQrTable && (
          <div className="text-center space-y-4">
            <img
              src={previewQrTable.qrCode?.qrDataUrl}
              alt="QR"
              className="w-52 h-52 mx-auto rounded-2xl border border-[#b7a89a] p-2 bg-white"
            />
            <p className="text-xs text-[#5c4b43] break-all">
              {previewQrTable.qrCode?.fullUrl ||
                `${window.location.origin}${previewQrTable.qrCode?.targetPath || ''}`}
            </p>
            <a
              href={previewQrTable.qrCode?.fullUrl || previewQrTable.qrCode?.targetPath}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#722f37] text-[#e8dcc6] text-xs font-semibold"
            >
              Launch Customer Ordering View <FiExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        )}
      </Modal>

      <SubscriptionRenewModal
        isOpen={renewModalOpen}
        onClose={() => {
          setRenewModalOpen(false);
          loadAll();
        }}
      />

      {/* Invoice / Bill Detail Modal */}
      <Modal
        isOpen={Boolean(previewInvoice)}
        onClose={() => setPreviewInvoice(null)}
        title={`Tax Bill • ${previewInvoice?.invoiceNumber || ''}`}
        subtitle={`Table ${previewInvoice?.tableNumber || ''} • ${
          previewInvoice?.issuedAt
            ? new Date(previewInvoice.issuedAt).toLocaleString()
            : ''
        }`}
      >
        {previewInvoice && (
          <div className="space-y-3 text-xs">
            <div className="rounded-xl border border-[#b7a89a]/50 bg-white divide-y divide-[#b7a89a]/25">
              {(previewInvoice.lineItems || []).map((it, idx) => (
                <div key={idx} className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                  <span className="font-medium text-[#35251E]">
                    {it.quantity} × {it.name}
                  </span>
                  <span className="font-semibold text-[#722f37]">{formatINR(it.totalINR)}</span>
                </div>
              ))}
            </div>
            <div className="rounded-xl bg-[#fbf8f2] border border-[#b7a89a]/40 p-3.5 space-y-1">
              <div className="flex justify-between text-[#5c4b43]">
                <span>Subtotal</span>
                <span>{formatINR(previewInvoice.subtotalINR)}</span>
              </div>
              <div className="flex justify-between text-[#5c4b43]">
                <span>CGST + SGST</span>
                <span>
                  {formatINR((previewInvoice.cgstINR || 0) + (previewInvoice.sgstINR || 0))}
                </span>
              </div>
              <div className="flex justify-between text-[#5c4b43]">
                <span>Service Charge</span>
                <span>{formatINR(previewInvoice.serviceChargeINR || 0)}</span>
              </div>
              <div className="flex justify-between font-bold text-sm text-[#722f37] pt-1.5 border-t border-[#b7a89a]/40">
                <span>Grand Total ({(previewInvoice.paymentMethod || 'razorpay').toUpperCase()})</span>
                <span>{formatINR(previewInvoice.grandTotalINR)}</span>
              </div>
            </div>
          </div>
        )}
      </Modal>
    </DashboardLayout>
  );
}
