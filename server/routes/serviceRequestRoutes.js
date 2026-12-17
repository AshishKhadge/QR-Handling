import express from 'express';
import {
  acceptServiceRequest,
  assignWaiterToRequest,
  generateOrSendTableTpin,
  getReceptionistDashboardData,
  getWaiterDashboardData,
  toggleWaiterAvailability,
  updateServiceRequestStatus,
} from '../controllers/serviceRequestController.js';
import {
  authorize,
  protect,
  requireActiveSubscription,
  requirePlanFeature,
  requireTenantScope,
} from '../middleware/auth.js';
import { requireFields } from '../middleware/validate.js';

const router = express.Router();

router.use(protect, requireTenantScope, requireActiveSubscription);

router.get(
  '/waiter',
  authorize('waiter', 'restaurant_owner', 'manager'),
  getWaiterDashboardData
);
router.get(
  '/receptionist',
  authorize('receptionist', 'restaurant_owner', 'manager'),
  requirePlanFeature('receptionistDesk', 'Receptionist Desk & Escalation'),
  getReceptionistDashboardData
);

router.post(
  '/:requestId/accept',
  authorize('waiter', 'receptionist', 'restaurant_owner', 'manager'),
  acceptServiceRequest
);
router.patch(
  '/:requestId/status',
  authorize('waiter', 'receptionist', 'restaurant_owner', 'manager'),
  requireFields(['status']),
  updateServiceRequestStatus
);
router.post(
  '/:requestId/assign',
  authorize('receptionist', 'restaurant_owner', 'manager'),
  requirePlanFeature('receptionistDesk', 'Receptionist Waiter Assignment'),
  requireFields(['waiterId']),
  assignWaiterToRequest
);
router.patch(
  '/waiter/availability',
  authorize('waiter', 'receptionist', 'restaurant_owner', 'manager'),
  toggleWaiterAvailability
);
router.post(
  '/tables/:tableId/tpin/send',
  authorize('receptionist', 'restaurant_owner', 'manager'),
  generateOrSendTableTpin
);

export default router;
