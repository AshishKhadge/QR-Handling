import mongoose from 'mongoose';
import { orderItemSchema } from './OrderItem.js';

export const ORDER_STATUSES = [
  'new',
  'accepted',
  'preparing',
  'ready',
  'served',
  'completed',
  'cancelled',
];

const orderSchema = new mongoose.Schema(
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
      index: true,
    },
    tableId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Table',
      required: true,
      index: true,
    },
    tableNumber: {
      type: Number,
      required: true,
    },
    orderNumber: {
      type: String,
      required: true,
      index: true,
    },
    sessionId: {
      type: String,
      required: true,
      index: true,
    },
    items: {
      type: [orderItemSchema],
      validate: [(v) => Array.isArray(v) && v.length > 0, 'Order must contain at least one item'],
    },
    subtotalINR: {
      type: Number,
      required: true,
      min: 0,
    },
    taxAmountINR: {
      type: Number,
      default: 0,
      min: 0,
    },
    serviceChargeINR: {
      type: Number,
      default: 0,
      min: 0,
    },
    discountINR: {
      type: Number,
      default: 0,
      min: 0,
    },
    tipINR: {
      type: Number,
      default: 0,
      min: 0,
    },
    totalAmountINR: {
      type: Number,
      required: true,
      min: 0,
    },
    status: {
      type: String,
      enum: ORDER_STATUSES,
      default: 'new',
      index: true,
    },
    paymentStatus: {
      type: String,
      enum: ['pending', 'paid', 'failed', 'refunded'],
      default: 'pending',
      index: true,
    },
    paymentMethod: {
      type: String,
      enum: ['razorpay', 'cash', 'upi', 'pending'],
      default: 'pending',
    },
    specialInstructions: {
      type: String,
      default: '',
      maxlength: 500,
    },
    assignedWaiterId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    deliveryAcceptedById: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    deliveryAcceptedByName: {
      type: String,
      default: '',
    },
    deliveryAcceptedAt: {
      type: Date,
      default: null,
    },
    acceptedAt: Date,
    preparingAt: Date,
    readyAt: Date,
    servedAt: Date,
    completedAt: Date,
    cancelledAt: Date,
    kdsDismissed: {
      type: Boolean,
      default: false,
      index: true,
    },
    kdsDismissedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

orderSchema.index({ restaurantId: 1, status: 1, createdAt: -1 });
orderSchema.index({ restaurantId: 1, orderNumber: 1 }, { unique: true });

export default mongoose.model('Order', orderSchema);
