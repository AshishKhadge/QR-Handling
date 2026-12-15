import mongoose from 'mongoose';

const qrCodeSchema = new mongoose.Schema(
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
    codeToken: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    targetPath: {
      type: String,
      required: true,
    },
    qrDataUrl: {
      type: String,
      default: '',
    },
    scanCount: {
      type: Number,
      default: 0,
    },
    lastScannedAt: {
      type: Date,
      default: null,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    version: {
      type: Number,
      default: 1,
    },
  },
  { timestamps: true }
);

qrCodeSchema.index({ restaurantId: 1, tableId: 1 });

export default mongoose.model('QRCode', qrCodeSchema);
