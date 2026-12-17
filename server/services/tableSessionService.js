import Table from '../models/Table.js';
import Order from '../models/Order.js';
import ServiceRequest from '../models/ServiceRequest.js';
import { emitToRoom } from '../sockets/index.js';

/**
 * Build a sitting-scoped query condition for Orders / ServiceRequests on a table
 * so any records created prior to the last bill settlement reset are excluded from
 * the table's active sitting view while remaining intact for Owner/Admin analytics.
 */
export const getTableSittingOrderFilter = (restaurantId, table) => {
  const filter = {
    restaurantId,
    tableId: table._id,
    status: { $ne: 'cancelled' },
  };
  if (table?.sessionResetAt) {
    filter.createdAt = { $gt: table.sessionResetAt };
  }
  return filter;
};

/**
 * Checks whether all non-cancelled orders in the table's current sitting have been paid.
 * Once zero unpaid orders remain, marks the table empty (available), resets its TPIN,
 * completes open table service requests, records sessionResetAt, and broadcasts updates.
 */
export const resetTableAfterOverallPayment = async ({
  restaurantId,
  tableId,
  settledSessionId = '',
  settledBill = null,
  forceReset = false,
}) => {
  const table = await Table.findOne({ _id: tableId, restaurantId });
  if (!table) {
    return { table: null, tableReset: false, remainingUnpaid: 0 };
  }

  const sittingFilter = getTableSittingOrderFilter(restaurantId, table);
  const [remainingUnpaid, paidInSitting] = await Promise.all([
    Order.countDocuments({
      ...sittingFilter,
      paymentStatus: { $ne: 'paid' },
    }),
    Order.countDocuments({
      ...sittingFilter,
      paymentStatus: 'paid',
    }),
  ]);

  if (!forceReset && (remainingUnpaid > 0 || paidInSitting === 0)) {
    return { table, tableReset: false, remainingUnpaid };
  }

  const now = new Date();

  // Complete all active sitting orders and open service requests for this table sitting
  await Promise.all([
    Order.updateMany(
      {
        ...sittingFilter,
        status: { $in: ['new', 'accepted', 'preparing', 'ready', 'served'] },
      },
      {
        $set: { status: 'completed', completedAt: now },
      }
    ),
    ServiceRequest.updateMany(
      {
        restaurantId,
        tableId: table._id,
        status: { $in: ['pending', 'escalated', 'accepted', 'in_progress'] },
      },
      {
        $set: { status: 'completed', completedAt: now },
      }
    ),
  ]);

  table.status = 'available';
  table.activeOrderId = null;
  table.currentSessionId = '';
  table.sessionResetAt = now;
  table.tpinCode = '';
  table.tpinStatus = 'none';
  table.tpinRequestedAt = null;
  table.tpinSentAt = null;
  table.tpinExpiresAt = null;
  if (settledBill) {
    table.lastSettledSessionId = settledSessionId || table.lastSettledSessionId || '';
    table.lastSettledBill = settledBill;
  }
  await table.save();

  const populatedTable = await Table.findById(table._id)
    .populate('assignedWaiterId', 'name email isAvailable')
    .populate('activeOrderId', 'orderNumber status totalAmountINR paymentStatus paymentMethod');

  const resetPayload = {
    table: populatedTable,
    tableId: table._id,
    tableNumber: table.tableNumber,
    tableReset: true,
    sessionResetAt: now,
    settledBillSummary: settledBill || null,
  };

  emitToRoom(`restaurant:${restaurantId}:receptionist`, 'table:updated', resetPayload);
  emitToRoom(`restaurant:${restaurantId}:receptionist`, 'table:reset', resetPayload);
  emitToRoom(`restaurant:${restaurantId}:owner`, 'table:updated', resetPayload);
  emitToRoom(`restaurant:${restaurantId}:owner`, 'table:reset', resetPayload);
  emitToRoom(`restaurant:${restaurantId}:waiter`, 'table:updated', resetPayload);
  emitToRoom(`restaurant:${restaurantId}:waiter`, 'table:reset', resetPayload);
  emitToRoom(`restaurant:${restaurantId}:kitchen`, 'table:reset', resetPayload);
  emitToRoom(`table:${restaurantId}:${table._id}`, 'table:reset', resetPayload);
  emitToRoom(`table:${restaurantId}:${table._id}`, 'table:updated', resetPayload);

  return { table: populatedTable, tableReset: true, remainingUnpaid: 0 };
};
