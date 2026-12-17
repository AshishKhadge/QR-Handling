import mongoose from 'mongoose';

const waiterAttendanceSchema = new mongoose.Schema(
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
    waiterId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    waiterName: {
      type: String,
      required: true,
      trim: true,
    },
    waiterEmail: {
      type: String,
      default: '',
    },
    otpCode: {
      type: String,
      required: true,
    },
    markedAt: {
      type: Date,
      default: Date.now,
      index: true,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
    sentById: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  { timestamps: true }
);

waiterAttendanceSchema.index({ restaurantId: 1, markedAt: -1 });

export default mongoose.model('WaiterAttendance', waiterAttendanceSchema);
