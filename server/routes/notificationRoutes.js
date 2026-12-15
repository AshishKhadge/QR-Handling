import express from 'express';
import {
  getNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '../controllers/notificationController.js';
import { protect, requireActiveSubscription, requireTenantScope } from '../middleware/auth.js';

const router = express.Router();

router.use(protect, requireTenantScope, requireActiveSubscription);

router.get('/', getNotifications);
router.patch('/read-all', markAllNotificationsRead);
router.patch('/:notificationId/read', markNotificationRead);

export default router;
