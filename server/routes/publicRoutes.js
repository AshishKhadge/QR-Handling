import express from 'express';
import {
  getDemoShowcase,
  getPublicPlans,
  getTableOrderingContext,
  getTableSessionOrdersAndRequests,
  initiateOrderPayment,
  initiateTableOverallPayment,
  requestTableTpin,
  resolveQrToken,
  submitBillSettlementRequest,
  submitCustomerOrder,
  submitCustomerReview,
  submitServiceRequest,
  verifyOrderPayment,
  verifyTableOverallPayment,
} from '../controllers/publicController.js';
import { requireFields } from '../middleware/validate.js';

const router = express.Router();

router.get('/plans', getPublicPlans);
router.get('/demo-showcase', getDemoShowcase);
router.get('/qr/:token', resolveQrToken);

router.get('/restaurant/:restaurantSlug/table/:tableId', getTableOrderingContext);
router.get('/restaurant/:restaurantSlug/table/:tableId/session', getTableSessionOrdersAndRequests);
router.post('/restaurant/:restaurantSlug/table/:tableId/tpin/request', requestTableTpin);
router.post('/restaurant/:restaurantSlug/table/:tableId/orders', submitCustomerOrder);
router.post('/restaurant/:restaurantSlug/table/:tableId/pay/initiate', initiateTableOverallPayment);
router.post('/restaurant/:restaurantSlug/table/:tableId/bill-request', submitBillSettlementRequest);
router.post(
  '/restaurant/:restaurantSlug/table/:tableId/pay/verify',
  requireFields(['razorpayOrderId', 'razorpayPaymentId', 'razorpaySignature']),
  verifyTableOverallPayment
);
router.post(
  '/restaurant/:restaurantSlug/table/:tableId/service-requests',
  requireFields(['type']),
  submitServiceRequest
);
router.post('/restaurant/:restaurantSlug/table/:tableId/reviews', submitCustomerReview);

router.post('/orders/:orderId/pay/initiate', initiateOrderPayment);
router.post(
  '/orders/:orderId/pay/verify',
  requireFields(['razorpayOrderId', 'razorpayPaymentId', 'razorpaySignature']),
  verifyOrderPayment
);

export default router;
