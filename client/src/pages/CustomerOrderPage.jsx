import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  FiAlertTriangle,
  FiAward,
  FiBell,
  FiBookOpen,
  FiCheck,
  FiCheckCircle,
  FiClipboard,
  FiClock,
  FiCreditCard,
  FiDownload,
  FiDroplet,
  FiFileText,
  FiHeart,
  FiKey,
  FiLock,
  FiMinus,
  FiPlus,
  FiPrinter,
  FiRefreshCw,
  FiSearch,
  FiSend,
  FiShoppingBag,
  FiShoppingCart,
  FiSliders,
  FiStar,
  FiTrash2,
  FiUserCheck,
  FiUsers,
  FiWind,
  FiX,
} from 'react-icons/fi';
import api from '../services/api';
import { getSocket, isRealtimeSocketEnabled } from '../services/socket';
import { useToast } from '../context/ToastContext';
import VegBadge from '../components/common/VegBadge';
import StatusBadge from '../components/common/StatusBadge';
import Modal from '../components/common/Modal';
import { playNotificationChime } from '../utils/sound';
import { formatINR, formatTimeAgo } from '../utils/format';

const ORDER_STEPS = [
  { key: 'new', label: 'Placed' },
  { key: 'accepted', label: 'Accepted' },
  { key: 'preparing', label: 'Preparing' },
  { key: 'ready', label: 'Ready' },
  { key: 'completed', label: 'Delivered' },
];

const stepIndexForStatus = (status) => {
  if (status === 'served' || status === 'completed') return 4;
  const idx = ORDER_STEPS.findIndex((s) => s.key === status);
  return idx >= 0 ? idx : 0;
};

export default function CustomerOrderPage() {
  const { restaurantSlug, tableId } = useParams();
  const { addToast } = useToast();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [expiredInfo, setExpiredInfo] = useState(null);
  const [entitlements, setEntitlements] = useState(null);
  const [restaurant, setRestaurant] = useState(null);
  const [table, setTable] = useState(null);
  const [categories, setCategories] = useState([]);
  const [menuItems, setMenuItems] = useState([]);
  const [reviews, setReviews] = useState([]);

  const sessionStorageKey = `tf_session_${restaurantSlug}_${tableId}`;
  const [sessionId, setSessionId] = useState(() => {
    let existing = localStorage.getItem(sessionStorageKey);
    if (!existing) {
      existing = `sess_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      localStorage.setItem(sessionStorageKey, existing);
    }
    return existing;
  });

  // UI tabs: 'menu' | 'orders' | 'service'
  const [activeTab, setActiveTab] = useState('menu');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [dietFilter, setDietFilter] = useState('all'); // 'all' | 'veg' | 'nonveg'

  // Cart & customization
  const [cart, setCart] = useState([]);
  const [orderNotes, setOrderNotes] = useState('');
  const [cartOpen, setCartOpen] = useState(false);
  const [customizingItem, setCustomizingItem] = useState(null);
  const [selectedVariantName, setSelectedVariantName] = useState('');
  const [selectedAddOnIds, setSelectedAddOnIds] = useState([]);
  const [selectedSpice, setSelectedSpice] = useState('Medium');
  const [selectedCookStyle, setSelectedCookStyle] = useState('Chef Standard');
  const [selectedDietaryPrefs, setSelectedDietaryPrefs] = useState([]);
  const [selectedServingPref, setSelectedServingPref] = useState('Serve Together');
  const [customQty, setCustomQty] = useState(1);
  const [itemInstructions, setItemInstructions] = useState('');
  const [submittingOrder, setSubmittingOrder] = useState(false);

  // Table TPIN verification workflow
  const [tpinModalOpen, setTpinModalOpen] = useState(false);
  const [requestingTpin, setRequestingTpin] = useState(false);
  const [tpinStatus, setTpinStatus] = useState('idle'); // 'idle' | 'requested' | 'sent'
  const [receivedTpin, setReceivedTpin] = useState('');
  const [tpinDigits, setTpinDigits] = useState(['', '', '', '']);
  const [tpinShakeKey, setTpinShakeKey] = useState(0);
  const [tpinErrorPopup, setTpinErrorPopup] = useState({
    open: false,
    title: '',
    message: '',
  });
  const tpinInputRefs = useRef([]);
  const lastAnnouncedTpinRef = useRef('');

  const syncTableTpinState = (tableTpin, announce = false) => {
    if (!tableTpin) return;
    if (tableTpin.status === 'sent' && tableTpin.code) {
      const code = String(tableTpin.code);
      setTpinStatus('sent');
      setReceivedTpin(code);
      if (announce && lastAnnouncedTpinRef.current !== code) {
        lastAnnouncedTpinRef.current = code;
        playNotificationChime('default');
        addToast({
          title: 'Table TPIN Received!',
          message: `Reception sent TPIN ${code} to your table. Enter it to confirm your order.`,
          type: 'success',
        });
      }
    } else if (tableTpin.status === 'requested') {
      setTpinStatus('requested');
      setReceivedTpin('');
    } else {
      setTpinStatus('idle');
      setReceivedTpin('');
      lastAnnouncedTpinRef.current = '';
    }
  };

  // Session orders & service requests
  const [sessionOrders, setSessionOrders] = useState([]);
  const [serviceRequests, setServiceRequests] = useState([]);
  const [otherServiceText, setOtherServiceText] = useState('');
  const [sendingService, setSendingService] = useState(false);

  // Payment, Tip & Billing Flow
  const [razorpayModalData, setRazorpayModalData] = useState(null);
  const [paymentProcessing, setPaymentProcessing] = useState(false);
  const [latestInvoice, setLatestInvoice] = useState(null);
  const [invoicesByOrderId, setInvoicesByOrderId] = useState({});
  const [viewingBill, setViewingBill] = useState(null);
  const [billingOptionsOpen, setBillingOptionsOpen] = useState(false);
  const [tipAmount, setTipAmount] = useState(0);
  const [customTipInput, setCustomTipInput] = useState('');
  const [selectedTablePayMethod, setSelectedTablePayMethod] = useState('cash');
  const [sendingBillRequest, setSendingBillRequest] = useState(false);
  const [thankYouPopup, setThankYouPopup] = useState(null);
  const [lastDownloadableBill, setLastDownloadableBill] = useState(null);
  const lastSettledBillRef = useRef('');
  const [splitBillModalOpen, setSplitBillModalOpen] = useState(false);
  const [splitPeopleInput, setSplitPeopleInput] = useState('2');
  const [splitError, setSplitError] = useState('');
  const [splitResultPopup, setSplitResultPopup] = useState(null);

  const handleSettledBillArrival = (summary, updatedTable = null) => {
    if (summary) {
      const key = `${summary.invoiceNumber || ''}_${summary.issuedAt || ''}`;
      if (lastSettledBillRef.current === key) return;
      lastSettledBillRef.current = key;
      setBillingOptionsOpen(false);
      setRazorpayModalData(null);
      setSplitBillModalOpen(false);
      setSplitResultPopup(null);
      setTipAmount(0);
      setCustomTipInput('');
      setLastDownloadableBill(summary);
      setThankYouPopup(summary);
    }
    rotateCustomerTableSession(updatedTable, false);
    if (summary) {
      playNotificationChime('order');
    }
  };

  // Review Modal
  const [reviewOpen, setReviewOpen] = useState(false);

  const rotateCustomerTableSession = (updatedTable = null, announce = false) => {
    const freshSess = `sess_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    localStorage.setItem(sessionStorageKey, freshSess);
    setSessionId(freshSess);
    setCart([]);
    setCartOpen(false);
    setSessionOrders([]);
    setServiceRequests([]);
    setLatestInvoice(null);
    setInvoicesByOrderId({});
    setTpinModalOpen(false);
    setTpinStatus('idle');
    setReceivedTpin('');
    setTpinDigits(['', '', '', '']);
    lastAnnouncedTpinRef.current = '';
    setTable((prev) =>
      updatedTable ||
      (prev
        ? {
            ...prev,
            status: 'available',
            activeOrderId: null,
            tpinStatus: 'none',
            tpinCode: '',
          }
        : prev)
    );
    if (announce) {
      addToast({
        title: `Table ${table?.tableNumber || ''} Paid & Reset`,
        message: 'Overall bill settled. Table is now empty and history has been reset.',
        type: 'success',
      });
    }
  };
  const [reviewForm, setReviewForm] = useState({
    customerName: '',
    rating: 5,
    foodRating: 5,
    serviceRating: 5,
    ambianceRating: 5,
    comment: '',
  });
  const [submittingReview, setSubmittingReview] = useState(false);

  const loadContextAndSession = async () => {
    try {
      setLoading(true);
      const { data } = await api.get(
        `/public/restaurant/${restaurantSlug}/table/${tableId}?scan=1`
      );
      setRestaurant(data.restaurant);
      setTable(data.table);
      setCategories(data.categories || []);
      setMenuItems(data.menuItems || []);
      setReviews(data.reviews || []);
      setEntitlements(data.entitlements || null);
      setExpiredInfo(null);

      const sessRes = await api.get(
        `/public/restaurant/${restaurantSlug}/table/${tableId}/session`,
        { params: { sessionId } }
      );
      setSessionOrders(sessRes.data.orders || []);
      setServiceRequests(sessRes.data.serviceRequests || []);
      const invMap = {};
      for (const inv of sessRes.data.invoices || []) {
        if (inv?.orderId) invMap[String(inv.orderId)] = inv;
      }
      setInvoicesByOrderId(invMap);
      setLatestInvoice(sessRes.data.invoices?.[0] || null);
      if (sessRes.data.tableStatus) {
        setTable((prev) => (prev ? { ...prev, status: sessRes.data.tableStatus } : prev));
      }
      if (sessRes.data.tableTpin) {
        syncTableTpinState(sessRes.data.tableTpin, false);
      }
      if (sessRes.data.settledBillSummary) {
        handleSettledBillArrival(sessRes.data.settledBillSummary);
      }
      setError('');
    } catch (err) {
      if (err.response?.status === 402) {
        setExpiredInfo({
          restaurantName: err.response?.data?.details?.restaurantName || restaurantSlug,
          message:
            err.response?.data?.message ||
            'Digital QR ordering is temporarily paused pending subscription renewal.',
        });
      } else {
        setError(err.response?.data?.message || 'Unable to load table menu. Please scan QR again.');
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadContextAndSession();
  }, [restaurantSlug, tableId]);

  // Automatic polling fallback when deployed on serverless, and fast TPIN polling while modal is open
  useEffect(() => {
    if (!restaurant?._id || !table?._id) return;
    if (isRealtimeSocketEnabled() && !tpinModalOpen) return;
    const poll = setInterval(async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const sessRes = await api.get(
          `/public/restaurant/${restaurantSlug}/table/${tableId}/session`,
          { params: { sessionId } }
        );
        setSessionOrders(sessRes.data.orders || []);
        setServiceRequests(sessRes.data.serviceRequests || []);
        const invMap = {};
        for (const inv of sessRes.data.invoices || []) {
          if (inv?.orderId) invMap[String(inv.orderId)] = inv;
        }
        setInvoicesByOrderId(invMap);
        setLatestInvoice(sessRes.data.invoices?.[0] || null);
        if (sessRes.data.tableStatus) {
          setTable((prev) => (prev ? { ...prev, status: sessRes.data.tableStatus } : prev));
        }
        if (sessRes.data.tableTpin) {
          syncTableTpinState(sessRes.data.tableTpin, tpinModalOpen);
        }
        if (sessRes.data.settledBillSummary) {
          handleSettledBillArrival(sessRes.data.settledBillSummary);
        }
      } catch {
        // silent background sync
      }
    }, tpinModalOpen ? 2500 : 5000);
    return () => clearInterval(poll);
  }, [restaurantSlug, tableId, sessionId, restaurant?._id, table?._id, tpinModalOpen]);

  // Real-time Socket.IO table room sync
  useEffect(() => {
    if (!restaurant?._id || !table?._id) return;
    const socket = getSocket();

    const joinRoom = () => {
      socket.emit('join:table', { restaurantId: restaurant._id, tableId: table._id });
    };
    joinRoom();
    socket.on('connect', joinRoom);

    const onOrderStatus = (payload) => {
      if (!payload?.order) return;
      setSessionOrders((prev) => {
        const exists = prev.some((o) => o._id === payload.order._id);
        if (exists) return prev.map((o) => (o._id === payload.order._id ? payload.order : o));
        return [payload.order, ...prev];
      });
      playNotificationChime('order');
      addToast({
        title: `Order ${payload.order.orderNumber} • ${payload.order.status.toUpperCase()}`,
        message: payload.message || 'Kitchen updated your order status.',
        type: payload.order.status === 'ready' ? 'success' : 'info',
      });
    };

    const onRequestUpdate = (payload) => {
      if (!payload?.request) return;
      setServiceRequests((prev) => {
        const exists = prev.some((r) => r._id === payload.request._id);
        if (exists) return prev.map((r) => (r._id === payload.request._id ? payload.request : r));
        return [payload.request, ...prev];
      });
      if (payload.request.status === 'accepted') {
        playNotificationChime('default');
        addToast({
          title: 'Service Request Accepted',
          message: `Waiter is heading to Table ${table.tableNumber}.`,
          type: 'success',
        });
      }
    };

    const onPaymentSuccess = (payload) => {
      if (payload?.settledBillSummary) {
        handleSettledBillArrival(payload.settledBillSummary, payload.table || null);
        return;
      }
      if (payload?.tableReset) {
        rotateCustomerTableSession(payload.table, true);
        return;
      }
      if (payload?.order) {
        setSessionOrders((prev) =>
          prev.map((o) => (o._id === payload.order._id ? payload.order : o))
        );
      }
      if (payload?.invoice) {
        setLatestInvoice(payload.invoice);
      }
    };

    const onBillCollected = (payload) => {
      if (payload?.settledBillSummary) {
        handleSettledBillArrival(payload.settledBillSummary, payload.table || null);
      } else if (payload?.tableReset) {
        rotateCustomerTableSession(payload.table, true);
      }
    };

    const onTableReset = (payload) => {
      if (payload?.settledBillSummary) {
        handleSettledBillArrival(payload.settledBillSummary, payload.table || null);
        return;
      }
      rotateCustomerTableSession(payload?.table, true);
    };

    const onTpinSent = (payload) => {
      if (!payload?.tpinCode) return;
      const code = String(payload.tpinCode);
      setTpinStatus('sent');
      setReceivedTpin(code);
      if (lastAnnouncedTpinRef.current !== code) {
        lastAnnouncedTpinRef.current = code;
        playNotificationChime('default');
        addToast({
          title: `TPIN Received for Table ${table.tableNumber}`,
          message: `Your 4-digit TPIN is ${code}. Enter it to complete your order.`,
          type: 'success',
        });
      }
    };

    socket.on('order:new', onOrderStatus);
    socket.on('order:accepted', onOrderStatus);
    socket.on('order:preparing', onOrderStatus);
    socket.on('order:ready', onOrderStatus);
    socket.on('order:completed', onOrderStatus);
    socket.on('order:status', onOrderStatus);
    socket.on('request:new', onRequestUpdate);
    socket.on('request:accepted', onRequestUpdate);
    socket.on('request:updated', onRequestUpdate);
    socket.on('payment:success', onPaymentSuccess);
    socket.on('bill:collected', onBillCollected);
    socket.on('table:reset', onTableReset);
    socket.on('tpin:sent', onTpinSent);

    return () => {
      socket.off('connect', joinRoom);
      socket.off('order:new', onOrderStatus);
      socket.off('order:accepted', onOrderStatus);
      socket.off('order:preparing', onOrderStatus);
      socket.off('order:ready', onOrderStatus);
      socket.off('order:completed', onOrderStatus);
      socket.off('order:status', onOrderStatus);
      socket.off('request:new', onRequestUpdate);
      socket.off('request:accepted', onRequestUpdate);
      socket.off('request:updated', onRequestUpdate);
      socket.off('payment:success', onPaymentSuccess);
      socket.off('bill:collected', onBillCollected);
      socket.off('table:reset', onTableReset);
      socket.off('tpin:sent', onTpinSent);
    };
  }, [restaurant?._id, table?._id]);

  const filteredItems = useMemo(() => {
    return menuItems.filter((item) => {
      if (dietFilter === 'veg' && !item.isVeg) return false;
      if (dietFilter === 'nonveg' && item.isVeg) return false;
      if (selectedCategory !== 'all' && String(item.categoryId) !== selectedCategory) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const match =
          item.name.toLowerCase().includes(q) ||
          (item.description || '').toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [menuItems, dietFilter, selectedCategory, searchQuery]);

  // Group filtered dishes according to their sorted categories
  const categoryCounts = useMemo(() => {
    const map = {};
    for (const item of menuItems) {
      if (dietFilter === 'veg' && !item.isVeg) continue;
      if (dietFilter === 'nonveg' && item.isVeg) continue;
      const cid = String(item.categoryId);
      map[cid] = (map[cid] || 0) + 1;
    }
    return map;
  }, [menuItems, dietFilter]);

  const dietTotalCount = useMemo(() => {
    if (dietFilter === 'veg') return menuItems.filter((m) => m.isVeg).length;
    if (dietFilter === 'nonveg') return menuItems.filter((m) => !m.isVeg).length;
    return menuItems.length;
  }, [menuItems, dietFilter]);

  const groupedMenuSections = useMemo(() => {
    const activeCats =
      selectedCategory === 'all'
        ? categories
        : categories.filter((c) => String(c._id) === selectedCategory);

    const sections = [];
    for (const cat of activeCats) {
      const dishes = filteredItems.filter((item) => String(item.categoryId) === String(cat._id));
      if (dishes.length > 0) {
        sections.push({ category: cat, dishes });
      }
    }

    // Fallback for any dishes without a matching category record
    const knownCatIds = new Set(categories.map((c) => String(c._id)));
    const uncategorized = filteredItems.filter((item) => !knownCatIds.has(String(item.categoryId)));
    if (uncategorized.length > 0) {
      sections.push({
        category: { _id: 'other', name: 'Chef Specials' },
        dishes: uncategorized,
      });
    }
    return sections;
  }, [categories, filteredItems, selectedCategory]);

  // Quick quantity lookup per dish for in-card stepper
  const itemQtyInCart = useMemo(() => {
    const map = {};
    for (const c of cart) {
      map[c.menuItemId] = (map[c.menuItemId] || 0) + c.quantity;
    }
    return map;
  }, [cart]);

  const activeOrder = useMemo(
    () =>
      sessionOrders.find((o) =>
        ['new', 'accepted', 'preparing', 'ready'].includes(o.status)
      ) || null,
    [sessionOrders]
  );

  const openRequestsCount = useMemo(
    () =>
      serviceRequests.filter((r) =>
        ['pending', 'escalated', 'accepted', 'in_progress'].includes(r.status)
      ).length,
    [serviceRequests]
  );

  const openCustomizeModal = (item) => {
    setCustomizingItem(item);
    setSelectedVariantName(item.variants?.[0]?.name || '');
    setSelectedAddOnIds([]);
    setSelectedSpice(
      ['Mild', 'Medium', 'Spicy'].includes(item.spiceLevel) ? item.spiceLevel : 'Medium'
    );
    setSelectedCookStyle('Chef Standard');
    setSelectedDietaryPrefs([]);
    setSelectedServingPref('Serve Together');
    setCustomQty(1);
    setItemInstructions('');
  };

  const addDefaultItem = (item) => {
    if (!item.isAvailable) return;
    const defaultVariant = item.variants?.[0] || null;
    addCartEntry({
      item,
      variantName: defaultVariant?.name || '',
      variantPrice: defaultVariant?.priceINR ?? item.priceINR,
      addOns: [],
      specialInstructions: '',
    });
  };

  const quickAddItem = (item) => {
    if (!item.isAvailable) return;
    if ((item.variants && item.variants.length > 0) || (item.addOnIds && item.addOnIds.length > 0)) {
      openCustomizeModal(item);
      return;
    }
    addCartEntry({
      item,
      variantName: '',
      variantPrice: item.priceINR,
      addOns: [],
      specialInstructions: '',
    });
  };

  const decrementMenuItemFromCard = (menuItemId) => {
    setCart((prev) => {
      const idx = [...prev].reverse().findIndex((c) => c.menuItemId === menuItemId);
      if (idx === -1) return prev;
      const realIdx = prev.length - 1 - idx;
      const next = [...prev];
      if (next[realIdx].quantity <= 1) {
        next.splice(realIdx, 1);
      } else {
        next[realIdx] = { ...next[realIdx], quantity: next[realIdx].quantity - 1 };
      }
      return next;
    });
  };

  const addCartEntry = ({
    item,
    variantName,
    variantPrice,
    addOns,
    specialInstructions,
    quantity = 1,
  }) => {
    const addOnIds = addOns.map((a) => a._id).sort();
    const cartKey = `${item._id}_${variantName}_${addOnIds.join(',')}_${specialInstructions}`;
    const addOnSum = addOns.reduce((acc, a) => acc + a.priceINR, 0);
    const unitPriceINR = variantPrice + addOnSum;

    setCart((prev) => {
      const idx = prev.findIndex((c) => c.cartKey === cartKey);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], quantity: next[idx].quantity + quantity };
        return next;
      }
      return [
        ...prev,
        {
          cartKey,
          menuItemId: item._id,
          name: item.name,
          image: item.image,
          isVeg: item.isVeg,
          variantName,
          addOns,
          addOnIds,
          specialInstructions,
          unitPriceINR,
          quantity,
        },
      ];
    });
    addToast({
      title: `Added ${quantity > 1 ? `${quantity}× ` : ''}${item.name}`,
      message: 'Added to your table cart.',
      type: 'success',
      duration: 1800,
    });
  };

  // Live calculated unit price inside customization modal
  const customizedPricePreview = useMemo(() => {
    if (!customizingItem) return 0;
    const matchedVariant = customizingItem.variants?.find((v) => v.name === selectedVariantName);
    const base = matchedVariant ? matchedVariant.priceINR : customizingItem.priceINR;
    const addOnSum = (customizingItem.addOnIds || [])
      .filter((a) => selectedAddOnIds.includes(a._id))
      .reduce((acc, a) => acc + a.priceINR, 0);
    return (base + addOnSum) * customQty;
  }, [customizingItem, selectedVariantName, selectedAddOnIds, customQty]);

  const confirmCustomizeAdd = () => {
    if (!customizingItem) return;
    const matchedVariant = customizingItem.variants?.find((v) => v.name === selectedVariantName);
    const variantPrice = matchedVariant ? matchedVariant.priceINR : customizingItem.priceINR;
    const addOns = (customizingItem.addOnIds || []).filter((a) =>
      selectedAddOnIds.includes(a._id)
    );

    const parts = [];
    const defaultSpice = ['Mild', 'Medium', 'Spicy'].includes(customizingItem.spiceLevel)
      ? customizingItem.spiceLevel
      : 'Medium';
    if (selectedSpice && selectedSpice !== defaultSpice) {
      parts.push(`Spice: ${selectedSpice}`);
    } else if (selectedSpice) {
      parts.push(`Spice: ${selectedSpice}`);
    }
    if (selectedCookStyle && selectedCookStyle !== 'Chef Standard') {
      parts.push(`Prep: ${selectedCookStyle}`);
    }
    if (selectedDietaryPrefs.length > 0) {
      parts.push(selectedDietaryPrefs.join(', '));
    }
    if (selectedServingPref && selectedServingPref !== 'Serve Together') {
      parts.push(selectedServingPref);
    }
    if (itemInstructions.trim()) {
      parts.push(`Note: ${itemInstructions.trim()}`);
    }

    addCartEntry({
      item: customizingItem,
      variantName: matchedVariant?.name || '',
      variantPrice,
      addOns,
      specialInstructions: parts.join(' • '),
      quantity: customQty,
    });
    setCustomizingItem(null);
  };

  const updateCartQty = (cartKey, delta) => {
    setCart((prev) =>
      prev
        .map((c) => (c.cartKey === cartKey ? { ...c, quantity: c.quantity + delta } : c))
        .filter((c) => c.quantity > 0)
    );
  };

  const cartTotals = useMemo(() => {
    const subtotal = cart.reduce((acc, c) => acc + c.unitPriceINR * c.quantity, 0);
    const taxRate = restaurant?.taxRatePercent ?? 5;
    const serviceRate = restaurant?.serviceChargePercent ?? 5;
    const tax = Number(((subtotal * taxRate) / 100).toFixed(2));
    const service = Number(((subtotal * serviceRate) / 100).toFixed(2));
    return {
      count: cart.reduce((a, c) => a + c.quantity, 0),
      subtotal,
      tax,
      service,
      total: Number((subtotal + tax + service).toFixed(2)),
    };
  }, [cart, restaurant]);

  const unpaidSittingOrders = useMemo(
    () => sessionOrders.filter((o) => o.status !== 'cancelled' && o.paymentStatus !== 'paid'),
    [sessionOrders]
  );

  const overallBillSummary = useMemo(() => {
    const subtotal = unpaidSittingOrders.reduce((s, o) => s + Number(o.subtotalINR || 0), 0);
    const taxTotal = unpaidSittingOrders.reduce((s, o) => s + Number(o.taxAmountINR || 0), 0);
    const serviceCharge = unpaidSittingOrders.reduce(
      (s, o) => s + Number(o.serviceChargeINR || 0),
      0
    );
    const cgst = Number((taxTotal / 2).toFixed(2));
    const sgst = Number((taxTotal - cgst).toFixed(2));
    const taxes = taxTotal + serviceCharge;
    const total = unpaidSittingOrders.reduce((s, o) => s + Number(o.totalAmountINR || 0), 0);
    const items = unpaidSittingOrders.flatMap((o) =>
      (o.items || []).map((item, idx) => ({
        key: `${o._id}_${idx}`,
        name: item.name,
        quantity: item.quantity,
        unitPriceINR: item.unitPriceINR,
        lineTotalINR: item.lineTotalINR ?? Number(item.unitPriceINR || 0) * Number(item.quantity || 1),
        variantName: item.variant?.name || '',
      }))
    );
    const orderNumbers = unpaidSittingOrders.map((o) => o.orderNumber).filter(Boolean);
    return {
      count: unpaidSittingOrders.length,
      subtotal: Number(subtotal.toFixed(2)),
      cgst,
      sgst,
      serviceCharge: Number(serviceCharge.toFixed(2)),
      taxes: Number(taxes.toFixed(2)),
      total: Number(total.toFixed(2)),
      items,
      orderNumbers,
    };
  }, [unpaidSittingOrders]);

  const requestFreshTpin = async () => {
    try {
      setRequestingTpin(true);
      const { data } = await api.post(
        `/public/restaurant/${restaurantSlug}/table/${tableId}/tpin/request`
      );
      if (data?.tpinStatus === 'sent' && data?.tpinCode) {
        const code = String(data.tpinCode);
        setTpinStatus('sent');
        setReceivedTpin(code);
        lastAnnouncedTpinRef.current = code;
      } else {
        setTpinStatus('requested');
        setReceivedTpin('');
        lastAnnouncedTpinRef.current = '';
      }
    } catch (err) {
      addToast({
        title: 'TPIN Request Failed',
        message: err.response?.data?.message || 'Unable to generate table TPIN.',
        type: 'error',
      });
    } finally {
      setRequestingTpin(false);
    }
  };

  const handleOpenTpinForOrder = async () => {
    if (cart.length === 0) return;
    setCartOpen(false);
    setTpinDigits(['', '', '', '']);
    setTpinErrorPopup({ open: false, title: '', message: '' });
    setTpinModalOpen(true);
    await requestFreshTpin();
    setTimeout(() => {
      tpinInputRefs.current[0]?.focus();
    }, 150);
  };

  const handleTpinDigitChange = (index, rawValue) => {
    const clean = rawValue.replace(/\D/g, '');
    if (!clean) {
      setTpinDigits((prev) => {
        const next = [...prev];
        next[index] = '';
        return next;
      });
      return;
    }

    if (clean.length > 1) {
      const chars = clean.slice(0, 4).split('');
      setTpinDigits((prev) => {
        const next = [...prev];
        for (let i = 0; i < 4; i++) {
          if (chars[i]) next[i] = chars[i];
        }
        return next;
      });
      const focusIdx = Math.min(3, chars.length - 1);
      tpinInputRefs.current[focusIdx]?.focus();
      return;
    }

    setTpinDigits((prev) => {
      const next = [...prev];
      next[index] = clean;
      return next;
    });
    if (index < 3) {
      tpinInputRefs.current[index + 1]?.focus();
    }
  };

  const handleTpinKeyDown = (index, e) => {
    if (e.key === 'Backspace' && !tpinDigits[index] && index > 0) {
      tpinInputRefs.current[index - 1]?.focus();
    }
  };

  const handleSubmitOrder = async (e) => {
    if (e?.preventDefault) e.preventDefault();
    if (cart.length === 0) return;

    const enteredTpin = tpinDigits.join('').trim();
    if (enteredTpin.length !== 4) {
      playNotificationChime('default');
      setTpinShakeKey((k) => k + 1);
      setTpinErrorPopup({
        open: true,
        title: 'Incomplete TPIN',
        message: 'Please enter all 4 digits of the TPIN sent to your table by the receptionist.',
      });
      return;
    }

    try {
      setSubmittingOrder(true);
      const { data } = await api.post(
        `/public/restaurant/${restaurantSlug}/table/${tableId}/orders`,
        {
          sessionId,
          tpinCode: enteredTpin,
          specialInstructions: orderNotes,
          items: cart.map((c) => ({
            menuItemId: c.menuItemId,
            quantity: c.quantity,
            variantName: c.variantName,
            addOnIds: c.addOnIds,
            specialInstructions: c.specialInstructions,
          })),
        }
      );

      setCart([]);
      setOrderNotes('');
      setCartOpen(false);
      setTpinModalOpen(false);
      setTpinDigits(['', '', '', '']);
      // Retain active table TPIN until overall bill payment is done
      setTpinStatus('sent');
      if (data.table?.tpinCode) {
        setReceivedTpin(String(data.table.tpinCode));
      }
      setSessionOrders((prev) => {
        if (prev.some((o) => o._id === data.order._id)) return prev;
        return [data.order, ...prev];
      });
      if (data.table) {
        setTable((prev) => (prev ? { ...prev, ...data.table } : data.table));
      }
      setActiveTab('orders');
      playNotificationChime('order');
      addToast({
        title: `Order ${data.order.orderNumber} Sent to Kitchen!`,
        message: 'TPIN verified. Same table TPIN remains active until overall bill payment.',
        type: 'success',
      });
    } catch (err) {
      const code = err.response?.data?.code;
      if (
        code === 'INVALID_TPIN' ||
        code === 'TPIN_NOT_REQUESTED' ||
        code === 'TPIN_EXPIRED' ||
        err.response?.status === 400
      ) {
        playNotificationChime('default');
        setTpinShakeKey((k) => k + 1);
        setTpinErrorPopup({
          open: true,
          title:
            code === 'TPIN_EXPIRED'
              ? 'TPIN Expired'
              : code === 'TPIN_NOT_REQUESTED'
              ? 'TPIN Verification Required'
              : 'Wrong TPIN Entered!',
          message:
            err.response?.data?.message ||
            'The TPIN you entered does not match the code assigned to this table.',
        });
      } else {
        addToast({
          title: 'Could not place order',
          message: err.response?.data?.message || 'Please try again.',
          type: 'error',
        });
      }
    } finally {
      setSubmittingOrder(false);
    }
  };

  const handleServiceRequest = async (type, details = '') => {
    try {
      setSendingService(true);
      const { data } = await api.post(
        `/public/restaurant/${restaurantSlug}/table/${tableId}/service-requests`,
        { type, details, sessionId }
      );
      setServiceRequests((prev) => {
        if (prev.some((r) => r._id === data.request._id)) return prev;
        return [data.request, ...prev];
      });
      if (type === 'other') setOtherServiceText('');
      playNotificationChime('default');
      addToast({
        title: `${type.toUpperCase()} Request Sent`,
        message: 'Your waiter has been notified (60s response guarantee).',
        type: 'success',
      });
    } catch (err) {
      addToast({
        title: 'Request failed',
        message: err.response?.data?.message || 'Unable to send service request.',
        type: 'error',
      });
    } finally {
      setSendingService(false);
    }
  };

  const startRazorpayPayment = async (order) => {
    try {
      setPaymentProcessing(true);
      const { data } = await api.post(`/public/orders/${order._id}/pay/initiate`, {
        method: 'razorpay',
      });
      setRazorpayModalData({
        mode: 'single',
        order,
        totalAmountINR: order.totalAmountINR,
        title: `Order ${order.orderNumber}`,
        razorpayOrder: data.razorpayOrder,
      });
    } catch (err) {
      addToast({
        title: 'Payment Initialization Failed',
        message: err.response?.data?.message || 'Try again.',
        type: 'error',
      });
    } finally {
      setPaymentProcessing(false);
    }
  };

  const parsedTipAmount = useMemo(() => {
    const num = Number(tipAmount || 0);
    return Number.isFinite(num) && num > 0 ? Number(Math.min(100000, num).toFixed(2)) : 0;
  }, [tipAmount]);

  const activeBillRequest = useMemo(
    () =>
      serviceRequests.find(
        (r) =>
          r.type === 'bill' &&
          ['pending', 'escalated', 'accepted', 'in_progress'].includes(r.status)
      ) || null,
    [serviceRequests]
  );

  const startOverallRazorpayPayment = async () => {
    if (unpaidSittingOrders.length === 0) return;
    try {
      setPaymentProcessing(true);
      const { data } = await api.post(
        `/public/restaurant/${restaurantSlug}/table/${tableId}/pay/initiate`,
        {
          method: 'razorpay',
          tipINR: parsedTipAmount,
          sessionId,
        }
      );
      setBillingOptionsOpen(false);
      setRazorpayModalData({
        mode: 'overall',
        totalAmountINR: data.totalAmountINR,
        tipINR: data.tipINR || 0,
        title: `Table ${table?.tableNumber} Overall Bill (${data.unpaidCount} order${
          data.unpaidCount > 1 ? 's' : ''
        })`,
        razorpayOrder: data.razorpayOrder,
      });
    } catch (err) {
      addToast({
        title: 'Payment Initialization Failed',
        message: err.response?.data?.message || 'Try again.',
        type: 'error',
      });
    } finally {
      setPaymentProcessing(false);
    }
  };

  const completeSimulatedRazorpay = async () => {
    if (!razorpayModalData) return;
    try {
      setPaymentProcessing(true);
      const rzpOrderId = razorpayModalData.razorpayOrder.id;
      const rzpPayId = `pay_sim_${Date.now().toString(36)}`;
      const rzpSig = `sim_sig_${rzpOrderId}_${rzpPayId}`;

      const endpoint =
        razorpayModalData.mode === 'overall'
          ? `/public/restaurant/${restaurantSlug}/table/${tableId}/pay/verify`
          : `/public/orders/${razorpayModalData.order._id}/pay/verify`;

      const { data } = await api.post(endpoint, {
        razorpayOrderId: rzpOrderId,
        razorpayPaymentId: rzpPayId,
        razorpaySignature: rzpSig,
        sessionId,
      });

      const finalOrder = data.order || data.orders?.[data.orders.length - 1] || null;
      const finalInvoice = data.invoice || data.invoices?.[data.invoices.length - 1] || null;

      setRazorpayModalData(null);
      playNotificationChime('order');

      if (data.settledBillSummary) {
        handleSettledBillArrival(data.settledBillSummary, data.table || null);
        addToast({
          title: 'Overall Bill Paid • Thank You!',
          message: `Paid ${formatINR(data.settledBillSummary.grandTotalINR)}. Download your bill below.`,
          type: 'success',
        });
        return;
      }

      if (finalInvoice) {
        setViewingBill({ order: finalOrder, invoice: finalInvoice });
      }

      if (data.tableReset) {
        rotateCustomerTableSession(data.table, false);
        addToast({
          title: 'Overall Bill Paid • Table Empty & Reset',
          message: `Paid ${formatINR(
            data.totalAmountINR || finalOrder?.totalAmountINR || razorpayModalData.totalAmountINR
          )}. Your GST bill is ready and table history has been reset.`,
          type: 'success',
        });
      } else if (finalOrder) {
        setSessionOrders((prev) =>
          prev.map((o) => (o._id === finalOrder._id ? finalOrder : o))
        );
        if (finalInvoice) {
          setLatestInvoice(finalInvoice);
          setInvoicesByOrderId((prev) => ({
            ...prev,
            [String(finalOrder._id)]: finalInvoice,
          }));
        }
        addToast({
          title: 'Order Payment Successful!',
          message: `Paid ${formatINR(finalOrder.totalAmountINR)} via Razorpay. Pay remaining unpaid orders to reset the table.`,
          type: 'success',
        });
      }
    } catch (err) {
      addToast({
        title: 'Payment Verification Failed',
        message: err.response?.data?.message || 'Please retry.',
        type: 'error',
      });
    } finally {
      setPaymentProcessing(false);
    }
  };

  const settleCashPayment = async (order) => {
    try {
      setPaymentProcessing(true);
      const { data } = await api.post(`/public/orders/${order._id}/pay/initiate`, {
        method: 'cash',
      });
      if (data.invoice) {
        setViewingBill({ order: data.order, invoice: data.invoice });
      }
      if (data.tableReset) {
        rotateCustomerTableSession(data.table, false);
        addToast({
          title: 'Overall Bill Settled (Cash) • Table Reset',
          message: 'Bill generated. Table is now empty and history has been reset.',
          type: 'success',
        });
      } else {
        setSessionOrders((prev) =>
          prev.map((o) => (o._id === data.order._id ? data.order : o))
        );
        if (data.invoice) {
          setLatestInvoice(data.invoice);
          setInvoicesByOrderId((prev) => ({
            ...prev,
            [String(data.order._id)]: data.invoice,
          }));
        }
        addToast({
          title: 'Cash Settlement Recorded',
          message: 'Bill generated. Settle remaining unpaid orders to empty and reset table.',
          type: 'success',
        });
      }
    } catch (err) {
      addToast({
        title: 'Could not settle bill',
        message: err.response?.data?.message || 'Try again.',
        type: 'error',
      });
    } finally {
      setPaymentProcessing(false);
    }
  };

  const sendBillRequestToWaiter = async (overrideMethod = null, splitCount = 1) => {
    if (unpaidSittingOrders.length === 0) return;
    try {
      setSendingBillRequest(true);
      const chosenMethod = overrideMethod || selectedTablePayMethod || 'cash';
      const { data } = await api.post(
        `/public/restaurant/${restaurantSlug}/table/${tableId}/bill-request`,
        {
          sessionId,
          tipINR: parsedTipAmount,
          paymentMethod: chosenMethod,
          splitPeopleCount: splitCount,
        }
      );
      if (data?.request) {
        setServiceRequests((prev) => {
          const exists = prev.some((r) => String(r._id) === String(data.request._id));
          return exists
            ? prev.map((r) => (String(r._id) === String(data.request._id) ? data.request : r))
            : [data.request, ...prev];
        });
      }
      setBillingOptionsOpen(false);
      setSplitResultPopup(null);
      playNotificationChime('default');
      const finalPayable = Number((overallBillSummary.total + parsedTipAmount).toFixed(2));
      addToast({
        title: 'Bill Request Sent to Waiter!',
        message: `A waiter will arrive shortly to collect ${formatINR(finalPayable)} (${chosenMethod.toUpperCase()}${
          parsedTipAmount > 0 ? `, incl. ${formatINR(parsedTipAmount)} tip` : ''
        }).`,
        type: 'success',
        duration: 7000,
      });
    } catch (err) {
      addToast({
        title: 'Could not send bill request',
        message: err.response?.data?.message || 'Please try again.',
        type: 'error',
      });
    } finally {
      setSendingBillRequest(false);
    }
  };

  const handleOpenSplitBill = () => {
    setSplitError('');
    setSplitPeopleInput('2');
    setSplitBillModalOpen(true);
  };

  const handleCalculateSplitBill = (e) => {
    if (e?.preventDefault) e.preventDefault();
    const count = parseInt(splitPeopleInput, 10);
    if (!Number.isFinite(count) || count < 2 || count > 50) {
      setSplitError('Please enter a valid number of people between 2 and 50.');
      return;
    }

    const total = Number((overallBillSummary.total + parsedTipAmount).toFixed(2));
    const totalPaise = Math.round(total * 100);
    const basePaise = Math.floor(totalPaise / count);
    const remainderPaise = totalPaise - basePaise * count;

    const breakdown = Array.from({ length: count }, (_, idx) => {
      const paise = basePaise + (idx < remainderPaise ? 1 : 0);
      return {
        person: idx + 1,
        amount: Number((paise / 100).toFixed(2)),
      };
    });

    const perPersonExact = Number((total / count).toFixed(2));
    const subtotalPerPerson = Number((overallBillSummary.subtotal / count).toFixed(2));
    const taxesPerPerson = Number((overallBillSummary.taxes / count).toFixed(2));

    setSplitError('');
    setSplitBillModalOpen(false);
    setSplitResultPopup({
      peopleCount: count,
      totalAmount: total,
      tipAmount: parsedTipAmount,
      perPersonAmount: perPersonExact,
      subtotalPerPerson,
      taxesPerPerson,
      breakdown,
    });
  };

  const handleSubmitReview = async (e) => {
    e.preventDefault();
    try {
      setSubmittingReview(true);
      const { data } = await api.post(
        `/public/restaurant/${restaurantSlug}/table/${tableId}/reviews`,
        {
          ...reviewForm,
          orderId: sessionOrders[0]?._id || null,
        }
      );
      setReviews((prev) => [data.review, ...prev]);
      setReviewOpen(false);
      addToast({
        title: 'Thank you for your feedback!',
        message: 'Your rating helps us elevate our hospitality.',
        type: 'success',
      });
    } catch (err) {
      addToast({
        title: 'Review failed',
        message: err.response?.data?.message || 'Could not save review.',
        type: 'error',
      });
    } finally {
      setSubmittingReview(false);
    }
  };

  const downloadBillReceipt = (billData) => {
    if (!billData?.invoice) return;
    const { invoice, order } = billData;
    const rowsHtml = (invoice.lineItems || [])
      .map(
        (li) =>
          `<tr><td>${li.quantity} × ${li.name}</td><td style="text-align:right">₹${Number(
            li.totalINR
          ).toFixed(2)}</td></tr>`
      )
      .join('');

    const html = `<!doctype html>
<html><head><meta charset="utf-8"><title>Bill ${invoice.invoiceNumber}</title>
<style>
  body{font-family:Inter,Arial,sans-serif;background:#fbf8f2;color:#35251E;padding:24px;max-width:440px;margin:0 auto;}
  .card{background:#fff;border:1px solid #b7a89a;border-radius:16px;padding:20px;}
  h1{color:#722f37;margin:0 0 4px;font-size:20px;}
  .muted{color:#5c4b43;font-size:12px;}
  table{width:100%;border-collapse:collapse;margin:14px 0;font-size:13px;}
  td{padding:6px 0;border-bottom:1px dashed #e8dcc6;}
  .tot td{border-bottom:none;font-weight:bold;color:#722f37;font-size:15px;padding-top:10px;}
  .badge{display:inline-block;padding:3px 10px;border-radius:99px;background:#dcfce7;color:#166534;font-weight:bold;font-size:11px;}
</style></head>
<body><div class="card">
  <h1>${restaurant?.name || 'TABLEFLOW Restaurant'}</h1>
  <div class="muted">${restaurant?.address?.street ? `${restaurant.address.street}, ` : ''}${restaurant?.address?.city || ''}</div>
  ${restaurant?.gstNumber ? `<div class="muted">GSTIN: ${restaurant.gstNumber}</div>` : ''}
  <hr style="border:none;border-top:1px solid #e8dcc6;margin:12px 0;" />
  <div style="display:flex;justify-content:space-between;font-size:12px;">
    <div><strong>Bill #:</strong> ${invoice.invoiceNumber}<br/><strong>Order:</strong> ${order?.orderNumber || ''}</div>
    <div style="text-align:right"><strong>Table ${invoice.tableNumber}</strong><br/><span class="badge">${String(invoice.status).toUpperCase()}</span></div>
  </div>
  <table>${rowsHtml}
    <tr><td class="muted">Subtotal</td><td style="text-align:right">₹${Number(invoice.subtotalINR).toFixed(2)}</td></tr>
    <tr><td class="muted">CGST</td><td style="text-align:right">₹${Number(invoice.cgstINR).toFixed(2)}</td></tr>
    <tr><td class="muted">SGST</td><td style="text-align:right">₹${Number(invoice.sgstINR).toFixed(2)}</td></tr>
    <tr><td class="muted">Service Charge</td><td style="text-align:right">₹${Number(invoice.serviceChargeINR).toFixed(2)}</td></tr>
    ${Number(invoice.tipINR || 0) > 0 ? `<tr><td class="muted">Waiter Tip ❤️</td><td style="text-align:right">₹${Number(invoice.tipINR).toFixed(2)}</td></tr>` : ''}
    <tr class="tot"><td>Grand Total (${String(invoice.paymentMethod).toUpperCase()})</td><td style="text-align:right">₹${Number(invoice.grandTotalINR).toFixed(2)}</td></tr>
  </table>
  <div class="muted" style="text-align:center;">Thank you for dining with us • Powered by TABLEFLOW</div>
</div></body></html>`;

    const blob = new Blob([html], { type: 'text/html' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${invoice.invoiceNumber}.html`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#fbf8f2] flex flex-col items-center justify-center p-6">
        <div className="w-12 h-12 rounded-2xl bg-[#722f37] text-[#e8dcc6] flex items-center justify-center animate-pulse mb-4">
          <FiShoppingBag className="w-6 h-6" />
        </div>
        <p className="font-serif text-xl font-bold text-[#722f37]">Preparing Your Digital Table...</p>
        <p className="text-xs text-[#5c4b43] mt-1">Loading live menu & table context</p>
      </div>
    );
  }

  if (expiredInfo) {
    return (
      <div className="min-h-screen bg-[#fbf8f2] flex flex-col items-center justify-center p-6 text-center">
        <div className="w-full max-w-md bg-white border-2 border-[#722f37]/30 rounded-3xl p-7 shadow-sm space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-[#722f37] text-[#e8dcc6] font-serif text-xl font-bold flex items-center justify-center mx-auto">
            TF
          </div>
          <span className="inline-block px-3 py-1 rounded-full bg-amber-100 text-amber-900 text-[11px] font-bold">
            Service Paused • Subscription Ended
          </span>
          <h2 className="font-serif text-2xl font-bold text-[#722f37]">
            {expiredInfo.restaurantName}
          </h2>
          <p className="text-xs sm:text-sm text-[#5c4b43] leading-relaxed">
            {expiredInfo.message} Please call your table server directly to order while management renews their TABLEFLOW plan.
          </p>
          <button
            onClick={loadContextAndSession}
            className="w-full py-2.5 rounded-xl bg-[#722f37] text-[#e8dcc6] text-xs font-semibold"
          >
            Refresh Menu Status
          </button>
        </div>
      </div>
    );
  }

  if (error || !restaurant || !table) {
    return (
      <div className="min-h-screen bg-[#fbf8f2] flex flex-col items-center justify-center p-6 text-center">
        <h2 className="font-serif text-2xl font-bold text-[#722f37]">QR Session Unavailable</h2>
        <p className="text-sm text-[#5c4b43] mt-2 max-w-md">{error}</p>
        <Link
          to="/"
          className="mt-6 px-5 py-2.5 rounded-xl bg-[#722f37] text-[#e8dcc6] text-sm font-semibold"
        >
          Back to TABLEFLOW
        </Link>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#fbf8f2] pb-40 sm:pb-28 text-[#35251E] overflow-x-hidden">
      {/* Compact Mobile-First & Wide-Screen Responsive Restaurant Hero Header */}
      <div className="relative h-44 sm:h-52 lg:h-60 bg-[#722f37] overflow-hidden rounded-b-3xl shadow-md">
        {restaurant.coverImage && (
          <img
            src={restaurant.coverImage}
            alt={restaurant.name}
            className="w-full h-full object-cover opacity-35"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-[#35251E] via-[#722f37]/70 to-transparent" />

        {/* Top Bar Pills */}
        <div className="absolute top-3.5 left-3.5 right-3.5 sm:left-6 sm:right-6 lg:left-8 lg:right-8 max-w-7xl mx-auto flex items-center justify-between gap-2">
          <div className="px-3 py-1.5 rounded-full bg-[#D5A64A] text-[#35251E] text-xs font-bold shadow flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-[#722f37] animate-pulse" />
            <span>Table {table.tableNumber}</span>
            <span className="hidden xs:inline opacity-80">• {table.floorZone}</span>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => handleServiceRequest('water', 'Quick water request')}
              disabled={sendingService}
              className="px-3 py-1.5 rounded-full bg-[#fbf8f2]/95 active:scale-95 text-[#722f37] text-xs font-bold shadow inline-flex items-center gap-1.5 transition"
            >
              <FiDroplet className="w-3.5 h-3.5" />
              <span>Water</span>
            </button>
            <button
              onClick={() => setCartOpen(true)}
              aria-label="Open cart"
              className="relative w-9 h-9 rounded-full bg-[#fbf8f2]/95 active:scale-95 text-[#722f37] shadow inline-flex items-center justify-center transition"
            >
              <FiShoppingCart className="w-4 h-4" />
              {cartTotals.count > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#D5A64A] text-[#35251E] text-[10px] font-bold flex items-center justify-center shadow">
                  {cartTotals.count}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Brand Info */}
        <div className="absolute bottom-4 left-4 right-4 sm:left-6 sm:right-6 lg:left-8 lg:right-8 max-w-7xl mx-auto flex items-end gap-3.5">
          {restaurant.logo ? (
            <img
              src={restaurant.logo}
              alt={restaurant.name}
              className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl object-cover border-2 border-[#e8dcc6] shadow-lg shrink-0"
            />
          ) : (
            <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-[#e8dcc6] text-[#722f37] font-serif font-bold text-xl flex items-center justify-center border-2 border-[#D5A64A] shrink-0">
              {restaurant.name.charAt(0)}
            </div>
          )}
          <div className="min-w-0 text-[#FFF4DF]">
            <h1 className="font-serif text-xl sm:text-3xl font-bold truncate leading-tight">
              {restaurant.name}
            </h1>
            <p className="text-[11px] sm:text-sm text-[#e8dcc6]/90 truncate mt-0.5">
              {restaurant.tagline}
            </p>
          </div>
        </div>
      </div>

      {/* Responsive Content Frame: Mobile Single-Col -> Laptop/Desktop 12-Col Split */}
      <div className="max-w-7xl mx-auto px-3.5 sm:px-6 lg:px-8 pt-3.5 lg:pt-6 lg:grid lg:grid-cols-12 lg:gap-7 lg:items-start">
        <div className="lg:col-span-8 2xl:col-span-9 min-w-0">
        {/* Desktop/Tablet Segmented Tabs (Hidden on small mobile where fixed bottom dock is shown) */}
        <div className="hidden sm:grid grid-cols-3 gap-2 p-1.5 rounded-2xl bg-[#e8dcc6]/70 border border-[#b7a89a]/40 mb-4">
          <button
            onClick={() => setActiveTab('menu')}
            className={`py-2.5 px-3 rounded-xl text-sm font-semibold transition ${
              activeTab === 'menu'
                ? 'bg-[#722f37] text-[#e8dcc6] shadow-wine'
                : 'text-[#35251E] hover:bg-white/50'
            }`}
          >
            Digital Menu
          </button>
          <button
            onClick={() => setActiveTab('orders')}
            className={`py-2.5 px-3 rounded-xl text-sm font-semibold transition flex items-center justify-center gap-1.5 ${
              activeTab === 'orders'
                ? 'bg-[#722f37] text-[#e8dcc6] shadow-wine'
                : 'text-[#35251E] hover:bg-white/50'
            }`}
          >
            <span>My Orders</span>
            {sessionOrders.length > 0 && (
              <span className="px-1.5 rounded-full text-[10px] bg-[#D5A64A] text-[#35251E] font-bold">
                {sessionOrders.length}
              </span>
            )}
          </button>
          <button
            onClick={() => setActiveTab('service')}
            className={`py-2.5 px-3 rounded-xl text-sm font-semibold transition flex items-center justify-center gap-1.5 ${
              activeTab === 'service'
                ? 'bg-[#722f37] text-[#e8dcc6] shadow-wine'
                : 'text-[#35251E] hover:bg-white/50'
            }`}
          >
            <span>Call Staff</span>
            {openRequestsCount > 0 && <span className="w-2 h-2 rounded-full bg-[#D5A64A]" />}
          </button>
        </div>

        {/* Live Active Order Banner when browsing menu */}
        {activeTab === 'menu' && activeOrder && (
          <button
            onClick={() => setActiveTab('orders')}
            className="w-full mb-3.5 px-3.5 py-2.5 rounded-2xl bg-[#e8dcc6]/80 border border-[#722f37]/30 flex items-center justify-between gap-2 text-left active:scale-[0.99] transition"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-600 animate-ping shrink-0" />
              <div className="min-w-0">
                <p className="text-xs font-bold text-[#722f37] truncate">
                  {activeOrder.orderNumber} • {activeOrder.status.toUpperCase()}
                </p>
                <p className="text-[11px] text-[#5c4b43] truncate">
                  Tap to track live kitchen progress
                </p>
              </div>
            </div>
            <span className="text-[11px] font-bold text-[#722f37] shrink-0">Track →</span>
          </button>
        )}

        {/* MENU TAB */}
        {activeTab === 'menu' && (
          <div>
            {/* Sticky Mobile Search + Veg / Non-Veg Filter + Category Chips */}
            <div className="sticky top-0 z-20 bg-[#fbf8f2]/95 backdrop-blur-md pt-1 pb-2.5 -mx-3.5 px-3.5 sm:mx-0 sm:px-0 border-b border-[#b7a89a]/20 mb-3.5">
              <div className="flex flex-col sm:flex-row sm:items-center gap-2 mb-2.5">
                <div className="relative flex-1">
                  <FiSearch className="w-4 h-4 text-[#8d7d6f] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search dishes..."
                    className="w-full pl-9 pr-8 py-2.5 rounded-xl bg-white border border-[#b7a89a]/60 text-sm focus:outline-none focus:border-[#722f37]"
                  />
                  {searchQuery && (
                    <button
                      onClick={() => setSearchQuery('')}
                      aria-label="Clear search"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#8d7d6f] p-1"
                    >
                      <FiX className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {/* Dietary Filter: All / Veg / Non-Veg */}
                <div className="grid grid-cols-3 w-full sm:w-auto sm:inline-flex items-center p-1 rounded-xl bg-white border border-[#b7a89a]/60 gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => setDietFilter('all')}
                    className={`w-full sm:w-auto px-1.5 sm:px-3 py-2 sm:py-1.5 rounded-lg text-[11px] sm:text-xs font-semibold whitespace-nowrap leading-none inline-flex items-center justify-center transition min-h-[36px] sm:min-h-[34px] ${
                      dietFilter === 'all'
                        ? 'bg-[#722f37] text-[#e8dcc6]'
                        : 'text-[#35251E] hover:bg-[#e8dcc6]/50'
                    }`}
                  >
                    All
                  </button>
                  <button
                    type="button"
                    onClick={() => setDietFilter((d) => (d === 'veg' ? 'all' : 'veg'))}
                    className={`w-full sm:w-auto px-1.5 sm:px-3 py-2 sm:py-1.5 rounded-lg text-[11px] sm:text-xs font-semibold whitespace-nowrap leading-none inline-flex items-center justify-center gap-1 sm:gap-1.5 transition min-h-[36px] sm:min-h-[34px] border ${
                      dietFilter === 'veg'
                        ? 'bg-emerald-50 border-emerald-600 text-emerald-800'
                        : 'border-transparent text-[#35251E] hover:bg-emerald-50/50'
                    }`}
                  >
                    <VegBadge isVeg />
                    <span>Veg</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDietFilter((d) => (d === 'nonveg' ? 'all' : 'nonveg'))}
                    className={`w-full sm:w-auto px-1.5 sm:px-3 py-2 sm:py-1.5 rounded-lg text-[11px] sm:text-xs font-semibold whitespace-nowrap leading-none inline-flex items-center justify-center gap-1 sm:gap-1.5 transition min-h-[36px] sm:min-h-[34px] border ${
                      dietFilter === 'nonveg'
                        ? 'bg-red-50 border-red-600 text-red-800'
                        : 'border-transparent text-[#35251E] hover:bg-red-50/50'
                    }`}
                  >
                    <VegBadge isVeg={false} />
                    <span>Non-Veg</span>
                  </button>
                </div>
              </div>

              {/* Categories Horizontal Pills */}
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
                <button
                  onClick={() => setSelectedCategory('all')}
                  className={`px-3.5 py-2 rounded-full text-xs font-semibold whitespace-nowrap transition border ${
                    selectedCategory === 'all'
                      ? 'bg-[#722f37] text-[#e8dcc6] border-[#722f37]'
                      : 'bg-white text-[#35251E] border-[#b7a89a]/50'
                  }`}
                >
                  All ({dietTotalCount})
                </button>
                {categories.map((cat) => {
                  const count = categoryCounts[String(cat._id)] || 0;
                  return (
                    <button
                      key={cat._id}
                      onClick={() => setSelectedCategory(cat._id)}
                      className={`px-3.5 py-2 rounded-full text-xs font-semibold whitespace-nowrap transition border ${
                        selectedCategory === cat._id
                          ? 'bg-[#722f37] text-[#e8dcc6] border-[#722f37]'
                          : 'bg-white text-[#35251E] border-[#b7a89a]/50'
                      }`}
                    >
                      {cat.name} ({count})
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Category-Organized Menu Sections */}
            <div className="space-y-7">
              {groupedMenuSections.map(({ category, dishes }) => (
                <section key={category._id} className="space-y-3">
                  <div className="flex items-center justify-between gap-3 pb-2 border-b border-[#b7a89a]/40">
                    <div className="flex items-center gap-2.5">
                      <h2 className="font-serif text-lg sm:text-xl font-bold text-[#722f37]">
                        {category.name}
                      </h2>
                      <span className="px-2 py-0.5 rounded-full bg-[#e8dcc6] text-[#722f37] text-[11px] font-bold">
                        {dishes.length}
                      </span>
                    </div>
                    {selectedCategory !== 'all' && (
                      <button
                        type="button"
                        onClick={() => setSelectedCategory('all')}
                        className="text-xs font-semibold text-[#722f37] hover:underline"
                      >
                        View All Categories
                      </button>
                    )}
                  </div>

                  {/* Responsive Dish Grid: 1 col mobile & compact lg (beside cart), 2 cols tablet/laptop/big screens */}
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2 gap-3.5 lg:gap-4">
                    {dishes.map((item) => {
                      const qty = itemQtyInCart[item._id] || 0;
                      const hasOptions = Boolean(item.variants?.length || item.addOnIds?.length);

                      return (
                        <motion.div
                          key={item._id}
                          layout
                          initial={{ opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          className={`group relative overflow-hidden bg-[#FFFDF9] border border-[#b7a89a]/40 rounded-3xl p-3.5 sm:p-4 flex flex-col justify-between shadow-[0_4px_18px_rgba(53,37,30,0.06)] transition-all duration-200 ${
                            !item.isAvailable
                              ? 'opacity-60 grayscale'
                              : 'hover:shadow-[0_10px_28px_rgba(114,47,55,0.12)] hover:border-[#722f37]/35 active:border-[#722f37]'
                          }`}
                        >
                          {/* Subtle Editorial Corner Swoops & Leaf Watermark */}
                          <div className="pointer-events-none absolute -top-5 -left-5 w-16 h-16 rounded-br-[40px] bg-[#722f37]/90 opacity-90" />
                          <div className="pointer-events-none absolute -bottom-6 -right-6 w-24 h-16 rounded-tl-[48px] bg-[#722f37]/90 opacity-90" />
                          <svg
                            viewBox="0 0 80 120"
                            fill="none"
                            aria-hidden="true"
                            className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 w-16 h-24 text-[#722f37]/[0.07]"
                          >
                            <path
                              d="M15 110C22 72 44 42 70 14M44 46C34 38 30 26 32 14C44 16 54 26 52 40M30 74C18 68 12 56 14 44C26 46 36 56 34 68M54 68C64 62 72 52 72 40C62 42 52 50 52 62"
                              stroke="currentColor"
                              strokeWidth="2.5"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          </svg>

                          {/* Top Row: Large Food Image + Editorial Details */}
                          <div className="relative z-10 flex gap-3 xl:gap-4 items-start">
                            <div
                              onClick={() => item.isAvailable && openCustomizeModal(item)}
                              className="w-24 h-24 xl:w-28 xl:h-28 rounded-2xl overflow-hidden bg-[#e8dcc6] shrink-0 cursor-pointer relative shadow-md ring-2 ring-white"
                            >
                              {item.image ? (
                                <img
                                  src={item.image}
                                  alt={item.name}
                                  loading="lazy"
                                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                                />
                              ) : (
                                <div className="w-full h-full flex items-center justify-center text-[#722f37] font-serif font-bold text-2xl">
                                  {item.name.charAt(0)}
                                </div>
                              )}
                              {item.isPopular && (
                                <span className="absolute top-1.5 left-1.5 px-2 py-0.5 rounded-full bg-[#D5A64A] text-[#35251E] text-[9px] font-bold uppercase tracking-wider shadow-sm">
                                  ★ Popular
                                </span>
                              )}
                            </div>

                            <div
                              onClick={() => item.isAvailable && openCustomizeModal(item)}
                              className="flex-1 min-w-0 cursor-pointer pt-0.5"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <VegBadge isVeg={item.isVeg} />
                                  <span className="px-2 py-0.5 rounded-full bg-[#e8dcc6]/70 border border-[#b7a89a]/40 text-[10px] font-semibold text-[#35251E] truncate">
                                    {item.spiceLevel}
                                  </span>
                                </div>
                                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#5c4b43] whitespace-nowrap shrink-0">
                                  <FiClock className="w-3 h-3 text-[#722f37]" />
                                  {item.prepTimeMins}m
                                </span>
                              </div>

                              <h3 className="font-serif font-bold text-base xl:text-[18px] text-[#35251E] group-hover:text-[#722f37] transition-colors mt-1.5 leading-snug line-clamp-2">
                                {item.name}
                              </h3>

                              <div className="w-10 h-[3px] rounded-full bg-[#722f37] my-1.5 xl:my-2" />

                              <p className="text-[11px] sm:text-xs text-[#5c4b43] line-clamp-2 leading-relaxed">
                                {item.description}
                              </p>
                            </div>
                          </div>

                          {/* Bottom Row: Price + Curved Accent Under Image | Divider | Rounded Pill Buttons */}
                          <div className="relative z-10 mt-3.5 flex items-center gap-2.5 sm:gap-3 xl:gap-4">
                            <div className="w-24 xl:w-28 shrink-0 flex flex-col items-center justify-center">
                              <span className="font-bold text-xl xl:text-2xl text-[#722f37] tracking-tight leading-none whitespace-nowrap">
                                {formatINR(item.priceINR)}
                              </span>
                              <svg
                                viewBox="0 0 80 10"
                                fill="none"
                                aria-hidden="true"
                                className="w-14 xl:w-16 h-2 text-[#D5A64A] mt-1"
                              >
                                <path
                                  d="M4 7C26 2 54 2 76 6"
                                  stroke="currentColor"
                                  strokeWidth="2.5"
                                  strokeLinecap="round"
                                />
                              </svg>
                            </div>

                            <div className="flex-1 min-w-0 border-l border-[#e8dcc6] pl-2 sm:pl-3">
                              {!item.isAvailable ? (
                                <div className="h-9 flex items-center justify-end">
                                  <span className="inline-block text-[11px] font-semibold text-red-700 px-3 py-1.5 rounded-full bg-red-50 border border-red-200 whitespace-nowrap">
                                    Sold Out
                                  </span>
                                </div>
                              ) : (
                                <div className="flex items-center justify-end gap-1.5 sm:gap-2">
                                  <button
                                    type="button"
                                    onClick={() => openCustomizeModal(item)}
                                    className="px-2 sm:px-3 py-1.5 rounded-full bg-white/95 hover:bg-[#e8dcc6]/50 border border-[#722f37]/45 hover:border-[#722f37] text-[#722f37] text-[10.5px] sm:text-xs font-semibold whitespace-nowrap inline-flex items-center justify-center gap-1 h-8 sm:h-9 transition shadow-sm shrink-0"
                                  >
                                    <FiSliders className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                                    <span>Customize</span>
                                  </button>

                                  {qty > 0 ? (
                                    <div className="flex-1 sm:flex-none sm:min-w-[92px] inline-flex items-center justify-between rounded-full bg-[#722f37] text-[#FFF4DF] border border-[#D5A64A]/40 shadow-wine overflow-hidden h-8 sm:h-9">
                                      <button
                                        type="button"
                                        onClick={() => decrementMenuItemFromCard(item._id)}
                                        className="w-7 sm:w-8 h-full flex items-center justify-center hover:bg-[#592128] active:bg-[#592128]"
                                        aria-label="Decrease quantity"
                                      >
                                        <FiMinus className="w-3 sm:w-3.5 h-3 sm:h-3.5" />
                                      </button>
                                      <span className="px-1 text-[11px] sm:text-xs font-bold text-center">
                                        {qty}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => addDefaultItem(item)}
                                        className="w-7 sm:w-8 h-full flex items-center justify-center hover:bg-[#592128] active:bg-[#592128]"
                                        aria-label="Increase quantity"
                                      >
                                        <FiPlus className="w-3 sm:w-3.5 h-3 sm:h-3.5" />
                                      </button>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => addDefaultItem(item)}
                                      className="flex-1 sm:flex-none sm:min-w-[84px] px-2.5 sm:px-4 py-1.5 rounded-full bg-[#722f37] hover:bg-[#592128] active:scale-95 text-[#FFF4DF] border border-[#D5A64A]/40 text-[10.5px] sm:text-xs font-semibold inline-flex items-center justify-center gap-1 whitespace-nowrap transition shadow-wine h-8 sm:h-9"
                                    >
                                      <FiPlus className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                                      <span>Add</span>
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>
                        </motion.div>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>

            {filteredItems.length === 0 && (
              <div className="p-8 text-center bg-white rounded-2xl border border-[#b7a89a]/40 mt-4">
                <p className="font-serif text-lg text-[#722f37]">No matching dishes found</p>
                <p className="text-xs text-[#5c4b43] mt-1">Try clearing your search or dietary filter.</p>
                <button
                  onClick={() => {
                    setSearchQuery('');
                    setSelectedCategory('all');
                    setDietFilter('all');
                  }}
                  className="mt-3 px-4 py-2 rounded-xl bg-[#e8dcc6] text-[#722f37] text-xs font-semibold"
                >
                  Reset Filters
                </button>
              </div>
            )}
          </div>
        )}

        {/* LIVE ORDERS & BILLING TAB */}
        {activeTab === 'orders' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-serif text-lg sm:text-xl font-bold text-[#722f37]">
                Live Orders & Bill
              </h2>
              <button
                onClick={loadContextAndSession}
                className="px-3 py-1.5 rounded-xl bg-white border border-[#b7a89a]/50 text-xs font-semibold text-[#722f37] inline-flex items-center gap-1.5"
              >
                <FiRefreshCw className="w-3.5 h-3.5" /> Refresh
              </button>
            </div>

            {unpaidSittingOrders.length > 0 && (
              <div className="bg-gradient-to-br from-[#722f37] to-[#592128] text-[#e8dcc6] rounded-2xl p-4 sm:p-5 shadow-wine space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-[10px] uppercase tracking-[0.18em] text-[#D5A64A] font-bold">
                      Table {table.tableNumber} • Overall Unpaid Bill ({overallBillSummary.count} Order
                      {overallBillSummary.count > 1 ? 's' : ''})
                    </p>
                    <h3 className="font-serif text-xl sm:text-2xl font-bold text-white mt-0.5">
                      {formatINR(overallBillSummary.total)}
                    </h3>
                    <p className="text-[11px] text-[#e8dcc6]/80">
                      Subtotal {formatINR(overallBillSummary.subtotal)} + GST & Service{' '}
                      {formatINR(overallBillSummary.taxes)}
                    </p>
                  </div>
                  {receivedTpin && (
                    <div className="px-3 py-1.5 rounded-xl bg-white/10 border border-white/20 text-right">
                      <p className="text-[9px] uppercase tracking-wider text-[#e8dcc6]/75 font-semibold">
                        Active Table TPIN
                      </p>
                      <p className="font-mono text-base font-extrabold text-[#D5A64A] tracking-widest">
                        {receivedTpin}
                      </p>
                    </div>
                  )}
                </div>

                <p className="text-[11px] text-[#e8dcc6]/85">
                  The same TPIN applies to all orders for Table {table.tableNumber}. When you are done ordering, click Request Bill to add a waiter tip and choose how to pay.
                </p>

                {activeBillRequest && (
                  <div className="rounded-xl bg-[#FFFDF8]/15 border border-[#D5A64A]/70 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div>
                      <p className="font-bold text-[#FFF4DF] flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-[#D5A64A] animate-pulse" />
                        Bill Request Sent to Waiter •{' '}
                        {formatINR(
                          activeBillRequest.billDetails?.totalAmountINR || overallBillSummary.total
                        )}
                      </p>
                      <p className="text-[11px] text-[#e8dcc6]/90 mt-0.5">
                        Method: {String(activeBillRequest.billDetails?.paymentMethod || 'cash').toUpperCase()}
                        {Number(activeBillRequest.billDetails?.tipINR || 0) > 0
                          ? ` • Incl. ${formatINR(activeBillRequest.billDetails.tipINR)} Waiter Tip`
                          : ''}
                        {' • '}
                        {activeBillRequest.status === 'accepted' || activeBillRequest.status === 'in_progress'
                          ? `Accepted by ${activeBillRequest.assignedWaiterId?.name || 'Waiter'} (arriving to collect)`
                          : 'Waiting for waiter to collect bill & payment'}
                      </p>
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => setBillingOptionsOpen(true)}
                  disabled={paymentProcessing || sendingBillRequest}
                  className="w-full py-3.5 px-5 rounded-xl bg-[#D5A64A] hover:bg-[#c5963a] text-[#35251E] font-bold text-sm inline-flex items-center justify-center gap-2 shadow-sm transition disabled:opacity-60"
                >
                  <FiFileText className="w-4 h-4 shrink-0" />
                  <span>
                    {activeBillRequest
                      ? `Bill Requested (${formatINR(
                          activeBillRequest.billDetails?.totalAmountINR || overallBillSummary.total
                        )}) • Change Method / Tip`
                      : `Request Bill • ${formatINR(overallBillSummary.total)}`}
                  </span>
                </button>
              </div>
            )}

            {sessionOrders.length === 0 && lastDownloadableBill && (
              <div className="bg-emerald-50 border border-emerald-300 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-bold uppercase tracking-wider text-emerald-800">
                    Last Bill Settled • Thank You!
                  </p>
                  <p className="font-serif text-base font-bold text-[#35251E] truncate">
                    Bill {lastDownloadableBill.invoiceNumber} •{' '}
                    {formatINR(lastDownloadableBill.grandTotalINR)}
                  </p>
                  <p className="text-[11px] text-[#5c4b43]">
                    {lastDownloadableBill.collectedByName
                      ? `Collected by ${lastDownloadableBill.collectedByName} • `
                      : ''}
                    Method: {String(lastDownloadableBill.paymentMethod || 'cash').toUpperCase()}
                    {Number(lastDownloadableBill.tipINR || 0) > 0
                      ? ` • Tip ${formatINR(lastDownloadableBill.tipINR)}`
                      : ''}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setThankYouPopup(lastDownloadableBill)}
                    className="px-3.5 py-2 rounded-xl bg-white border border-emerald-300 text-emerald-900 text-xs font-semibold"
                  >
                    Summary
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      downloadBillReceipt({
                        order: { orderNumber: (lastDownloadableBill.orderNumbers || []).join(', ') },
                        invoice: lastDownloadableBill,
                      })
                    }
                    className="px-4 py-2 rounded-xl bg-[#722f37] text-[#e8dcc6] text-xs font-semibold inline-flex items-center gap-1.5 shadow-sm"
                  >
                    <FiDownload className="w-3.5 h-3.5" />
                    Download Bill
                  </button>
                </div>
              </div>
            )}

            {sessionOrders.length === 0 ? (
              <div className="bg-white border border-[#b7a89a]/40 rounded-2xl p-8 text-center">
                <FiShoppingBag className="w-10 h-10 text-[#b7a89a] mx-auto mb-2" />
                <p className="font-serif text-lg font-semibold">No orders placed yet</p>
                <p className="text-xs text-[#5c4b43] mt-1">
                  Explore our menu and place your first order directly from Table {table.tableNumber}.
                </p>
                <button
                  onClick={() => setActiveTab('menu')}
                  className="mt-4 px-5 py-2.5 rounded-xl bg-[#722f37] text-[#e8dcc6] text-xs font-semibold"
                >
                  Browse Menu
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                {sessionOrders.map((order) => {
                  const currentIdx = stepIndexForStatus(order.status);
                  const progressWidth = `${(currentIdx / (ORDER_STEPS.length - 1)) * 100}%`;

                  return (
                    <div
                      key={order._id}
                      className="bg-white border border-[#b7a89a]/50 rounded-2xl p-4 sm:p-5 shadow-sm space-y-4 flex flex-col justify-between"
                    >
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#b7a89a]/25">
                      <div>
                        <span className="font-serif font-bold text-base sm:text-lg text-[#722f37]">
                          {order.orderNumber}
                        </span>
                        <p className="text-[11px] text-[#5c4b43]">
                          {formatTimeAgo(order.createdAt)} • Table {order.tableNumber}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <StatusBadge status={order.status} />
                        <StatusBadge status={order.paymentStatus} />
                      </div>
                    </div>

                    {/* Mobile-Friendly Connected Timeline */}
                    <div className="relative pt-1 pb-1 px-1">
                      <div className="absolute left-6 right-6 top-4 h-0.5 bg-[#e8dcc6]">
                        <div
                          className="h-full bg-[#722f37] transition-all duration-500"
                          style={{ width: progressWidth }}
                        />
                      </div>
                      <div className="flex items-center justify-between relative z-10">
                        {ORDER_STEPS.map((step, idx) => {
                          const done = idx <= currentIdx;
                          return (
                            <div key={step.key} className="flex flex-col items-center flex-1 min-w-0">
                              <div
                                className={`w-6 h-6 sm:w-7 sm:h-7 rounded-full flex items-center justify-center text-[11px] font-bold border-2 transition-all ${
                                  done
                                    ? 'bg-[#722f37] border-[#722f37] text-[#e8dcc6]'
                                    : 'bg-[#fbf8f2] border-[#b7a89a] text-[#8d7d6f]'
                                }`}
                              >
                                {done ? <FiCheck className="w-3 h-3" /> : idx + 1}
                              </div>
                              <span
                                className={`text-[9px] sm:text-[10px] mt-1 font-semibold truncate max-w-full ${
                                  done ? 'text-[#722f37]' : 'text-[#8d7d6f]'
                                }`}
                              >
                                {step.label}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* Items */}
                    <div className="space-y-2 bg-[#fbf8f2] rounded-xl p-3 border border-[#b7a89a]/30">
                      {order.items.map((it, idx) => (
                        <div key={idx} className="flex items-start justify-between gap-2 text-xs">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 font-semibold text-[#35251E]">
                              <VegBadge isVeg={it.isVeg} />
                              <span className="truncate">
                                {it.quantity} × {it.name}
                              </span>
                            </div>
                            {it.selectedVariant?.name && (
                              <p className="text-[11px] text-[#5c4b43] ml-5">
                                {it.selectedVariant.name}
                              </p>
                            )}
                            {it.selectedAddOns?.length > 0 && (
                              <p className="text-[11px] text-[#5c4b43] ml-5">
                                + {it.selectedAddOns.map((a) => a.name).join(', ')}
                              </p>
                            )}
                            {it.specialInstructions && (
                              <p className="text-[11px] italic text-[#722f37] ml-5">
                                Note: {it.specialInstructions}
                              </p>
                            )}
                          </div>
                          <span className="font-semibold shrink-0">{formatINR(it.lineTotalINR)}</span>
                        </div>
                      ))}

                      <div className="pt-2 border-t border-[#b7a89a]/30 space-y-1 text-xs">
                        <div className="flex justify-between text-[#5c4b43]">
                          <span>Subtotal</span>
                          <span>{formatINR(order.subtotalINR)}</span>
                        </div>
                        <div className="flex justify-between text-[#5c4b43]">
                          <span>
                            GST ({restaurant.taxRatePercent}%) + Service ({restaurant.serviceChargePercent}%)
                          </span>
                          <span>
                            {formatINR((order.taxAmountINR || 0) + (order.serviceChargeINR || 0))}
                          </span>
                        </div>
                        <div className="flex justify-between font-bold text-sm text-[#722f37] pt-1">
                          <span>Grand Total</span>
                          <span>{formatINR(order.totalAmountINR)}</span>
                        </div>
                      </div>
                    </div>

                    {order.paymentStatus === 'paid' && (
                      <div className="pt-1 flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-emerald-700 inline-flex items-center gap-1.5">
                          <FiCheckCircle className="w-4 h-4" />
                          Settled via {order.paymentMethod?.toUpperCase()}
                        </span>
                        <div className="flex flex-wrap items-center gap-2">
                          {invoicesByOrderId[String(order._id)] && (
                            <button
                              onClick={() =>
                                setViewingBill({
                                  order,
                                  invoice: invoicesByOrderId[String(order._id)],
                                })
                              }
                              className="px-3.5 py-2 rounded-xl bg-[#722f37] text-[#e8dcc6] text-xs font-semibold inline-flex items-center gap-1.5"
                            >
                              <FiFileText className="w-3.5 h-3.5" />
                              View Bill
                            </button>
                          )}
                          {entitlements?.customerReviews !== false && (
                            <button
                              onClick={() => setReviewOpen(true)}
                              className="px-3.5 py-2 rounded-xl bg-[#D5A64A]/25 border border-[#D5A64A] text-[#35251E] text-xs font-semibold inline-flex items-center gap-1.5"
                            >
                              <FiStar className="w-3.5 h-3.5" />
                              Rate Experience
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
              </div>
            )}

            {latestInvoice && (
              <div className="bg-[#e8dcc6]/60 border border-[#b7a89a] rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <FiFileText className="w-6 h-6 text-[#722f37] shrink-0" />
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[#722f37] truncate">
                      GST Invoice {latestInvoice.invoiceNumber}
                    </p>
                    <p className="text-xs text-[#5c4b43]">
                      Paid {formatINR(latestInvoice.grandTotalINR)} • CGST {formatINR(latestInvoice.cgstINR)} + SGST {formatINR(latestInvoice.sgstINR)}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={() =>
                      setViewingBill({
                        order:
                          sessionOrders.find((o) => String(o._id) === String(latestInvoice.orderId)) ||
                          null,
                        invoice: latestInvoice,
                      })
                    }
                    className="px-3 py-1.5 rounded-xl bg-[#722f37] text-[#e8dcc6] text-xs font-semibold"
                  >
                    Open Bill
                  </button>
                  <span className="px-3 py-1 rounded-full bg-emerald-700 text-white text-[11px] font-bold">
                    PAID
                  </span>
                </div>
              </div>
            )}

            {/* Quick Feedback Card */}
            <div className="bg-white border border-[#b7a89a]/40 rounded-2xl p-4 flex items-center justify-between gap-3">
              <div>
                <p className="font-serif font-bold text-base text-[#722f37]">Enjoying your meal?</p>
                <p className="text-xs text-[#5c4b43]">Share feedback with the chef & team</p>
              </div>
              <button
                onClick={() => setReviewOpen(true)}
                className="px-4 py-2.5 rounded-xl bg-[#722f37] text-[#e8dcc6] text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
              >
                <FiAward className="w-4 h-4" /> Review
              </button>
            </div>
          </div>
        )}

        {/* SERVICE REQUESTS TAB */}
        {activeTab === 'service' && (
          <div className="space-y-4">
            <div className="bg-white border border-[#b7a89a]/50 rounded-2xl p-4 sm:p-5 shadow-sm">
              <h2 className="font-serif text-lg sm:text-xl font-bold text-[#722f37]">
                One-Tap Table Assistance
              </h2>
              <p className="text-xs text-[#5c4b43] mt-1">
                Waiter responds within 60 seconds or it automatically escalates to reception.
              </p>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3 mt-4">
                {[
                  { type: 'water', label: 'Request Water', icon: FiDroplet, desc: 'Chilled / Regular' },
                  { type: 'waiter', label: 'Call Waiter', icon: FiUserCheck, desc: 'Table assistance' },
                  { type: 'bill', label: 'Request Bill', icon: FiFileText, desc: 'Check / Card POS' },
                  { type: 'cleaning', label: 'Clean Table', icon: FiWind, desc: 'Clear plates / spill' },
                ].map((btn) => {
                  const Icon = btn.icon;
                  const active = serviceRequests.some(
                    (r) =>
                      r.type === btn.type &&
                      ['pending', 'escalated', 'accepted', 'in_progress'].includes(r.status)
                  );
                  return (
                    <button
                      key={btn.type}
                      disabled={sendingService}
                      onClick={() => {
                        if (btn.type === 'bill' && unpaidSittingOrders.length > 0) {
                          setBillingOptionsOpen(true);
                          return;
                        }
                        handleServiceRequest(btn.type, btn.label);
                      }}
                      className={`p-3.5 rounded-2xl border text-left transition active:scale-[0.98] relative ${
                        active
                          ? 'bg-[#e8dcc6]/70 border-[#722f37]'
                          : 'bg-[#fbf8f2] hover:bg-[#e8dcc6]/60 border-[#b7a89a]/60'
                      }`}
                    >
                      {active && (
                        <span className="absolute top-2.5 right-2.5 w-2 h-2 rounded-full bg-emerald-600 animate-ping" />
                      )}
                      <div className="w-10 h-10 rounded-xl bg-[#722f37] text-[#e8dcc6] flex items-center justify-center mb-2">
                        <Icon className="w-5 h-5" />
                      </div>
                      <p className="font-semibold text-sm text-[#35251E]">{btn.label}</p>
                      <p className="text-[11px] text-[#5c4b43]">{btn.desc}</p>
                    </button>
                  );
                })}
              </div>

              <div className="mt-4 flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={otherServiceText}
                  onChange={(e) => setOtherServiceText(e.target.value)}
                  placeholder="Baby chair, extra napkins, cutlery..."
                  className="flex-1 px-3.5 py-2.5 rounded-xl bg-[#fbf8f2] border border-[#b7a89a]/60 text-xs focus:outline-none focus:border-[#722f37]"
                />
                <button
                  disabled={sendingService || !otherServiceText.trim()}
                  onClick={() => handleServiceRequest('other', otherServiceText.trim())}
                  className="px-4 py-2.5 rounded-xl bg-[#722f37] disabled:opacity-50 text-[#e8dcc6] text-xs font-semibold shrink-0"
                >
                  Send Request
                </button>
              </div>
            </div>

            {/* Active & Past Requests */}
            <div className="space-y-2.5">
              <h3 className="font-serif text-base sm:text-lg font-bold text-[#722f37]">
                Table {table.tableNumber} Request Timeline
              </h3>
              {serviceRequests.length === 0 ? (
                <div className="bg-white border border-[#b7a89a]/40 rounded-2xl p-6 text-center text-xs text-[#5c4b43]">
                  No assistance requests sent during this dining session.
                </div>
              ) : (
                serviceRequests.map((reqItem) => (
                  <div
                    key={reqItem._id}
                    className="bg-white border border-[#b7a89a]/45 rounded-2xl p-3.5 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-[#e8dcc6] text-[#722f37] flex items-center justify-center shrink-0">
                        <FiBell className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold capitalize truncate">
                          {reqItem.type} Request
                        </p>
                        <p className="text-[11px] text-[#5c4b43] truncate">
                          {reqItem.details || 'Standard assistance'} • {formatTimeAgo(reqItem.createdAt)}
                        </p>
                        {reqItem.assignedWaiterId?.name && (
                          <p className="text-[11px] text-[#722f37] font-medium mt-0.5">
                            Assigned to {reqItem.assignedWaiterId.name}
                          </p>
                        )}
                      </div>
                    </div>
                    <StatusBadge status={reqItem.status} />
                  </div>
                ))
              )}
            </div>
          </div>
        )}
        </div>

        {/* Laptop & Big Screen Sticky Cart + Quick Service Sidebar */}
        <aside className="hidden lg:block lg:col-span-4 2xl:col-span-3 lg:sticky lg:top-6 space-y-5">
          <div className="bg-white border border-[#b7a89a]/55 rounded-3xl p-5 shadow-editorial space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-[#b7a89a]/30">
              <div>
                <h2 className="font-serif text-xl font-bold text-[#722f37]">
                  Table {table.tableNumber} Cart
                </h2>
                <p className="text-xs text-[#5c4b43]">{cartTotals.count} item(s) selected</p>
              </div>
              {cart.length > 0 && (
                <button
                  onClick={() => setCart([])}
                  className="text-xs font-semibold text-red-700 hover:underline"
                >
                  Clear
                </button>
              )}
            </div>

            {cart.length === 0 ? (
              <div className="py-8 text-center space-y-2">
                <FiShoppingCart className="w-9 h-9 text-[#b7a89a] mx-auto" />
                <p className="text-sm font-semibold text-[#35251E]">Your cart is empty</p>
                <p className="text-xs text-[#5c4b43]">
                  Select dishes from the menu to build your table order.
                </p>
              </div>
            ) : (
              <>
                <div className="space-y-2.5 max-h-[320px] overflow-y-auto pr-1">
                  {cart.map((c) => (
                    <div
                      key={c.cartKey}
                      className="flex items-center justify-between gap-2.5 p-2.5 rounded-xl bg-[#fbf8f2] border border-[#b7a89a]/40"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <VegBadge isVeg={c.isVeg} />
                          <p className="text-xs font-semibold truncate">{c.name}</p>
                        </div>
                        {c.variantName && (
                          <p className="text-[10px] text-[#5c4b43]">{c.variantName}</p>
                        )}
                        {c.addOns?.length > 0 && (
                          <p className="text-[10px] text-[#5c4b43] truncate">
                            + {c.addOns.map((a) => a.name).join(', ')}
                          </p>
                        )}
                        {c.specialInstructions && (
                          <p className="text-[10px] italic text-[#722f37] truncate">
                            “{c.specialInstructions}”
                          </p>
                        )}
                        <p className="text-xs font-bold text-[#722f37] mt-0.5">
                          {formatINR(c.unitPriceINR * c.quantity)}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          onClick={() => updateCartQty(c.cartKey, -1)}
                          className="w-7 h-7 rounded-lg bg-[#e8dcc6] flex items-center justify-center text-[#722f37]"
                        >
                          {c.quantity === 1 ? (
                            <FiTrash2 className="w-3 h-3" />
                          ) : (
                            <FiMinus className="w-3 h-3" />
                          )}
                        </button>
                        <span className="w-4 text-center text-xs font-bold">{c.quantity}</span>
                        <button
                          onClick={() => updateCartQty(c.cartKey, 1)}
                          className="w-7 h-7 rounded-lg bg-[#722f37] text-[#e8dcc6] flex items-center justify-center"
                        >
                          <FiPlus className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <div>
                  <label className="text-[11px] font-semibold text-[#5c4b43] block mb-1">
                    Kitchen Note
                  </label>
                  <input
                    type="text"
                    value={orderNotes}
                    onChange={(e) => setOrderNotes(e.target.value)}
                    placeholder="Allergies, course timing..."
                    className="w-full px-3 py-2 rounded-xl bg-[#fbf8f2] border border-[#b7a89a]/60 text-xs focus:outline-none focus:border-[#722f37]"
                  />
                </div>

                <div className="bg-[#e8dcc6]/60 rounded-xl p-3 space-y-1 text-xs">
                  <div className="flex justify-between">
                    <span>Subtotal</span>
                    <span>{formatINR(cartTotals.subtotal)}</span>
                  </div>
                  <div className="flex justify-between text-[#5c4b43]">
                    <span>GST ({restaurant.taxRatePercent}%)</span>
                    <span>{formatINR(cartTotals.tax)}</span>
                  </div>
                  <div className="flex justify-between text-[#5c4b43]">
                    <span>Service ({restaurant.serviceChargePercent}%)</span>
                    <span>{formatINR(cartTotals.service)}</span>
                  </div>
                  <div className="flex justify-between font-bold text-sm text-[#722f37] pt-1 border-t border-[#b7a89a]/50">
                    <span>Total Payable</span>
                    <span>{formatINR(cartTotals.total)}</span>
                  </div>
                </div>

                <button
                  onClick={handleOpenTpinForOrder}
                  disabled={submittingOrder || requestingTpin}
                  className="w-full py-3 rounded-xl bg-[#722f37] hover:bg-[#592128] text-[#e8dcc6] font-semibold text-xs shadow-wine disabled:opacity-60"
                >
                  {submittingOrder
                    ? 'Dispatching...'
                    : `Order Food • ${formatINR(cartTotals.total)}`}
                </button>
              </>
            )}
          </div>

          <div className="bg-[#fbf8f2] border border-[#b7a89a]/50 rounded-3xl p-4 space-y-2.5">
            <p className="text-xs font-bold uppercase tracking-wider text-[#722f37]">
              Quick Table Assistance
            </p>
            <div className="grid grid-cols-2 gap-2">
              {[
                { type: 'water', label: 'Water', icon: FiDroplet },
                { type: 'waiter', label: 'Waiter', icon: FiUserCheck },
                { type: 'bill', label: 'Bill', icon: FiFileText },
                { type: 'cleaning', label: 'Clean', icon: FiWind },
              ].map((q) => {
                const Icon = q.icon;
                return (
                  <button
                    key={q.type}
                    disabled={sendingService}
                    onClick={() => handleServiceRequest(q.type, `${q.label} request`)}
                    className="p-2.5 rounded-xl bg-white hover:bg-[#e8dcc6]/60 border border-[#b7a89a]/50 text-xs font-semibold text-[#35251E] inline-flex items-center gap-2 transition"
                  >
                    <Icon className="w-3.5 h-3.5 text-[#722f37]" />
                    <span>{q.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </aside>
      </div>

      {/* Floating Cart Bar (Mobile & Tablet only; Laptop/Desktop uses Sticky Sidebar) */}
      <AnimatePresence>
        {cart.length > 0 && (
          <motion.div
            initial={{ y: 80, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 80, opacity: 0 }}
            className="lg:hidden fixed bottom-[76px] sm:bottom-4 left-3.5 right-3.5 z-30 max-w-2xl mx-auto"
          >
            <button
              onClick={() => setCartOpen(true)}
              className="w-full px-4 py-3 rounded-2xl bg-[#722f37] hover:bg-[#592128] active:scale-[0.99] text-[#e8dcc6] shadow-wine flex items-center justify-between transition"
            >
              <div className="flex items-center gap-2.5">
                <span className="w-8 h-8 rounded-xl bg-[#D5A64A] text-[#35251E] font-bold text-sm flex items-center justify-center">
                  {cartTotals.count}
                </span>
                <div className="text-left">
                  <p className="text-[11px] text-[#e8dcc6]/80">Table {table.tableNumber} Cart</p>
                  <p className="text-sm font-bold">{formatINR(cartTotals.total)} (incl. taxes)</p>
                </div>
              </div>
              <span className="text-xs sm:text-sm font-bold bg-white/10 px-3 py-1.5 rounded-xl">
                View Cart →
              </span>
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Mobile Fixed Bottom Navigation Dock */}
      <nav className="sm:hidden fixed bottom-0 left-0 right-0 z-30 bg-[#fbf8f2]/95 backdrop-blur-md border-t border-[#b7a89a]/50 px-4 pt-2 pb-safe shadow-editorial">
        <div className="grid grid-cols-3 gap-2 max-w-md mx-auto">
          <button
            onClick={() => setActiveTab('menu')}
            className={`py-2 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition ${
              activeTab === 'menu' ? 'bg-[#722f37] text-[#e8dcc6]' : 'text-[#5c4b43]'
            }`}
          >
            <FiBookOpen className="w-4 h-4" />
            <span>Menu</span>
          </button>

          <button
            onClick={() => setActiveTab('orders')}
            className={`relative py-2 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition ${
              activeTab === 'orders' ? 'bg-[#722f37] text-[#e8dcc6]' : 'text-[#5c4b43]'
            }`}
          >
            <FiClipboard className="w-4 h-4" />
            <span>Orders</span>
            {sessionOrders.length > 0 && (
              <span className="absolute top-1 right-6 min-w-[16px] h-4 px-1 rounded-full bg-[#D5A64A] text-[#35251E] text-[9px] font-bold flex items-center justify-center">
                {sessionOrders.length}
              </span>
            )}
          </button>

          <button
            onClick={() => setActiveTab('service')}
            className={`relative py-2 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition ${
              activeTab === 'service' ? 'bg-[#722f37] text-[#e8dcc6]' : 'text-[#5c4b43]'
            }`}
          >
            <FiBell className="w-4 h-4" />
            <span>Call Staff</span>
            {openRequestsCount > 0 && (
              <span className="absolute top-1.5 right-7 w-2 h-2 rounded-full bg-[#D5A64A] animate-pulse" />
            )}
          </button>
        </div>
      </nav>

      {/* Dish Customization Bottom Sheet / Modal */}
      <Modal
        isOpen={Boolean(customizingItem)}
        onClose={() => setCustomizingItem(null)}
        title={customizingItem?.name || 'Customize Dish'}
        subtitle={customizingItem?.description}
      >
        {customizingItem && (
          <div className="space-y-4">
            {customizingItem.image && (
              <img
                src={customizingItem.image}
                alt={customizingItem.name}
                className="w-full h-40 sm:h-44 object-cover rounded-xl"
              />
            )}

            <div className="flex items-center justify-between text-xs text-[#5c4b43]">
              <VegBadge isVeg={customizingItem.isVeg} showLabel />
              <span className="inline-flex items-center gap-1">
                <FiClock className="w-3.5 h-3.5" />
                {customizingItem.prepTimeMins} mins • {customizingItem.spiceLevel}
              </span>
            </div>

            {customizingItem.variants?.length > 0 && (
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-[#722f37] mb-2">
                  Select Portion / Style
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {customizingItem.variants.map((v) => (
                    <button
                      key={v.name}
                      onClick={() => setSelectedVariantName(v.name)}
                      className={`p-3 rounded-xl border text-left text-xs transition ${
                        selectedVariantName === v.name
                          ? 'bg-[#722f37] text-[#e8dcc6] border-[#722f37]'
                          : 'bg-white border-[#b7a89a]/60'
                      }`}
                    >
                      <p className="font-semibold">{v.name}</p>
                      <p className="mt-0.5 opacity-90">{formatINR(v.priceINR)}</p>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {customizingItem.addOnIds?.length > 0 && (
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-[#722f37] mb-2">
                  Optional Add-ons
                </p>
                <div className="space-y-2">
                  {customizingItem.addOnIds.map((addon) => {
                    const checked = selectedAddOnIds.includes(addon._id);
                    return (
                      <label
                        key={addon._id}
                        className="flex items-center justify-between p-3 rounded-xl bg-white border border-[#b7a89a]/50 cursor-pointer text-xs"
                      >
                        <div className="flex items-center gap-2.5">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setSelectedAddOnIds((prev) =>
                                checked ? prev.filter((id) => id !== addon._id) : [...prev, addon._id]
                              )
                            }
                            className="w-4 h-4 accent-[#722f37]"
                          />
                          <VegBadge isVeg={addon.isVeg} />
                          <span className="font-medium">{addon.name}</span>
                        </div>
                        <span className="font-semibold text-[#722f37]">+{formatINR(addon.priceINR)}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Spice Level */}
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-[#722f37] mb-2">
                Spice Level
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {[
                  { label: 'Mild', heat: '•' },
                  { label: 'Medium', heat: '••' },
                  { label: 'Spicy', heat: '•••' },
                  { label: 'Extra Hot', heat: '••••' },
                ].map((sp) => (
                  <button
                    type="button"
                    key={sp.label}
                    onClick={() => setSelectedSpice(sp.label)}
                    className={`py-2.5 px-3 rounded-xl border text-xs font-semibold transition flex items-center justify-between ${
                      selectedSpice === sp.label
                        ? 'bg-[#722f37] text-[#e8dcc6] border-[#722f37] shadow-sm'
                        : 'bg-white border-[#b7a89a]/60 text-[#35251E]'
                    }`}
                  >
                    <span>{sp.label}</span>
                    <span
                      className={`text-[10px] tracking-tighter ${
                        selectedSpice === sp.label ? 'text-[#D5A64A]' : 'text-[#722f37]'
                      }`}
                    >
                      {sp.heat}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {/* Cooking & Oil Preference */}
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-[#722f37] mb-2">
                Preparation Style
              </p>
              <div className="grid grid-cols-2 gap-2">
                {['Chef Standard', 'Less Oil / Ghee', 'Extra Butter / Rich', 'Well Done / Crisp'].map(
                  (style) => (
                    <button
                      type="button"
                      key={style}
                      onClick={() => setSelectedCookStyle(style)}
                      className={`py-2.5 px-3 rounded-xl border text-xs font-medium text-left transition ${
                        selectedCookStyle === style
                          ? 'bg-[#e8dcc6] text-[#722f37] border-[#722f37] font-semibold'
                          : 'bg-white border-[#b7a89a]/60 text-[#35251E]'
                      }`}
                    >
                      {style}
                    </button>
                  )
                )}
              </div>
            </div>

            {/* Dietary / Allergen Modifiers */}
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-[#722f37] mb-2">
                Dietary & Allergen Preferences
              </p>
              <div className="flex flex-wrap gap-2">
                {[
                  'Jain (No Onion/Garlic)',
                  'No Coriander',
                  'Nut-Free Prep',
                  'Low Salt',
                  'No Sugar',
                ].map((pref) => {
                  const active = selectedDietaryPrefs.includes(pref);
                  return (
                    <button
                      type="button"
                      key={pref}
                      onClick={() =>
                        setSelectedDietaryPrefs((prev) =>
                          active ? prev.filter((p) => p !== pref) : [...prev, pref]
                        )
                      }
                      className={`px-3 py-1.5 rounded-full border text-xs font-semibold transition inline-flex items-center gap-1 ${
                        active
                          ? 'bg-[#722f37] text-[#e8dcc6] border-[#722f37]'
                          : 'bg-white border-[#b7a89a]/60 text-[#35251E]'
                      }`}
                    >
                      {active && <FiCheck className="w-3 h-3" />}
                      <span>{pref}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Serving Preference */}
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-[#722f37] mb-2">
                Serving Preference
              </p>
              <div className="flex flex-wrap gap-2">
                {['Serve Together', 'Serve First', 'Pack Takeaway'].map((srv) => (
                  <button
                    type="button"
                    key={srv}
                    onClick={() => setSelectedServingPref(srv)}
                    className={`flex-1 min-w-[100px] py-2 px-2.5 rounded-xl border text-[11px] font-semibold text-center transition ${
                      selectedServingPref === srv
                        ? 'bg-[#e8dcc6] text-[#722f37] border-[#722f37]'
                        : 'bg-white border-[#b7a89a]/60 text-[#5c4b43]'
                    }`}
                  >
                    {srv}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="text-xs font-bold uppercase tracking-wider text-[#722f37] block mb-1.5">
                Special Cooking Instructions
              </label>
              <textarea
                rows={2}
                value={itemInstructions}
                onChange={(e) => setItemInstructions(e.target.value)}
                placeholder="Any extra instructions for the chef..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#b7a89a]/60 text-xs focus:outline-none focus:border-[#722f37]"
              />
            </div>

            {/* Quantity + Confirm CTA */}
            <div className="flex items-center gap-2.5 pt-1">
              <div className="inline-flex items-center rounded-xl bg-[#e8dcc6] border border-[#b7a89a] overflow-hidden shrink-0">
                <button
                  type="button"
                  onClick={() => setCustomQty((q) => Math.max(1, q - 1))}
                  className="w-9 h-11 flex items-center justify-center text-[#722f37] hover:bg-[#b7a89a]/30"
                  aria-label="Decrease quantity"
                >
                  <FiMinus className="w-3.5 h-3.5" />
                </button>
                <span className="w-7 text-center text-sm font-bold text-[#35251E]">
                  {customQty}
                </span>
                <button
                  type="button"
                  onClick={() => setCustomQty((q) => Math.min(20, q + 1))}
                  className="w-9 h-11 flex items-center justify-center text-[#722f37] hover:bg-[#b7a89a]/30"
                  aria-label="Increase quantity"
                >
                  <FiPlus className="w-3.5 h-3.5" />
                </button>
              </div>

              <button
                type="button"
                onClick={confirmCustomizeAdd}
                className="flex-1 py-3.5 px-3 rounded-xl bg-[#722f37] hover:bg-[#592128] text-[#e8dcc6] text-xs sm:text-sm font-semibold shadow-wine truncate"
              >
                Add to Cart • {formatINR(customizedPricePreview)}
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Cart Review Bottom Sheet / Modal */}
      <Modal
        isOpen={cartOpen}
        onClose={() => setCartOpen(false)}
        title={`Your Order • Table ${table.tableNumber}`}
        subtitle={`${restaurant.name} • Instant Kitchen Dispatch`}
      >
        {cart.length === 0 ? (
          <div className="py-6 text-center space-y-3">
            <FiShoppingCart className="w-10 h-10 text-[#b7a89a] mx-auto" />
            <p className="font-serif text-lg font-semibold text-[#35251E]">
              Your table cart is empty
            </p>
            <p className="text-xs text-[#5c4b43]">
              Add dishes from the digital menu to send an order to the kitchen.
            </p>
            <button
              onClick={() => {
                setCartOpen(false);
                setActiveTab('menu');
              }}
              className="px-5 py-2.5 rounded-xl bg-[#722f37] text-[#e8dcc6] text-xs font-semibold"
            >
              Explore Menu
            </button>
          </div>
        ) : (
          <div className="space-y-4">
          {cart.map((c) => (
            <div
              key={c.cartKey}
              className="flex items-center justify-between gap-3 p-3 rounded-xl bg-white border border-[#b7a89a]/40"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <VegBadge isVeg={c.isVeg} />
                  <p className="text-sm font-semibold truncate">{c.name}</p>
                </div>
                {c.variantName && <p className="text-[11px] text-[#5c4b43]">{c.variantName}</p>}
                {c.addOns?.length > 0 && (
                  <p className="text-[11px] text-[#5c4b43]">
                    + {c.addOns.map((a) => a.name).join(', ')}
                  </p>
                )}
                {c.specialInstructions && (
                  <p className="text-[11px] italic text-[#722f37]">“{c.specialInstructions}”</p>
                )}
                <p className="text-xs font-bold text-[#722f37] mt-1">
                  {formatINR(c.unitPriceINR * c.quantity)}
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  onClick={() => updateCartQty(c.cartKey, -1)}
                  className="w-8 h-8 rounded-lg bg-[#e8dcc6] flex items-center justify-center text-[#722f37]"
                >
                  {c.quantity === 1 ? <FiTrash2 className="w-3.5 h-3.5" /> : <FiMinus className="w-3.5 h-3.5" />}
                </button>
                <span className="w-5 text-center text-sm font-bold">{c.quantity}</span>
                <button
                  onClick={() => updateCartQty(c.cartKey, 1)}
                  className="w-8 h-8 rounded-lg bg-[#722f37] text-[#e8dcc6] flex items-center justify-center"
                >
                  <FiPlus className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}

          <div>
            <label className="text-xs font-semibold text-[#5c4b43] block mb-1">
              Kitchen Note (Allergies, Course Timing)
            </label>
            <input
              type="text"
              value={orderNotes}
              onChange={(e) => setOrderNotes(e.target.value)}
              placeholder="e.g., Serve starters first, nut allergy..."
              className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#b7a89a]/60 text-xs focus:outline-none focus:border-[#722f37]"
            />
          </div>

          <div className="bg-[#e8dcc6]/60 rounded-xl p-3.5 space-y-1.5 text-xs">
            <div className="flex justify-between">
              <span>Item Total</span>
              <span>{formatINR(cartTotals.subtotal)}</span>
            </div>
            <div className="flex justify-between text-[#5c4b43]">
              <span>GST ({restaurant.taxRatePercent}%)</span>
              <span>{formatINR(cartTotals.tax)}</span>
            </div>
            <div className="flex justify-between text-[#5c4b43]">
              <span>Service Charge ({restaurant.serviceChargePercent}%)</span>
              <span>{formatINR(cartTotals.service)}</span>
            </div>
            <div className="flex justify-between font-bold text-base text-[#722f37] pt-1 border-t border-[#b7a89a]/50">
              <span>Total Payable</span>
              <span>{formatINR(cartTotals.total)}</span>
            </div>
          </div>

          <button
            onClick={handleOpenTpinForOrder}
            disabled={submittingOrder || requestingTpin}
            className="w-full py-3.5 rounded-xl bg-[#722f37] hover:bg-[#592128] text-[#e8dcc6] font-semibold text-sm shadow-wine disabled:opacity-60"
          >
            {submittingOrder ? 'Dispatching to Kitchen...' : `Order Food • ${formatINR(cartTotals.total)}`}
          </button>
        </div>
        )}
      </Modal>

      {/* Razorpay Checkout Simulation Modal */}
      <Modal
        isOpen={Boolean(razorpayModalData)}
        onClose={() => setRazorpayModalData(null)}
        title="Razorpay Secure Checkout"
        subtitle="UPI • Cards • NetBanking (Indian INR Test Gateway)"
      >
        {razorpayModalData && (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-[#722f37] text-[#e8dcc6] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs opacity-80 truncate">{restaurant.name}</p>
                <p className="font-serif text-base sm:text-lg font-bold">
                  {razorpayModalData.title || `Order ${razorpayModalData.order?.orderNumber}`}
                </p>
                <p className="text-[11px] opacity-75 truncate">
                  RZP ID: {razorpayModalData.razorpayOrder.id}
                </p>
              </div>
              <div className="text-right shrink-0">
                <p className="text-xs opacity-80">Amount</p>
                <p className="text-xl sm:text-2xl font-bold text-[#D5A64A]">
                  {formatINR(razorpayModalData.totalAmountINR ?? razorpayModalData.order?.totalAmountINR)}
                </p>
              </div>
            </div>

            <div className="space-y-2 text-xs">
              <div className="p-3 rounded-xl bg-white border border-[#722f37]/40 flex items-center justify-between">
                <span className="font-semibold">UPI / QR (GPay, PhonePe, Paytm)</span>
                <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold">
                  Instant
                </span>
              </div>
              <div className="p-3 rounded-xl bg-white border border-[#b7a89a]/50 flex items-center justify-between">
                <span className="font-medium">Credit / Debit Card</span>
                <span className="text-[#8d7d6f]">Visa • Mastercard • RuPay</span>
              </div>
            </div>

            <button
              onClick={completeSimulatedRazorpay}
              disabled={paymentProcessing}
              className="w-full py-3.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-semibold text-sm flex items-center justify-center gap-2"
            >
              <FiCheckCircle className="w-4 h-4" />
              {paymentProcessing
                ? 'Verifying Signature...'
                : `Authorize & Pay ${formatINR(
                    razorpayModalData.totalAmountINR ?? razorpayModalData.order?.totalAmountINR
                  )}`}
            </button>
          </div>
        )}
      </Modal>

      {/* Generated Tax Bill / Receipt Modal */}
      <Modal
        isOpen={Boolean(viewingBill?.invoice)}
        onClose={() => setViewingBill(null)}
        title={`Tax Bill • ${viewingBill?.invoice?.invoiceNumber || ''}`}
        subtitle={`${restaurant.name} • Table ${viewingBill?.invoice?.tableNumber || table.tableNumber}`}
      >
        {viewingBill?.invoice && (
          <div className="space-y-4">
            <div className="bg-white border border-[#b7a89a]/60 rounded-2xl p-4 space-y-3">
              <div className="flex items-start justify-between gap-2 pb-3 border-b border-dashed border-[#b7a89a]">
                <div>
                  <p className="font-serif font-bold text-lg text-[#722f37]">{restaurant.name}</p>
                  {restaurant.address?.city && (
                    <p className="text-[11px] text-[#5c4b43]">
                      {restaurant.address.street ? `${restaurant.address.street}, ` : ''}
                      {restaurant.address.city}
                    </p>
                  )}
                  {restaurant.gstNumber && (
                    <p className="text-[10px] text-[#8d7d6f] mt-0.5">
                      GSTIN: {restaurant.gstNumber}
                    </p>
                  )}
                </div>
                <span className="px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold uppercase">
                  {viewingBill.invoice.status}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-[11px] text-[#5c4b43]">
                <div>
                  <span className="font-semibold text-[#35251E]">Bill No:</span>{' '}
                  {viewingBill.invoice.invoiceNumber}
                </div>
                <div className="text-right">
                  <span className="font-semibold text-[#35251E]">Table:</span>{' '}
                  {viewingBill.invoice.tableNumber}
                </div>
                <div>
                  <span className="font-semibold text-[#35251E]">Payment:</span>{' '}
                  {String(viewingBill.invoice.paymentMethod || 'razorpay').toUpperCase()}
                </div>
                <div className="text-right">
                  {new Date(viewingBill.invoice.issuedAt).toLocaleString('en-IN', {
                    dateStyle: 'short',
                    timeStyle: 'short',
                  })}
                </div>
              </div>

              <div className="border-t border-b border-dashed border-[#b7a89a] py-2.5 space-y-1.5 text-xs">
                {(viewingBill.invoice.lineItems || []).map((li, i) => (
                  <div key={i} className="flex justify-between gap-2">
                    <span className="text-[#35251E]">
                      {li.quantity} × {li.name}
                    </span>
                    <span className="font-semibold shrink-0">{formatINR(li.totalINR)}</span>
                  </div>
                ))}
              </div>

              <div className="space-y-1 text-xs">
                <div className="flex justify-between text-[#5c4b43]">
                  <span>Subtotal</span>
                  <span>{formatINR(viewingBill.invoice.subtotalINR)}</span>
                </div>
                <div className="flex justify-between text-[#5c4b43]">
                  <span>CGST</span>
                  <span>{formatINR(viewingBill.invoice.cgstINR)}</span>
                </div>
                <div className="flex justify-between text-[#5c4b43]">
                  <span>SGST</span>
                  <span>{formatINR(viewingBill.invoice.sgstINR)}</span>
                </div>
                <div className="flex justify-between text-[#5c4b43]">
                  <span>Service Charge</span>
                  <span>{formatINR(viewingBill.invoice.serviceChargeINR)}</span>
                </div>
                {Number(viewingBill.invoice.tipINR || 0) > 0 && (
                  <div className="flex justify-between text-[#722f37] font-semibold">
                    <span>Waiter Tip</span>
                    <span>{formatINR(viewingBill.invoice.tipINR)}</span>
                  </div>
                )}
                <div className="flex justify-between font-bold text-base text-[#722f37] pt-2 border-t border-[#b7a89a]/40">
                  <span>Grand Total</span>
                  <span>{formatINR(viewingBill.invoice.grandTotalINR)}</span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => window.print()}
                className="py-3 px-3 rounded-xl bg-[#e8dcc6] text-[#35251E] border border-[#b7a89a] text-xs font-semibold inline-flex items-center justify-center gap-1.5"
              >
                <FiPrinter className="w-4 h-4" />
                Print Bill
              </button>
              <button
                type="button"
                onClick={() => downloadBillReceipt(viewingBill)}
                className="py-3 px-3 rounded-xl bg-[#722f37] text-[#e8dcc6] text-xs font-semibold inline-flex items-center justify-center gap-1.5 shadow-wine"
              >
                <FiDownload className="w-4 h-4" />
                Download Bill
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Review Modal */}
      <Modal
        isOpen={reviewOpen}
        onClose={() => setReviewOpen(false)}
        title="Rate Your Dining Experience"
        subtitle={restaurant.name}
      >
        <form onSubmit={handleSubmitReview} className="space-y-4">
          <div>
            <label className="text-xs font-semibold text-[#5c4b43] block mb-1">
              Your Name (Optional)
            </label>
            <input
              type="text"
              value={reviewForm.customerName}
              onChange={(e) => setReviewForm((f) => ({ ...f, customerName: e.target.value }))}
              placeholder="Guest Diner"
              className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#b7a89a]/60 text-sm"
            />
          </div>

          {[
            { key: 'rating', label: 'Overall Experience' },
            { key: 'foodRating', label: 'Food Quality & Taste' },
            { key: 'serviceRating', label: 'Waiter & QR Service' },
          ].map((row) => (
            <div key={row.key} className="flex items-center justify-between">
              <span className="text-xs font-semibold">{row.label}</span>
              <div className="flex gap-1">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    type="button"
                    key={star}
                    onClick={() => setReviewForm((f) => ({ ...f, [row.key]: star }))}
                    className={`p-1.5 ${
                      star <= reviewForm[row.key] ? 'text-[#D5A64A]' : 'text-[#b7a89a]'
                    }`}
                  >
                    <FiStar className="w-5 h-5 fill-current" />
                  </button>
                ))}
              </div>
            </div>
          ))}

          <div>
            <label className="text-xs font-semibold text-[#5c4b43] block mb-1">Comments</label>
            <textarea
              rows={3}
              value={reviewForm.comment}
              onChange={(e) => setReviewForm((f) => ({ ...f, comment: e.target.value }))}
              placeholder="Tell us what you loved..."
              className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#b7a89a]/60 text-sm"
            />
          </div>

          <button
            type="submit"
            disabled={submittingReview}
            className="w-full py-3.5 rounded-xl bg-[#722f37] text-[#e8dcc6] font-semibold text-sm"
          >
            {submittingReview ? 'Submitting...' : 'Submit Feedback'}
          </button>
        </form>
      </Modal>

      {/* Animated Table TPIN Verification Popup */}
      <AnimatePresence>
        {tpinModalOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          >
            <motion.div
              initial={{ opacity: 0, y: 48, scale: 0.94 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 36, scale: 0.94 }}
              transition={{ type: 'spring', stiffness: 320, damping: 26 }}
              className="w-full sm:max-w-md bg-[#FFFDF8] rounded-t-3xl sm:rounded-3xl border border-[#b7a89a]/50 shadow-2xl overflow-hidden"
            >
              {/* Top Burgundy Banner */}
              <div className="bg-gradient-to-r from-[#722f37] to-[#592128] px-5 py-4 text-[#e8dcc6] flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <motion.div
                    animate={
                      tpinStatus === 'sent'
                        ? { scale: [1, 1.12, 1], rotate: [0, 6, -6, 0] }
                        : { scale: [1, 1.08, 1] }
                    }
                    transition={{ duration: 1.8, repeat: Infinity }}
                    className="w-10 h-10 rounded-xl bg-[#e8dcc6]/15 border border-[#e8dcc6]/30 flex items-center justify-center text-[#D5A64A]"
                  >
                    <FiKey className="w-5 h-5" />
                  </motion.div>
                  <div>
                    <p className="text-[10px] uppercase tracking-[0.18em] text-[#e8dcc6]/80 font-semibold">
                      Table {table?.tableNumber} • Order Security
                    </p>
                    <h3 className="font-display text-lg font-bold text-[#FFFDF8]">
                      Enter Table TPIN
                    </h3>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setTpinModalOpen(false)}
                  className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-[#e8dcc6]"
                  aria-label="Close TPIN dialog"
                >
                  <FiX className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleSubmitOrder} className="p-5 space-y-4">
                {/* Order Summary Bar */}
                <div className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-[#f5efe4] border border-[#b7a89a]/40 text-xs">
                  <span className="text-[#5c4b43] font-medium">
                    {cart.reduce((s, c) => s + c.quantity, 0)} item(s) ready for Kitchen
                  </span>
                  <span className="font-bold text-[#722f37] text-sm">
                    {formatINR(cartTotals.total)}
                  </span>
                </div>

                {/* Animated Status / Receptionist TPIN Delivery Card */}
                <AnimatePresence mode="wait">
                  {tpinStatus === 'sent' && receivedTpin ? (
                    <motion.div
                      key="tpin-received"
                      initial={{ opacity: 0, y: -10, scale: 0.94 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.95 }}
                      transition={{ type: 'spring', stiffness: 360, damping: 24 }}
                      className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-300 shadow-sm"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-emerald-800">
                          <FiCheckCircle className="w-4 h-4 shrink-0" />
                          <span className="text-xs font-bold">
                            TPIN Received from Reception!
                          </span>
                        </div>
                        <span className="text-[10px] uppercase font-bold px-2 py-0.5 rounded-full bg-emerald-600 text-white">
                          Table {table?.tableNumber}
                        </span>
                      </div>
                      <p className="text-[11px] text-emerald-700 mt-1">
                        Enter this 4-digit code below to verify and place your order:
                      </p>
                      <div className="mt-2.5 flex items-center justify-center gap-2">
                        {receivedTpin.split('').map((d, i) => (
                          <motion.span
                            key={`${d}-${i}`}
                            initial={{ scale: 0.6, opacity: 0 }}
                            animate={{ scale: 1, opacity: 1 }}
                            transition={{ delay: i * 0.07, type: 'spring', stiffness: 350 }}
                            className="w-10 h-11 rounded-xl bg-white border border-emerald-300 text-emerald-900 font-mono text-xl font-extrabold flex items-center justify-center shadow-xs"
                          >
                            {d}
                          </motion.span>
                        ))}
                      </div>
                    </motion.div>
                  ) : (
                    <motion.div
                      key="tpin-waiting"
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -8 }}
                      className="p-3.5 rounded-2xl bg-[#FFF4DF] border border-[#D5A64A]/60"
                    >
                      <div className="flex items-start gap-3">
                        <motion.div
                          animate={{ rotate: [0, 12, -12, 0] }}
                          transition={{ duration: 2.2, repeat: Infinity }}
                          className="w-8 h-8 rounded-lg bg-[#D5A64A]/20 text-[#8a6116] flex items-center justify-center shrink-0 mt-0.5"
                        >
                          <FiSend className="w-4 h-4" />
                        </motion.div>
                        <div className="flex-1">
                          <p className="text-xs font-bold text-[#35251E]">
                            {requestingTpin
                              ? 'Generating Table TPIN...'
                              : 'TPIN Requested at Reception'}
                          </p>
                          <p className="text-[11px] text-[#5c4b43] mt-0.5 leading-relaxed">
                            A unique 4-digit TPIN has been generated for{' '}
                            <strong>Table {table?.tableNumber}</strong> on the Receptionist Dashboard.
                            Wait for Reception to send it to your screen or share it at your table.
                          </p>
                        </div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>

                {/* Animated 4-Digit TPIN Input Boxes */}
                <div>
                  <label className="text-xs font-semibold text-[#5c4b43] flex items-center justify-between mb-2">
                    <span className="inline-flex items-center gap-1.5">
                      <FiLock className="w-3.5 h-3.5 text-[#722f37]" />
                      Enter 4-Digit Table TPIN
                    </span>
                    <button
                      type="button"
                      onClick={requestFreshTpin}
                      disabled={requestingTpin}
                      className="text-[11px] font-semibold text-[#722f37] hover:underline inline-flex items-center gap-1 disabled:opacity-50"
                    >
                      <FiRefreshCw className={`w-3 h-3 ${requestingTpin ? 'animate-spin' : ''}`} />
                      {tpinStatus === 'sent' ? 'Same PIN Until Paid' : 'Resend Request'}
                    </button>
                  </label>

                  <motion.div
                    key={tpinShakeKey}
                    animate={
                      tpinShakeKey > 0
                        ? { x: [0, -12, 12, -9, 9, -5, 5, 0] }
                        : { x: 0 }
                    }
                    transition={{ duration: 0.42 }}
                    className="grid grid-cols-4 gap-3"
                  >
                    {tpinDigits.map((digit, idx) => (
                      <motion.input
                        key={idx}
                        ref={(el) => {
                          tpinInputRefs.current[idx] = el;
                        }}
                        type="tel"
                        inputMode="numeric"
                        maxLength={4}
                        value={digit}
                        animate={digit ? { scale: [1, 1.07, 1] } : { scale: 1 }}
                        transition={{ duration: 0.2 }}
                        onChange={(e) => handleTpinDigitChange(idx, e.target.value)}
                        onKeyDown={(e) => handleTpinKeyDown(idx, e)}
                        placeholder="•"
                        aria-label={`TPIN digit ${idx + 1}`}
                        className={`h-14 rounded-2xl text-center font-mono text-2xl font-extrabold border-2 transition-colors focus:outline-none ${
                          digit
                            ? 'bg-white border-[#722f37] text-[#35251E] shadow-sm'
                            : 'bg-[#F8F1E7] border-[#b7a89a]/70 text-[#35251E] focus:border-[#722f37] focus:bg-white'
                        }`}
                      />
                    ))}
                  </motion.div>
                </div>

                {/* Submit / Cancel Buttons */}
                <div className="pt-1 flex gap-2.5">
                  <button
                    type="button"
                    onClick={() => setTpinModalOpen(false)}
                    className="px-4 py-3.5 rounded-xl border border-[#b7a89a]/70 text-[#35251E] text-xs font-semibold hover:bg-[#e8dcc6]/40"
                  >
                    Back
                  </button>
                  <button
                    type="submit"
                    disabled={submittingOrder}
                    className="flex-1 py-3.5 rounded-xl bg-[#722f37] hover:bg-[#592128] text-[#e8dcc6] font-semibold text-sm shadow-wine disabled:opacity-60 inline-flex items-center justify-center gap-2"
                  >
                    <FiCheckCircle className="w-4 h-4" />
                    {submittingOrder ? 'Verifying & Ordering...' : 'Verify TPIN & Order Food'}
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Animated Wrong TPIN Error Popup */}
      <AnimatePresence>
        {tpinErrorPopup.open && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[70] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.78, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.85, y: 16 }}
              transition={{ type: 'spring', stiffness: 420, damping: 24 }}
              className="w-full max-w-sm bg-[#FFFDF8] rounded-3xl border-2 border-red-300 shadow-2xl p-6 text-center"
            >
              <motion.div
                animate={{ rotate: [0, -14, 14, -10, 10, -4, 4, 0], scale: [1, 1.1, 1] }}
                transition={{ duration: 0.6 }}
                className="w-16 h-16 mx-auto rounded-2xl bg-red-100 border border-red-200 text-red-600 flex items-center justify-center"
              >
                <FiAlertTriangle className="w-8 h-8" />
              </motion.div>

              <h3 className="font-display text-xl font-bold text-[#722f37] mt-4">
                {tpinErrorPopup.title || 'Wrong TPIN Entered!'}
              </h3>
              <p className="text-xs sm:text-sm text-[#5c4b43] mt-2 leading-relaxed">
                {tpinErrorPopup.message}
              </p>

              <div className="mt-5 flex gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setTpinErrorPopup({ open: false, title: '', message: '' });
                    setTpinDigits(['', '', '', '']);
                    setTimeout(() => {
                      tpinInputRefs.current[0]?.focus();
                    }, 80);
                  }}
                  className="flex-1 py-3 rounded-xl bg-red-600 hover:bg-red-700 text-white font-semibold text-xs sm:text-sm shadow-sm"
                >
                  Try Entering Again
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Split Bill Count Input Modal */}
      <AnimatePresence>
        {splitBillModalOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          >
            <motion.div
              initial={{ opacity: 0, y: 40, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 32, scale: 0.95 }}
              transition={{ type: 'spring', stiffness: 330, damping: 26 }}
              className="w-full sm:max-w-md bg-[#FFFDF8] rounded-t-3xl sm:rounded-3xl border border-[#b7a89a]/50 shadow-2xl overflow-hidden"
            >
              <div className="bg-gradient-to-r from-[#722f37] to-[#592128] px-5 py-4 text-[#e8dcc6] flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-[#e8dcc6]/15 border border-[#e8dcc6]/30 flex items-center justify-center text-[#D5A64A]">
                    <FiUsers className="w-5 h-5" />
                  </div>
                  <div>
                    <p className="text-[10px] uppercase tracking-[0.18em] text-[#e8dcc6]/80 font-semibold">
                      Table {table.tableNumber} • Group Billing
                    </p>
                    <h3 className="font-display text-lg font-bold text-[#FFFDF8]">
                      Split Overall Bill
                    </h3>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSplitBillModalOpen(false)}
                  className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-[#e8dcc6]"
                  aria-label="Close split bill dialog"
                >
                  <FiX className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleCalculateSplitBill} className="p-5 space-y-4">
                <div className="flex items-center justify-between px-4 py-3 rounded-xl bg-[#f5efe4] border border-[#b7a89a]/40 text-xs">
                  <span className="text-[#5c4b43] font-medium">
                    Overall Table Bill{parsedTipAmount > 0 ? ' (incl. Tip)' : ''}
                  </span>
                  <span className="font-bold text-[#722f37] text-base">
                    {formatINR(overallBillSummary.total + parsedTipAmount)}
                  </span>
                </div>

                <div>
                  <label className="text-xs font-semibold text-[#5c4b43] block mb-2">
                    Enter Number of People to Split Bill
                  </label>
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() =>
                        setSplitPeopleInput((v) => String(Math.max(2, (parseInt(v, 10) || 2) - 1)))
                      }
                      className="w-11 h-12 rounded-xl bg-[#e8dcc6] hover:bg-[#d7c6ab] text-[#722f37] flex items-center justify-center font-bold"
                    >
                      <FiMinus className="w-4 h-4" />
                    </button>
                    <input
                      type="number"
                      min={2}
                      max={50}
                      value={splitPeopleInput}
                      onChange={(e) => {
                        setSplitError('');
                        setSplitPeopleInput(e.target.value);
                      }}
                      placeholder="e.g. 4"
                      className="flex-1 h-12 px-4 rounded-xl bg-white border-2 border-[#b7a89a]/60 focus:border-[#722f37] text-center font-mono text-xl font-bold text-[#35251E] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setSplitPeopleInput((v) => String(Math.min(50, (parseInt(v, 10) || 1) + 1)))
                      }
                      className="w-11 h-12 rounded-xl bg-[#722f37] hover:bg-[#592128] text-[#e8dcc6] flex items-center justify-center font-bold"
                    >
                      <FiPlus className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Quick Presets */}
                  <div className="flex items-center gap-2 mt-2.5 flex-wrap">
                    {[2, 3, 4, 5, 6, 8].map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => {
                          setSplitError('');
                          setSplitPeopleInput(String(n));
                        }}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
                          String(splitPeopleInput) === String(n)
                            ? 'bg-[#722f37] text-[#e8dcc6] border-[#722f37]'
                            : 'bg-white text-[#5c4b43] border-[#b7a89a]/50 hover:border-[#722f37]'
                        }`}
                      >
                        {n} People
                      </button>
                    ))}
                  </div>

                  {splitError && (
                    <p className="text-xs font-semibold text-red-600 mt-2">{splitError}</p>
                  )}
                </div>

                <div className="flex gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => setSplitBillModalOpen(false)}
                    className="px-4 py-3 rounded-xl border border-[#b7a89a]/70 text-[#35251E] text-xs font-semibold hover:bg-[#e8dcc6]/40"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="flex-1 py-3 rounded-xl bg-[#722f37] hover:bg-[#592128] text-[#e8dcc6] font-semibold text-sm shadow-wine"
                  >
                    Show Split Amount
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Split Bill Per-Person Popup Card */}
      <AnimatePresence>
        {splitResultPopup && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.88, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 16 }}
              transition={{ type: 'spring', stiffness: 360, damping: 25 }}
              className="w-full max-w-md bg-[#FFFDF8] rounded-3xl border-2 border-[#D5A64A] shadow-2xl overflow-hidden"
            >
              <div className="bg-gradient-to-br from-[#722f37] to-[#592128] px-5 py-4 text-[#e8dcc6] flex items-center justify-between">
                <div>
                  <p className="text-[10px] uppercase tracking-[0.18em] text-[#D5A64A] font-bold">
                    Table {table.tableNumber} • Split Summary
                  </p>
                  <h3 className="font-display text-lg font-bold text-white">
                    Split Among {splitResultPopup.peopleCount} People
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setSplitResultPopup(null)}
                  className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-[#e8dcc6]"
                  aria-label="Close split popup card"
                >
                  <FiX className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 space-y-4">
                {/* Per-Person Amount Highlight Card */}
                <div className="rounded-2xl bg-[#FFF4DF] border border-[#D5A64A]/70 p-4 text-center space-y-1">
                  <p className="text-[11px] uppercase tracking-[0.15em] font-bold text-[#8a6116]">
                    Amount Each Person Has To Pay
                  </p>
                  <p className="font-serif text-3xl sm:text-4xl font-extrabold text-[#722f37]">
                    {formatINR(splitResultPopup.perPersonAmount)}
                  </p>
                  <p className="text-[11px] text-[#5c4b43]">
                    Total {formatINR(splitResultPopup.totalAmount)} ÷ {splitResultPopup.peopleCount} people
                    (Sub {formatINR(splitResultPopup.subtotalPerPerson)} + Tax/Svc{' '}
                    {formatINR(splitResultPopup.taxesPerPerson)})
                  </p>
                </div>

                {/* Per-Person Exact Share List */}
                <div className="max-h-48 overflow-y-auto rounded-2xl border border-[#b7a89a]/40 bg-white divide-y divide-[#b7a89a]/25">
                  {splitResultPopup.breakdown.map((row) => (
                    <div
                      key={row.person}
                      className="px-3.5 py-2.5 flex items-center justify-between text-xs"
                    >
                      <span className="font-semibold text-[#35251E] inline-flex items-center gap-2">
                        <span className="w-6 h-6 rounded-full bg-[#e8dcc6] text-[#722f37] font-bold text-[11px] flex items-center justify-center">
                          {row.person}
                        </span>
                        Person {row.person}
                      </span>
                      <span className="font-bold text-[#722f37] text-sm">
                        {formatINR(row.amount)}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setSplitResultPopup(null);
                      startOverallRazorpayPayment();
                    }}
                    disabled={paymentProcessing}
                    className="w-full py-3 rounded-xl bg-[#722f37] hover:bg-[#592128] text-[#e8dcc6] font-semibold text-xs inline-flex items-center justify-center gap-1.5"
                  >
                    <FiCreditCard className="w-4 h-4" />
                    Pay Overall Bill Online
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      sendBillRequestToWaiter(selectedTablePayMethod || 'cash', splitResultPopup.peopleCount);
                    }}
                    disabled={paymentProcessing || sendingBillRequest}
                    className="w-full py-3 rounded-xl bg-[#e8dcc6] hover:bg-[#d9c7a8] text-[#35251E] font-semibold text-xs"
                  >
                    {sendingBillRequest ? 'Sending...' : 'Settle Bill with Waiter'}
                  </button>
                </div>

                <div className="flex items-center justify-between pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setSplitResultPopup(null);
                      setSplitBillModalOpen(true);
                    }}
                    className="text-xs font-semibold text-[#722f37] hover:underline"
                  >
                    ← Change Number of People
                  </button>
                  <button
                    type="button"
                    onClick={() => setSplitResultPopup(null)}
                    className="px-4 py-1.5 rounded-lg border border-[#b7a89a]/60 text-xs font-semibold text-[#5c4b43] hover:bg-[#e8dcc6]/40"
                  >
                    Close
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Request Bill: Billing Methods & Waiter Tip Modal */}
      <AnimatePresence>
        {billingOptionsOpen && unpaidSittingOrders.length > 0 && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          >
            <motion.div
              initial={{ opacity: 0, y: 40, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 32, scale: 0.96 }}
              transition={{ type: 'spring', stiffness: 330, damping: 26 }}
              className="w-full sm:max-w-lg bg-[#FFFDF8] rounded-t-3xl sm:rounded-3xl border border-[#b7a89a]/50 shadow-2xl overflow-hidden max-h-[92vh] flex flex-col"
            >
              <div className="bg-gradient-to-r from-[#722f37] to-[#592128] px-5 py-4 text-[#e8dcc6] flex items-center justify-between shrink-0">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-[#e8dcc6]/15 border border-[#e8dcc6]/30 flex items-center justify-center text-[#D5A64A]">
                    <FiFileText className="w-5 h-5" />
                  </div>
                  <div>
                    <p className="text-[10px] uppercase tracking-[0.18em] text-[#D5A64A] font-bold">
                      Table {table.tableNumber} • Settle & Pay
                    </p>
                    <h3 className="font-display text-lg font-bold text-white">
                      Choose Billing Method & Waiter Tip
                    </h3>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setBillingOptionsOpen(false)}
                  className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-[#e8dcc6]"
                  aria-label="Close billing options"
                >
                  <FiX className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 space-y-4 overflow-y-auto">
                {/* Itemized Bill Preview */}
                <div className="rounded-2xl bg-white border border-[#b7a89a]/60 p-4 space-y-3 shadow-xs">
                  <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-dashed border-[#b7a89a]">
                    <div className="min-w-0">
                      <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#8a6116]">
                        Bill Preview
                      </p>
                      <p className="font-serif font-bold text-base text-[#722f37] truncate">
                        {restaurant.name}
                      </p>
                      {restaurant.gstNumber && (
                        <p className="text-[10px] text-[#8d7d6f]">GSTIN: {restaurant.gstNumber}</p>
                      )}
                    </div>
                    <div className="text-right shrink-0">
                      <span className="inline-block px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[10px] font-bold uppercase">
                        Table {table.tableNumber}
                      </span>
                      {overallBillSummary.orderNumbers.length > 0 && (
                        <p className="text-[10px] font-mono text-[#5c4b43] mt-1">
                          {overallBillSummary.orderNumbers.join(', ')}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Line Items */}
                  <div className="max-h-40 overflow-y-auto space-y-1.5 pr-1 text-xs">
                    {overallBillSummary.items.map((item) => (
                      <div key={item.key} className="flex items-start justify-between gap-2">
                        <span className="text-[#35251E]">
                          {item.quantity} × {item.name}
                          {item.variantName ? ` (${item.variantName})` : ''}
                        </span>
                        <span className="font-semibold text-[#35251E] shrink-0">
                          {formatINR(item.lineTotalINR)}
                        </span>
                      </div>
                    ))}
                  </div>

                  {/* Charges & Live Tip Breakdown */}
                  <div className="pt-2.5 border-t border-dashed border-[#b7a89a] space-y-1 text-xs">
                    <div className="flex justify-between text-[#5c4b43]">
                      <span>
                        Subtotal ({overallBillSummary.count} Order
                        {overallBillSummary.count > 1 ? 's' : ''})
                      </span>
                      <span>{formatINR(overallBillSummary.subtotal)}</span>
                    </div>
                    <div className="flex justify-between text-[#5c4b43]">
                      <span>CGST</span>
                      <span>{formatINR(overallBillSummary.cgst)}</span>
                    </div>
                    <div className="flex justify-between text-[#5c4b43]">
                      <span>SGST</span>
                      <span>{formatINR(overallBillSummary.sgst)}</span>
                    </div>
                    <div className="flex justify-between text-[#5c4b43]">
                      <span>Service Charge</span>
                      <span>{formatINR(overallBillSummary.serviceCharge)}</span>
                    </div>
                    {parsedTipAmount > 0 && (
                      <div className="flex justify-between font-semibold text-[#722f37]">
                        <span>Tip for Waiter</span>
                        <span>+ {formatINR(parsedTipAmount)}</span>
                      </div>
                    )}
                    <div className="flex justify-between items-center pt-2 border-t border-[#b7a89a]/40 font-serif font-bold text-base text-[#722f37]">
                      <span>Total Payable</span>
                      <span className="text-lg">
                        {formatINR(overallBillSummary.total + parsedTipAmount)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Add Tip for Waiter */}
                <div className="rounded-2xl bg-[#FFF4DF]/55 border border-[#D5A64A]/60 p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#722f37] inline-flex items-center gap-1.5">
                      <FiHeart className="w-3.5 h-3.5 text-[#722f37]" />
                      Add Tip for Waiter
                    </span>
                    <span className="text-[11px] font-semibold text-[#8a6116]">
                      100% goes to your waiter
                    </span>
                  </div>
                  <div className="grid grid-cols-5 gap-1.5">
                    {[
                      { label: 'No Tip', val: 0 },
                      { label: '₹20', val: 20 },
                      { label: '₹50', val: 50 },
                      { label: '₹100', val: 100 },
                      {
                        label: '10%',
                        val: Math.max(10, Math.round(overallBillSummary.total * 0.1)),
                      },
                    ].map((preset) => {
                      const active = Number(tipAmount) === Number(preset.val) && customTipInput === '';
                      return (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => {
                            setTipAmount(preset.val);
                            setCustomTipInput('');
                          }}
                          className={`py-2 px-1 rounded-xl text-[11px] font-bold border transition ${
                            active
                              ? 'bg-[#722f37] text-[#e8dcc6] border-[#722f37]'
                              : 'bg-white text-[#35251E] border-[#b7a89a]/60 hover:border-[#722f37]'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-[#5c4b43]">Custom Tip (₹):</span>
                    <input
                      type="number"
                      min="0"
                      max="100000"
                      value={customTipInput}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setCustomTipInput(raw);
                        setTipAmount(raw === '' ? 0 : Math.max(0, Number(raw) || 0));
                      }}
                      placeholder="Enter custom ₹"
                      className="flex-1 px-3 py-2 rounded-xl bg-white border border-[#b7a89a]/60 focus:border-[#722f37] text-xs font-semibold focus:outline-none"
                    />
                  </div>
                </div>

                {/* Method 1: Settle Bill with Waiter */}
                <div className="rounded-2xl border-2 border-[#722f37]/30 bg-white p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-bold text-[#722f37]">Settle Bill with Waiter</p>
                      <p className="text-[11px] text-[#5c4b43]">
                        Sends bill request to waiter who collects payment & confirms settlement.
                      </p>
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { id: 'cash', label: 'Cash' },
                      { id: 'card', label: 'Card POS' },
                      { id: 'upi', label: 'UPI at Table' },
                    ].map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setSelectedTablePayMethod(m.id)}
                        className={`py-2 px-2 rounded-xl text-xs font-semibold border transition ${
                          selectedTablePayMethod === m.id
                            ? 'bg-[#e8dcc6] text-[#722f37] border-[#722f37] font-bold'
                            : 'bg-[#fbf8f2] text-[#5c4b43] border-[#b7a89a]/50'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    disabled={sendingBillRequest || paymentProcessing}
                    onClick={() => sendBillRequestToWaiter(selectedTablePayMethod, 1)}
                    className="w-full py-3 rounded-xl bg-[#722f37] hover:bg-[#592128] text-[#e8dcc6] text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 shadow-wine disabled:opacity-60"
                  >
                    <FiSend className="w-4 h-4" />
                    {sendingBillRequest
                      ? 'Sending Bill Request...'
                      : `Settle Bill (${selectedTablePayMethod.toUpperCase()}) • ${formatINR(
                          overallBillSummary.total + parsedTipAmount
                        )}`}
                  </button>
                </div>

                {/* Method 2 & 3: Pay Online or Split Bill */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    disabled={paymentProcessing || sendingBillRequest}
                    onClick={startOverallRazorpayPayment}
                    className="w-full py-3 px-4 rounded-xl bg-[#D5A64A] hover:bg-[#c5963a] text-[#35251E] font-bold text-xs inline-flex items-center justify-center gap-2 transition disabled:opacity-60"
                  >
                    <FiCreditCard className="w-4 h-4 shrink-0" />
                    <span>Pay Online • {formatINR(overallBillSummary.total + parsedTipAmount)}</span>
                  </button>
                  <button
                    type="button"
                    disabled={paymentProcessing || sendingBillRequest}
                    onClick={() => {
                      setBillingOptionsOpen(false);
                      handleOpenSplitBill();
                    }}
                    className="w-full py-3 px-4 rounded-xl bg-[#e8dcc6] hover:bg-[#d9c7a8] text-[#35251E] font-bold text-xs inline-flex items-center justify-center gap-2 transition disabled:opacity-60"
                  >
                    <FiUsers className="w-4 h-4 shrink-0 text-[#722f37]" />
                    <span>Split Bill</span>
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Animated Thank You Popup After Waiter Collects / Settles Bill */}
      <AnimatePresence>
        {thankYouPopup && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[75] bg-black/65 backdrop-blur-sm flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.84, y: 24 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 16 }}
              transition={{ type: 'spring', stiffness: 360, damping: 24 }}
              className="w-full max-w-md bg-[#FFFDF8] rounded-3xl border-2 border-[#D5A64A] shadow-2xl overflow-hidden"
            >
              <div className="bg-gradient-to-br from-[#722f37] to-[#592128] px-6 py-6 text-center text-[#e8dcc6]">
                <motion.div
                  initial={{ scale: 0.5, rotate: -15 }}
                  animate={{ scale: [0.8, 1.12, 1], rotate: 0 }}
                  transition={{ duration: 0.55 }}
                  className="w-16 h-16 mx-auto rounded-2xl bg-[#D5A64A] text-[#35251E] flex items-center justify-center shadow-lg"
                >
                  <FiCheckCircle className="w-9 h-9" />
                </motion.div>
                <p className="text-[11px] uppercase tracking-[0.22em] text-[#D5A64A] font-bold mt-3">
                  Bill Collected & Settled
                </p>
                <h3 className="font-display text-2xl font-bold text-white mt-1">
                  Thank You for Dining With Us!
                </h3>
                <p className="text-xs text-[#e8dcc6]/85 mt-1">
                  {restaurant?.name} • Table {thankYouPopup.tableNumber || table?.tableNumber}
                </p>
              </div>

              <div className="p-5 space-y-4">
                <div className="rounded-2xl bg-[#fbf8f2] border border-[#b7a89a]/50 p-4 space-y-1.5 text-xs">
                  <div className="flex justify-between text-[#5c4b43]">
                    <span>Bill No</span>
                    <span className="font-mono font-bold text-[#35251E]">{thankYouPopup.invoiceNumber}</span>
                  </div>
                  {thankYouPopup.collectedByName && (
                    <div className="flex justify-between text-[#5c4b43]">
                      <span>Collected By</span>
                      <span className="font-semibold text-[#35251E]">{thankYouPopup.collectedByName}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-[#5c4b43]">
                    <span>Payment Method</span>
                    <span className="font-semibold uppercase text-[#35251E]">
                      {thankYouPopup.paymentMethod || 'cash'}
                    </span>
                  </div>
                  <div className="flex justify-between text-[#5c4b43]">
                    <span>Food Subtotal</span>
                    <span>{formatINR(thankYouPopup.subtotalINR)}</span>
                  </div>
                  <div className="flex justify-between text-[#5c4b43]">
                    <span>GST & Service Charge</span>
                    <span>
                      {formatINR(
                        Number(thankYouPopup.cgstINR || 0) +
                          Number(thankYouPopup.sgstINR || 0) +
                          Number(thankYouPopup.serviceChargeINR || 0)
                      )}
                    </span>
                  </div>
                  {Number(thankYouPopup.tipINR || 0) > 0 && (
                    <div className="flex justify-between font-semibold text-[#722f37]">
                      <span>Waiter Tip</span>
                      <span>{formatINR(thankYouPopup.tipINR)}</span>
                    </div>
                  )}
                  <div className="flex justify-between font-serif font-bold text-base text-[#722f37] pt-2 border-t border-[#b7a89a]/40">
                    <span>Total Paid</span>
                    <span>{formatINR(thankYouPopup.grandTotalINR)}</span>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() =>
                      downloadBillReceipt({
                        order: { orderNumber: (thankYouPopup.orderNumbers || []).join(', ') },
                        invoice: thankYouPopup,
                      })
                    }
                    className="w-full py-3 px-4 rounded-xl bg-[#722f37] hover:bg-[#592128] text-[#e8dcc6] text-xs font-bold inline-flex items-center justify-center gap-2 shadow-wine"
                  >
                    <FiDownload className="w-4 h-4" />
                    Download Bill
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const billCopy = thankYouPopup;
                      setThankYouPopup(null);
                      setViewingBill({
                        order: { orderNumber: (billCopy.orderNumbers || []).join(', ') },
                        invoice: billCopy,
                      });
                    }}
                    className="w-full py-3 px-4 rounded-xl bg-[#e8dcc6] hover:bg-[#d9c7a8] text-[#35251E] text-xs font-bold inline-flex items-center justify-center gap-2"
                  >
                    <FiFileText className="w-4 h-4 text-[#722f37]" />
                    View Full Bill
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setThankYouPopup(null);
                    setActiveTab('menu');
                  }}
                  className="w-full py-2.5 rounded-xl border border-[#b7a89a]/60 text-xs font-semibold text-[#5c4b43] hover:bg-[#e8dcc6]/35"
                >
                  Done • Visit Again Soon!
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
