import mongoose from 'mongoose';

const tableSchema = new mongoose.Schema(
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
    tableNumber: {
      type: Number,
      required: true,
      min: 1,
    },
    label: {
      type: String,
      trim: true,
      default: '',
    },
    capacity: {
      type: Number,
      default: 4,
      min: 1,
      max: 30,
    },
    floorZone: {
      type: String,
      default: 'Main Dining',
    },
    position: {
      x: { type: Number, default: 0 },
      y: { type: Number, default: 0 },
    },
    status: {
      type: String,
      enum: ['available', 'occupied', 'reserved', 'cleaning'],
      default: 'available',
      index: true,
    },
    assignedWaiterId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    activeOrderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Order',
      default: null,
    },
    qrCodeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'QRCode',
      default: null,
    },
    currentSessionId: {
      type: String,
      default: '',
    },
    tpinCode: {
      type: String,
      default: '',
    },
    tpinStatus: {
      type: String,
      enum: ['none', 'requested', 'sent', 'verified'],
      default: 'none',
    },
    tpinRequestedAt: {
      type: Date,
      default: null,
    },
    tpinSentAt: {
      type: Date,
      default: null,
    },
    tpinExpiresAt: {
      type: Date,
      default: null,
    },
    sessionResetAt: {
      type: Date,
      default: null,
    },
    lastSettledSessionId: {
      type: String,
      default: '',
    },
    lastSettledBill: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true }
);

tableSchema.index({ restaurantId: 1, branchId: 1, tableNumber: 1 }, { unique: true });

export default mongoose.model('Table', tableSchema);
