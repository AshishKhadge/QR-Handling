import mongoose from 'mongoose';

export const SERVICE_REQUEST_TYPES = ['water', 'waiter', 'bill', 'cleaning', 'other'];
export const SERVICE_REQUEST_STATUSES = [
  'pending',
  'accepted',
  'in_progress',
  'completed',
  'escalated',
  'rejected',
];

const serviceRequestSchema = new mongoose.Schema(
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
    sessionId: {
      type: String,
      default: '',
    },
    type: {
      type: String,
      enum: SERVICE_REQUEST_TYPES,
      required: true,
    },
    details: {
      type: String,
      default: '',
      maxlength: 300,
    },
    status: {
      type: String,
      enum: SERVICE_REQUEST_STATUSES,
      default: 'pending',
      index: true,
    },
    priority: {
      type: String,
      enum: ['normal', 'high', 'urgent'],
      default: 'normal',
    },
    assignedWaiterId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    reassignedById: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    escalatedToReceptionist: {
      type: Boolean,
      default: false,
      index: true,
    },
    escalationDeadline: {
      type: Date,
      required: true,
      index: true,
    },
    escalatedAt: Date,
    acceptedAt: Date,
    inProgressAt: Date,
    completedAt: Date,
    rejectedAt: Date,
    rejectionReason: {
      type: String,
      default: '',
    },
    billDetails: {
      paymentMethod: { type: String, default: 'cash' },
      subtotalINR: { type: Number, default: 0 },
      taxesINR: { type: Number, default: 0 },
      tipINR: { type: Number, default: 0 },
      totalAmountINR: { type: Number, default: 0 },
      splitPeopleCount: { type: Number, default: 1 },
      orderIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Order' }],
      collectedByWaiterId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        default: null,
      },
      collectedByWaiterName: { type: String, default: '' },
      collectedAt: { type: Date, default: null },
    },
  },
  { timestamps: true }
);

serviceRequestSchema.index({ restaurantId: 1, status: 1, escalationDeadline: 1 });

export default mongoose.model('ServiceRequest', serviceRequestSchema);
