import React, { useEffect, useState } from 'react';
import {
  FiAlertTriangle,
  FiCheck,
  FiCheckCircle,
  FiCreditCard,
  FiLock,
  FiLogOut,
  FiRefreshCw,
  FiShield,
} from 'react-icons/fi';
import api from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import Modal from './Modal';
import { formatINR } from '../../utils/format';

export function SubscriptionRenewalCheckoutPanel({ onRenewed }) {
  const { restaurant, subscription, availablePlans, refreshSession } = useAuth();
  const { addToast } = useToast();

  const [plans, setPlans] = useState(availablePlans || []);
  const [selectedPlan, setSelectedPlan] = useState(subscription?.planName || 'Professional');
  const [billingCycle, setBillingCycle] = useState(subscription?.billingCycle || 'monthly');
  const [processing, setProcessing] = useState(false);
  const [rzpCheckout, setRzpCheckout] = useState(null);

  useEffect(() => {
    if (availablePlans?.length) {
      setPlans(availablePlans);
    } else {
      api
        .get('/public/plans')
        .then((res) => setPlans(res.data.plans || []))
        .catch(() => {});
    }
  }, [availablePlans]);

  const initiateRenewal = async () => {
    try {
      setProcessing(true);
      const { data } = await api.post('/restaurant/subscription/initiate', {
        planName: selectedPlan,
        billingCycle,
      });

      if (data.razorpayOrder?.simulation || !window.Razorpay) {
        setRzpCheckout({
          razorpayOrder: data.razorpayOrder,
          plan: data.plan,
          billingCycle: data.billingCycle,
          amountINR: data.amountINR,
        });
      } else {
        const options = {
          key: data.razorpayOrder.keyId,
          amount: data.razorpayOrder.amount,
          currency: 'INR',
          name: 'TABLEFLOW SaaS',
          description: `${selectedPlan} (${billingCycle}) Plan Renewal`,
          order_id: data.razorpayOrder.id,
          handler: async (response) => {
            await verifyRenewal({
              razorpayOrderId: response.razorpay_order_id,
              razorpayPaymentId: response.razorpay_payment_id,
              razorpaySignature: response.razorpay_signature,
              planName: selectedPlan,
              billingCycle,
            });
          },
          theme: { color: '#722f37' },
        };
        const rzp = new window.Razorpay(options);
        rzp.open();
      }
    } catch (err) {
      addToast({
        title: 'Renewal initiation failed',
        message: err.response?.data?.message || 'Unable to start Razorpay checkout.',
        type: 'error',
      });
    } finally {
      setProcessing(false);
    }
  };

  const verifyRenewal = async (payload) => {
    try {
      setProcessing(true);
      const { data } = await api.post('/restaurant/subscription/verify', payload);
      setRzpCheckout(null);
      await refreshSession();
      addToast({
        title: 'Subscription Activated!',
        message: data.message || `${payload.planName} plan is now active.`,
        type: 'success',
      });
      if (onRenewed) onRenewed(data);
    } catch (err) {
      addToast({
        title: 'Verification failed',
        message: err.response?.data?.message || 'Payment verification error.',
        type: 'error',
      });
    } finally {
      setProcessing(false);
    }
  };

  const handleSimulatedConfirm = async () => {
    if (!rzpCheckout) return;
    const rzpOrderId = rzpCheckout.razorpayOrder.id;
    const rzpPayId = `pay_sub_${Date.now().toString(36)}`;
    const rzpSig = `sim_sig_${rzpOrderId}_${rzpPayId}`;
    await verifyRenewal({
      razorpayOrderId: rzpOrderId,
      razorpayPaymentId: rzpPayId,
      razorpaySignature: rzpSig,
      planName: rzpCheckout.plan?.name || selectedPlan,
      billingCycle: rzpCheckout.billingCycle || billingCycle,
    });
  };

  if (rzpCheckout) {
    return (
      <div className="bg-white border-2 border-[#722f37]/30 rounded-2xl p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <span className="px-2.5 py-0.5 rounded-full bg-[#e8dcc6] text-[#722f37] text-[10px] font-bold uppercase">
              Razorpay Test Checkout
            </span>
            <h3 className="font-serif text-xl font-bold text-[#722f37] mt-1">
              {rzpCheckout.plan?.name} Plan ({rzpCheckout.billingCycle})
            </h3>
          </div>
          <p className="font-serif text-2xl font-bold text-[#722f37]">
            {formatINR(rzpCheckout.amountINR)}
          </p>
        </div>

        <div className="rounded-xl bg-[#fbf8f2] border border-[#b7a89a]/50 p-3.5 text-xs text-[#5c4b43] space-y-1">
          <p>
            <span className="font-semibold text-[#35251E]">Restaurant:</span>{' '}
            {restaurant?.name}
          </p>
          <p>
            <span className="font-semibold text-[#35251E]">Razorpay Order ID:</span>{' '}
            {rzpCheckout.razorpayOrder.id}
          </p>
          <p>
            <span className="font-semibold text-[#35251E]">Validity Extension:</span>{' '}
            {rzpCheckout.billingCycle === 'annual' ? '365 Days' : '30 Days'} immediate activation
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <button
            onClick={handleSimulatedConfirm}
            disabled={processing}
            className="flex-1 py-3 px-4 rounded-xl bg-[#722f37] hover:bg-[#592128] text-[#e8dcc6] text-xs font-bold inline-flex items-center justify-center gap-2 shadow-wine disabled:opacity-60"
          >
            <FiCheckCircle className="w-4 h-4" />
            {processing
              ? 'Activating Subscription...'
              : `Confirm & Pay ${formatINR(rzpCheckout.amountINR)}`}
          </button>
          <button
            onClick={() => setRzpCheckout(null)}
            disabled={processing}
            className="px-4 py-3 rounded-xl bg-[#e8dcc6] text-[#35251E] text-xs font-semibold"
          >
            Cancel
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-serif text-lg font-bold text-[#722f37]">
            Choose Plan & Billing Cycle
          </h3>
          <p className="text-xs text-[#5c4b43]">
            Your dashboard & customer QR menus unlock immediately after payment verification.
          </p>
        </div>

        <div className="inline-flex p-1 rounded-xl bg-[#e8dcc6] border border-[#b7a89a]/60 text-xs font-semibold">
          <button
            type="button"
            onClick={() => setBillingCycle('monthly')}
            className={`px-3 py-1.5 rounded-lg transition ${
              billingCycle === 'monthly' ? 'bg-[#722f37] text-[#e8dcc6]' : 'text-[#5c4b43]'
            }`}
          >
            Monthly (30d)
          </button>
          <button
            type="button"
            onClick={() => setBillingCycle('annual')}
            className={`px-3 py-1.5 rounded-lg transition ${
              billingCycle === 'annual' ? 'bg-[#722f37] text-[#e8dcc6]' : 'text-[#5c4b43]'
            }`}
          >
            Annual (365d)
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {(plans || []).map((plan) => {
          const isSelected = selectedPlan === plan.name;
          const price =
            billingCycle === 'annual'
              ? plan.annualPriceINR || plan.monthlyPriceINR * 10
              : plan.monthlyPriceINR;
          return (
            <button
              key={plan._id || plan.name}
              type="button"
              onClick={() => setSelectedPlan(plan.name)}
              className={`text-left rounded-2xl p-4 border-2 transition flex flex-col justify-between gap-3 ${
                isSelected
                  ? 'bg-[#722f37] text-[#e8dcc6] border-[#722f37] shadow-wine'
                  : 'bg-white text-[#35251E] border-[#b7a89a]/60 hover:border-[#722f37]'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-serif text-lg font-bold">{plan.name}</span>
                  {plan.isPopular && (
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        isSelected ? 'bg-[#D5A64A] text-[#35251E]' : 'bg-[#e8dcc6] text-[#722f37]'
                      }`}
                    >
                      Popular
                    </span>
                  )}
                </div>
                <p className={`font-serif text-2xl font-bold mt-2 ${isSelected ? 'text-white' : 'text-[#722f37]'}`}>
                  {formatINR(price)}
                  <span className="text-xs font-normal opacity-80">
                    /{billingCycle === 'annual' ? 'yr' : 'mo'}
                  </span>
                </p>
                <p className="text-[11px] opacity-85 mt-1">{plan.tagline}</p>

                <ul className="mt-3 space-y-1.5 text-[11px]">
                  {(plan.features || []).slice(0, 5).map((feat) => (
                    <li key={feat} className="flex items-start gap-1.5">
                      <FiCheck className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#D5A64A]" />
                      <span>{feat}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div
                className={`text-[11px] font-bold pt-2 border-t ${
                  isSelected ? 'border-white/20 text-[#D5A64A]' : 'border-[#b7a89a]/30 text-[#722f37]'
                }`}
              >
                {isSelected ? '✓ Selected Plan' : 'Click to Select'}
              </div>
            </button>
          );
        })}
      </div>

      <button
        type="button"
        onClick={initiateRenewal}
        disabled={processing}
        className="w-full py-3.5 px-5 rounded-xl bg-[#722f37] hover:bg-[#592128] text-[#e8dcc6] text-sm font-bold inline-flex items-center justify-center gap-2 shadow-wine disabled:opacity-60 transition"
      >
        <FiCreditCard className="w-4 h-4" />
        {processing
          ? 'Preparing Razorpay Checkout...'
          : `Renew & Activate ${selectedPlan} (${billingCycle})`}
      </button>
    </div>
  );
}

export function SubscriptionRenewModal({ isOpen, onClose }) {
  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Subscription Plan & Renewal"
      subtitle="Upgrade tier or extend validity via Razorpay"
      maxWidth="max-w-3xl"
    >
      <SubscriptionRenewalCheckoutPanel onRenewed={() => onClose?.()} />
    </Modal>
  );
}

export default function SubscriptionLockOverlay() {
  const { user, restaurant, subscription, subscriptionLock, logout, refreshSession } = useAuth();
  const [checking, setChecking] = useState(false);

  const isSuspended = restaurant?.status === 'suspended';
  const canRenew = user?.role === 'restaurant_owner' || user?.role === 'manager';

  const handleRecheck = async () => {
    setChecking(true);
    await refreshSession();
    setChecking(false);
  };

  return (
    <div className="min-h-screen bg-[#fbf8f2] text-[#35251E] flex items-center justify-center p-4 sm:p-8">
      <div className="w-full max-w-4xl bg-white border-2 border-[#722f37]/35 rounded-3xl shadow-xl overflow-hidden">
        {/* Wine Banner Header */}
        <div className="bg-[#722f37] text-[#e8dcc6] px-6 py-6 sm:px-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-[#D5A64A]/20 border border-[#D5A64A] flex items-center justify-center shrink-0">
              {isSuspended ? (
                <FiShield className="w-6 h-6 text-[#D5A64A]" />
              ) : (
                <FiLock className="w-6 h-6 text-[#D5A64A]" />
              )}
            </div>
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#D5A64A]">
                TABLEFLOW Subscription Gate
              </span>
              <h1 className="font-serif text-2xl font-bold text-white mt-0.5">
                {isSuspended
                  ? `${restaurant?.name || 'Restaurant'} Account Suspended`
                  : `${restaurant?.name || 'Restaurant'} Subscription Ended`}
              </h1>
              <p className="text-xs text-[#e8dcc6]/90 mt-1">
                {subscriptionLock?.message ||
                  subscription?.accessReason ||
                  'Access to QR menus, Kitchen Display, Waiter Dispatch, Receptionist & Owner panels is paused until payment renewal.'}
              </p>
            </div>
          </div>

          <button
            onClick={logout}
            className="px-4 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 self-start sm:self-center"
          >
            <FiLogOut className="w-3.5 h-3.5" /> Sign Out
          </button>
        </div>

        {/* Body */}
        <div className="p-6 sm:p-8 space-y-6 bg-[#fbf8f2]/60">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="bg-white rounded-xl p-3.5 border border-[#b7a89a]/50">
              <p className="text-[#8d7d6f] font-semibold">Previous Plan</p>
              <p className="font-serif text-base font-bold text-[#722f37] mt-0.5">
                {subscription?.planName || 'Starter'} ({subscription?.billingCycle || 'monthly'})
              </p>
            </div>
            <div className="bg-white rounded-xl p-3.5 border border-[#b7a89a]/50">
              <p className="text-[#8d7d6f] font-semibold">Subscription Status</p>
              <p className="font-serif text-base font-bold text-red-700 mt-0.5 capitalize">
                {isSuspended ? 'Suspended' : subscription?.status || 'Expired'}
              </p>
            </div>
            <div className="bg-white rounded-xl p-3.5 border border-[#b7a89a]/50">
              <p className="text-[#8d7d6f] font-semibold">Expired On</p>
              <p className="font-serif text-base font-bold text-[#35251E] mt-0.5">
                {subscription?.expiresAt
                  ? new Date(subscription.expiresAt).toLocaleDateString('en-IN')
                  : 'Ended'}
              </p>
            </div>
          </div>

          {!isSuspended && canRenew ? (
            <SubscriptionRenewalCheckoutPanel />
          ) : (
            <div className="bg-white border border-amber-300 rounded-2xl p-6 text-center space-y-3">
              <FiAlertTriangle className="w-10 h-10 text-amber-600 mx-auto" />
              <h2 className="font-serif text-xl font-bold text-[#722f37]">
                {isSuspended
                  ? 'Platform Suspension Active'
                  : 'Waiting for Restaurant Owner Renewal'}
              </h2>
              <p className="text-xs text-[#5c4b43] max-w-lg mx-auto">
                {isSuspended
                  ? 'Please ask your Restaurant Owner to contact TABLEFLOW Super Admin support to reactivate this tenant.'
                  : 'Only a Restaurant Owner or Manager can complete subscription renewal. Please ask your owner to sign in and complete Razorpay payment to restore access.'}
              </p>
              <button
                onClick={handleRecheck}
                disabled={checking}
                className="px-5 py-2.5 rounded-xl bg-[#722f37] text-[#e8dcc6] text-xs font-semibold inline-flex items-center gap-2"
              >
                <FiRefreshCw className={`w-4 h-4 ${checking ? 'animate-spin' : ''}`} />
                {checking ? 'Checking Status...' : 'Recheck Subscription Status'}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
