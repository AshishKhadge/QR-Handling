import Notification from '../models/Notification.js';
import { asyncHandler } from '../middleware/errorHandler.js';

export const getNotifications = asyncHandler(async (req, res) => {
  const filter = { restaurantId: req.tenantId };

  // Role-targeted notifications
  if (req.user.role === 'kitchen_staff') {
    filter.recipientRole = 'kitchen_staff';
  } else if (req.user.role === 'waiter') {
    filter.recipientRole = 'waiter';
  } else if (req.user.role === 'receptionist') {
    filter.recipientRole = 'receptionist';
  }

  const notifications = await Notification.find(filter)
    .sort({ createdAt: -1 })
    .limit(40);

  const unreadCount = await Notification.countDocuments({
    ...filter,
    isRead: false,
  });

  res.json({ success: true, notifications, unreadCount });
});

export const markNotificationRead = asyncHandler(async (req, res) => {
  const notification = await Notification.findOneAndUpdate(
    { _id: req.params.notificationId, restaurantId: req.tenantId },
    { $set: { isRead: true, readAt: new Date() } },
    { new: true }
  );
  res.json({ success: true, notification });
});

export const markAllNotificationsRead = asyncHandler(async (req, res) => {
  const filter = { restaurantId: req.tenantId, isRead: false };
  if (['kitchen_staff', 'waiter', 'receptionist'].includes(req.user.role)) {
    filter.recipientRole = req.user.role;
  }
  await Notification.updateMany(filter, { $set: { isRead: true, readAt: new Date() } });
  res.json({ success: true, message: 'All notifications marked as read' });
});
