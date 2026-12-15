import Subscription, { Plan } from '../models/Subscription.js';
import Restaurant from '../models/Restaurant.js';

export const PLAN_ENTITLEMENTS = {
  Starter: {
    receptionistDesk: false,
    pdfAndZipQr: false,
    advancedAnalytics: false,
    customerReviews: false,
    multiBranch: false,
    customBranding: false,
    defaultMaxTables: 15,
    defaultMaxBranches: 1,
    defaultMaxStaff: 12,
  },
  Professional: {
    receptionistDesk: true,
    pdfAndZipQr: true,
    advancedAnalytics: true,
    customerReviews: true,
    multiBranch: true,
    customBranding: false,
    defaultMaxTables: 50,
    defaultMaxBranches: 3,
    defaultMaxStaff: 45,
  },
  Enterprise: {
    receptionistDesk: true,
    pdfAndZipQr: true,
    advancedAnalytics: true,
    customerReviews: true,
    multiBranch: true,
    customBranding: true,
    defaultMaxTables: 500,
    defaultMaxBranches: 50,
    defaultMaxStaff: 500,
  },
};

export const evaluateSubscriptionAccess = async (restaurantId) => {
  if (!restaurantId) {
    return { isValid: false, reason: 'No restaurant associated', daysLeft: 0, entitlements: PLAN_ENTITLEMENTS.Starter };
  }

  const [restaurant, sub] = await Promise.all([
    Restaurant.findById(restaurantId).select('status name slug subscriptionId'),
    Subscription.findOne({ restaurantId }).sort({ createdAt: -1 }),
  ]);

  if (!restaurant) {
    return { isValid: false, reason: 'Restaurant not found', daysLeft: 0, entitlements: PLAN_ENTITLEMENTS.Starter };
  }

  if (restaurant.status === 'suspended') {
    return {
      isValid: false,
      code: 'RESTAURANT_SUSPENDED',
      reason: 'This restaurant account is currently suspended.',
      daysLeft: 0,
      subscription: sub,
      entitlements: PLAN_ENTITLEMENTS[sub?.planName || 'Starter'] || PLAN_ENTITLEMENTS.Starter,
    };
  }

  if (!sub) {
    return {
      isValid: false,
      code: 'NO_SUBSCRIPTION',
      reason: 'No active subscription found. Please subscribe to a plan.',
      daysLeft: 0,
      subscription: null,
      entitlements: PLAN_ENTITLEMENTS.Starter,
    };
  }

  const planDoc =
    (sub.planId ? await Plan.findById(sub.planId) : null) ||
    (await Plan.findOne({ name: sub.planName }));

  const baseEntitlements = PLAN_ENTITLEMENTS[sub.planName] || PLAN_ENTITLEMENTS.Starter;
  const entitlements = {
    ...baseEntitlements,
    planName: sub.planName,
    maxTables: planDoc?.maxTables ?? baseEntitlements.defaultMaxTables,
    maxBranches: planDoc?.maxBranches ?? baseEntitlements.defaultMaxBranches,
    maxStaff: planDoc?.maxStaff ?? baseEntitlements.defaultMaxStaff,
  };

  const expiresAt =
    sub.status === 'trial'
      ? sub.trialEndsAt || sub.currentPeriodEnd
      : sub.currentPeriodEnd || sub.trialEndsAt;

  const msLeft = expiresAt ? new Date(expiresAt).getTime() - Date.now() : 0;
  const daysLeft = expiresAt ? Math.ceil(msLeft / (24 * 60 * 60 * 1000)) : 0;

  if (['suspended', 'cancelled', 'past_due'].includes(sub.status) || msLeft <= 0) {
    // Persist expiry transition automatically
    if (msLeft <= 0 && ['active', 'trial'].includes(sub.status)) {
      sub.status = 'past_due';
      await sub.save();
    }
    return {
      isValid: false,
      code: 'SUBSCRIPTION_EXPIRED',
      reason: 'Your TABLEFLOW subscription has ended. Please renew your plan to continue.',
      daysLeft: Math.max(0, daysLeft),
      expiresAt,
      subscription: sub,
      plan: planDoc,
      entitlements,
    };
  }

  return {
    isValid: true,
    daysLeft,
    expiresAt,
    subscription: sub,
    plan: planDoc,
    entitlements,
  };
};
