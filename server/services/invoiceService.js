import Invoice from '../models/Invoice.js';

export const createInvoiceForOrder = async ({ order, payment = null }) => {
  const tipINR = Number(order.tipINR || payment?.tipINR || 0);
  const grandTotalINR = Number(((order.totalAmountINR || 0) + tipINR).toFixed(2));
  const existing = await Invoice.findOne({ orderId: order._id });
  if (existing) {
    let dirty = false;
    if (payment && !existing.paymentId) {
      existing.paymentId = payment._id;
      existing.status = 'paid';
      existing.paymentMethod = payment.method;
      dirty = true;
    }
    if (tipINR > 0 && Number(existing.tipINR || 0) !== tipINR) {
      existing.tipINR = tipINR;
      existing.grandTotalINR = grandTotalINR;
      dirty = true;
    }
    if (dirty) await existing.save();
    return existing;
  }

  const invoiceNumber = `INV-${order.orderNumber}`;
  const halfTax = Number(((order.taxAmountINR || 0) / 2).toFixed(2));

  return Invoice.create({
    restaurantId: order.restaurantId,
    branchId: order.branchId || null,
    orderId: order._id,
    paymentId: payment?._id || null,
    invoiceNumber,
    tableNumber: order.tableNumber,
    lineItems: order.items.map((item) => ({
      name: item.name,
      quantity: item.quantity,
      unitPriceINR: item.unitPriceINR,
      totalINR: item.lineTotalINR,
    })),
    subtotalINR: order.subtotalINR,
    cgstINR: halfTax,
    sgstINR: halfTax,
    serviceChargeINR: order.serviceChargeINR || 0,
    discountINR: order.discountINR || 0,
    tipINR,
    grandTotalINR,
    paymentMethod: payment?.method || order.paymentMethod || 'cash',
    status: order.paymentStatus === 'paid' ? 'paid' : 'issued',
  });
};

export const buildConsolidatedBillSummary = ({
  restaurant = null,
  table = null,
  settledOrders = [],
  invoices = [],
  tipINR = 0,
  paymentMethod = 'cash',
  collectedByName = '',
  settledAt = new Date(),
}) => {
  const lineItems = settledOrders.flatMap((ord) =>
    (ord.items || []).map((item) => ({
      name: item.name,
      quantity: item.quantity,
      unitPriceINR: item.unitPriceINR,
      totalINR: item.lineTotalINR,
    }))
  );
  const subtotalINR = Number(
    settledOrders.reduce((s, o) => s + Number(o.subtotalINR || 0), 0).toFixed(2)
  );
  const taxTotalINR = Number(
    settledOrders.reduce((s, o) => s + Number(o.taxAmountINR || 0), 0).toFixed(2)
  );
  const cgstINR = Number((taxTotalINR / 2).toFixed(2));
  const sgstINR = Number((taxTotalINR - cgstINR).toFixed(2));
  const serviceChargeINR = Number(
    settledOrders.reduce((s, o) => s + Number(o.serviceChargeINR || 0), 0).toFixed(2)
  );
  const discountINR = Number(
    settledOrders.reduce((s, o) => s + Number(o.discountINR || 0), 0).toFixed(2)
  );
  const foodTotalINR = Number(
    settledOrders.reduce((s, o) => s + Number(o.totalAmountINR || 0), 0).toFixed(2)
  );
  const cleanTipINR = Number(Math.max(0, Number(tipINR || 0)).toFixed(2));
  const grandTotalINR = Number((foodTotalINR + cleanTipINR).toFixed(2));
  const latestInv = invoices[invoices.length - 1] || null;

  return {
    invoiceNumber:
      latestInv?.invoiceNumber ||
      `BILL-T${table?.tableNumber || ''}-${Date.now().toString(36).toUpperCase()}`,
    tableNumber: table?.tableNumber || latestInv?.tableNumber || 0,
    restaurantName: restaurant?.name || '',
    orderNumbers: settledOrders.map((o) => o.orderNumber).filter(Boolean),
    lineItems,
    subtotalINR,
    cgstINR,
    sgstINR,
    serviceChargeINR,
    discountINR,
    tipINR: cleanTipINR,
    foodTotalINR,
    grandTotalINR,
    paymentMethod,
    collectedByName,
    status: 'paid',
    issuedAt: settledAt,
  };
};
