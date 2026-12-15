import express from 'express';
import {
  createRestaurantByAdmin,
  getSuperAdminOverview,
  recordSubscriptionPayment,
  toggleUserStatusByAdmin,
  updateRestaurantAndPartnerByAdmin,
  updateRestaurantStatus,
  updateSubscriptionPlanForRestaurant,
  upsertPricingPlan,
} from '../controllers/superAdminController.js';
import { authorize, protect } from '../middleware/auth.js';

const router = express.Router();

router.use(protect, authorize('super_admin'));

router.get('/overview', getSuperAdminOverview);
router.post('/restaurants', createRestaurantByAdmin);
router.patch('/restaurants/:restaurantId', updateRestaurantAndPartnerByAdmin);
router.patch('/restaurants/:restaurantId/status', updateRestaurantStatus);
router.patch('/subscriptions/:subscriptionId', updateSubscriptionPlanForRestaurant);
router.post('/subscriptions/:subscriptionId/record-payment', recordSubscriptionPayment);
router.patch('/plans/:planId', upsertPricingPlan);
router.patch('/users/:userId/status', toggleUserStatusByAdmin);

export default router;
