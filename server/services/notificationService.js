import { v4 as uuidv4 } from 'uuid';
import Notification from '../models/Notification.js';
import { emitToRoom } from '../sockets/index.js';

export const dispatchNotification = async ({
  restaurantId,
  branchId = null,
  recipientRole,
  recipientUserId = null,
  tableId = null,
  tableNumber = null,
  type,
  title,
  message,
  payload = {},
  eventKey = null,
  socketEvent = 'notification:new',
}) => {
  const uniqueKey = eventKey || `${type}:${restaurantId}:${uuidv4()}`;

  let doc;
  try {
    doc = await Notification.create({
      restaurantId,
      branchId,
      recipientRole,
      recipientUserId,
      tableId,
      tableNumber,
      type,
      title,
      message,
      payload,
      eventKey: uniqueKey,
    });
  } catch (err) {
    // Deduplicate if exact same eventKey already stored
    if (err.code === 11000) {
      doc = await Notification.findOne({ eventKey: uniqueKey });
    } else {
      throw err;
    }
  }

  const eventData = {
    eventId: uniqueKey,
    notification: doc,
    type,
    title,
    message,
    tableId,
    tableNumber,
    ...payload,
  };

  if (recipientRole === 'kitchen_staff') {
    emitToRoom(`restaurant:${restaurantId}:kitchen`, socketEvent, eventData);
    emitToRoom(`restaurant:${restaurantId}:owner`, socketEvent, eventData);
  } else if (recipientRole === 'waiter') {
    if (recipientUserId) {
      emitToRoom(`restaurant:${restaurantId}:waiter:${recipientUserId}`, socketEvent, eventData);
    }
    emitToRoom(`restaurant:${restaurantId}:waiter`, socketEvent, eventData);
    emitToRoom(`restaurant:${restaurantId}:owner`, socketEvent, eventData);
  } else if (recipientRole === 'receptionist') {
    emitToRoom(`restaurant:${restaurantId}:receptionist`, socketEvent, eventData);
    emitToRoom(`restaurant:${restaurantId}:owner`, socketEvent, eventData);
  } else if (recipientRole === 'restaurant_owner' || recipientRole === 'manager') {
    emitToRoom(`restaurant:${restaurantId}:owner`, socketEvent, eventData);
  } else if (recipientRole === 'customer' && tableId) {
    emitToRoom(`table:${restaurantId}:${tableId}`, socketEvent, eventData);
  } else if (recipientRole === 'super_admin') {
    emitToRoom('super_admin', socketEvent, eventData);
  }

  return doc;
};
