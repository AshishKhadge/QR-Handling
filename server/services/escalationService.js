import ServiceRequest from '../models/ServiceRequest.js';
import { dispatchNotification } from './notificationService.js';
import { emitToRoom } from '../sockets/index.js';

const activeTimers = new Map();
let sweepInterval = null;

export const escalateServiceRequest = async (requestId) => {
  const now = new Date();
  // Atomic state transition prevents race conditions if waiter accepts simultaneously
  const updated = await ServiceRequest.findOneAndUpdate(
    {
      _id: requestId,
      status: 'pending',
    },
    {
      $set: {
        status: 'escalated',
        escalatedToReceptionist: true,
        escalatedAt: now,
        priority: 'urgent',
      },
    },
    { new: true }
  );

  clearRequestEscalationTimer(requestId);

  if (!updated) return null;

  const eventPayload = {
    request: updated,
    requestId: updated._id,
    tableId: updated.tableId,
    tableNumber: updated.tableNumber,
  };

  // Notify Receptionist + Owner + Waiters + Customer table
  await dispatchNotification({
    restaurantId: updated.restaurantId,
    branchId: updated.branchId,
    recipientRole: 'receptionist',
    tableId: updated.tableId,
    tableNumber: updated.tableNumber,
    type: 'request_escalated',
    title: `Escalated: Table ${updated.tableNumber} (${updated.type.toUpperCase()})`,
    message: `Waiter did not accept within 60s. Assign another available waiter immediately.`,
    payload: eventPayload,
    eventKey: `request_escalated:${updated._id}`,
    socketEvent: 'request:escalated',
  });

  emitToRoom(`restaurant:${updated.restaurantId}:waiter`, 'request:escalated', eventPayload);
  emitToRoom(`table:${updated.restaurantId}:${updated.tableId}`, 'request:updated', eventPayload);

  return updated;
};

export const scheduleRequestEscalation = (serviceRequest) => {
  if (!serviceRequest || serviceRequest.status !== 'pending') return;
  const id = String(serviceRequest._id);
  clearRequestEscalationTimer(id);

  const msRemaining = new Date(serviceRequest.escalationDeadline).getTime() - Date.now();
  if (msRemaining <= 0) {
    escalateServiceRequest(id).catch((err) => console.error('Escalation error:', err));
    return;
  }

  const timer = setTimeout(() => {
    escalateServiceRequest(id).catch((err) => console.error('Escalation error:', err));
  }, msRemaining);

  if (timer.unref) timer.unref();
  activeTimers.set(id, timer);
};

export const clearRequestEscalationTimer = (requestId) => {
  const id = String(requestId);
  const existing = activeTimers.get(id);
  if (existing) {
    clearTimeout(existing);
    activeTimers.delete(id);
  }
};

export const sweepOverdueRequests = async (restaurantId = null) => {
  try {
    const query = {
      status: 'pending',
      escalationDeadline: { $lte: new Date() },
    };
    if (restaurantId) query.restaurantId = restaurantId;

    const overdue = await ServiceRequest.find(query).select('_id');
    for (const item of overdue) {
      await escalateServiceRequest(item._id);
    }
  } catch (err) {
    console.error('Escalation sweep error:', err.message);
  }
};

export const initEscalationEngine = async () => {
  // Recover any pending service requests from DB on server boot
  const pendingRequests = await ServiceRequest.find({ status: 'pending' });
  for (const reqDoc of pendingRequests) {
    scheduleRequestEscalation(reqDoc);
  }

  // Persistent sweep every 5 seconds to guarantee SLA enforcement across restarts/drift
  if (sweepInterval) clearInterval(sweepInterval);
  sweepInterval = setInterval(() => sweepOverdueRequests(), 5000);

  if (sweepInterval.unref) sweepInterval.unref();
};
