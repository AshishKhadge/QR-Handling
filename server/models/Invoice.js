import mongoose from 'mongoose';

const invoiceLineSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    quantity: { type: Number, required: true },
    unitPriceINR: { type: Number, required: true },
    totalINR: { type: Number, required: true },
  },
  { _id: false }
);

const invoiceSchema = new mongoose.Schema(
  {
    restaurantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Restaurant',
      required: true,
      index: true,
    },
    branchId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Branch',
      default: null,
    },
    orderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Order',
      required: true,
      index: true,
    },
    paymentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Payment',
      default: null,
    },
    invoiceNumber: {
      type: String,
      required: true,
      unique: true,
    },
    tableNumber: {
      type: Number,
      required: true,
    },
    lineItems: {
      type: [invoiceLineSchema],
      default: [],
    },
    subtotalINR: { type: Number, required: true },
    cgstINR: { type: Number, default: 0 },
    sgstINR: { type: Number, default: 0 },
    serviceChargeINR: { type: Number, default: 0 },
    discountINR: { type: Number, default: 0 },
    tipINR: { type: Number, default: 0 },
    grandTotalINR: { type: Number, required: true },
    paymentMethod: { type: String, default: 'razorpay' },
    status: {
      type: String,
      enum: ['issued', 'paid', 'void'],
      default: 'issued',
    },
    issuedAt: {
      type: Date,
      default: Date.now,
    },
  },
  { timestamps: true }
);

invoiceSchema.index({ restaurantId: 1, issuedAt: -1 });

export default mongoose.model('Invoice', invoiceSchema);
