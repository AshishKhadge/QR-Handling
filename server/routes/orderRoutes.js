import express from 'express';
import {
  acceptOrderForDelivery,
  clearCompletedKdsOrders,
  deleteCompletedKdsOrder,
  getKitchenOrders,
  updateOrderStatus,
} from '../controllers/orderController.js';
import { authorize, protect, requireActiveSubscription, requireTenantScope } from '../middleware/auth.js';
import { requireFields } from '../middleware/validate.js';

const router = express.Router();

router.use(protect, requireTenantScope, requireActiveSubscription);

router.get(
  '/',
  authorize('kitchen_staff', 'waiter', 'receptionist', 'restaurant_owner', 'manager', 'super_admin'),
  getKitchenOrders
);

router.post(
  '/:orderId/accept-delivery',
  authorize('waiter', 'receptionist', 'restaurant_owner', 'manager'),
  acceptOrderForDelivery
);

router.patch(
  '/:orderId/status',
  authorize('kitchen_staff', 'waiter', 'receptionist', 'restaurant_owner', 'manager'),
  requireFields(['status']),
  updateOrderStatus
);

router.delete(
  '/completed/clear',
  authorize('kitchen_staff', 'waiter', 'receptionist', 'restaurant_owner', 'manager'),
  clearCompletedKdsOrders
);

router.delete(
  '/:orderId',
  authorize('kitchen_staff', 'waiter', 'receptionist', 'restaurant_owner', 'manager'),
  deleteCompletedKdsOrder
);

export default router;
