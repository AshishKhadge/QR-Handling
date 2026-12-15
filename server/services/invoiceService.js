import Invoice from '../models/Invoice.js';

export const createInvoiceForOrder = async ({ order, payment = null }) => {
  const existing = await Invoice.findOne({ orderId: order._id });
  if (existing) {
    if (payment && !existing.paymentId) {
      existing.paymentId = payment._id;
      existing.status = 'paid';
      existing.paymentMethod = payment.method;
      await existing.save();
    }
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
    grandTotalINR: order.totalAmountINR,
    paymentMethod: payment?.method || order.paymentMethod || 'cash',
    status: order.paymentStatus === 'paid' ? 'paid' : 'issued',
  });
};
