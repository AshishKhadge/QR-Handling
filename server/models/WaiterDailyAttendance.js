import mongoose from 'mongoose';

const waiterDailyAttendanceSchema = new mongoose.Schema(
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
    dateKey: {
      type: String, // YYYY-MM-DD (Asia/Kolkata)
      required: true,
      index: true,
    },
    year: {
      type: Number,
      required: true,
    },
    month: {
      type: Number, // 1..12
      required: true,
    },
    day: {
      type: Number, // 1..31
      required: true,
    },
    status: {
      type: String,
      enum: ['present'],
      default: 'present',
    },
    checkInCount: {
      type: Number,
      default: 1,
    },
    firstMarkedAt: {
      type: Date,
      default: Date.now,
    },
    lastMarkedAt: {
      type: Date,
      default: Date.now,
    },
    lastOtpCode: {
      type: String,
      default: '',
    },
  },
  { timestamps: true }
);

waiterDailyAttendanceSchema.index(
  { restaurantId: 1, waiterId: 1, dateKey: 1 },
  { unique: true }
);
waiterDailyAttendanceSchema.index({ restaurantId: 1, year: 1, month: 1 });

export default mongoose.model('WaiterDailyAttendance', waiterDailyAttendanceSchema);
