import Razorpay from 'razorpay';
import crypto from 'crypto';

export const isRazorpayLiveConfigured = () =>
  Boolean(
    process.env.RAZORPAY_KEY_ID &&
      process.env.RAZORPAY_KEY_SECRET &&
      !process.env.RAZORPAY_KEY_ID.includes('tableflow_demo') &&
      process.env.RAZORPAY_SIMULATION_MODE !== 'true'
  );

let razorpayClient = null;
if (isRazorpayLiveConfigured()) {
  razorpayClient = new Razorpay({
    key_id: process.env.RAZORPAY_KEY_ID,
    key_secret: process.env.RAZORPAY_KEY_SECRET,
  });
}

export const createRazorpayOrder = async ({ amountINR, receipt, notes = {} }) => {
  const amountPaise = Math.round(Number(amountINR) * 100);
  if (isRazorpayLiveConfigured() && razorpayClient) {
    const order = await razorpayClient.orders.create({
      amount: amountPaise,
      currency: 'INR',
      receipt,
      notes,
    });
    return {
      ...order,
      keyId: process.env.RAZORPAY_KEY_ID,
      simulation: false,
    };
  }

  // Working Test/Simulation Mode with valid HMAC contract
  const simOrderId = `order_sim_${crypto.randomBytes(6).toString('hex')}`;
  return {
    id: simOrderId,
    entity: 'order',
    amount: amountPaise,
    amount_paid: 0,
    amount_due: amountPaise,
    currency: 'INR',
    receipt,
    status: 'created',
    notes,
    keyId: process.env.RAZORPAY_KEY_ID || 'rzp_test_tableflow_demo',
    simulation: true,
  };
};

export const verifyRazorpaySignature = ({ razorpayOrderId, razorpayPaymentId, razorpaySignature }) => {
  const secret = process.env.RAZORPAY_KEY_SECRET || 'tableflow_razorpay_test_secret';
  const expectedSignature = crypto
    .createHmac('sha256', secret)
    .update(`${razorpayOrderId}|${razorpayPaymentId}`)
    .digest('hex');

  if (expectedSignature === razorpaySignature) return true;
  // Also allow deterministic test-mode client signature when simulation mode is enabled
  if (!isRazorpayLiveConfigured() && razorpaySignature === `sim_sig_${razorpayOrderId}_${razorpayPaymentId}`) {
    return true;
  }
  return false;
};
