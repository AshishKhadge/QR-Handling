import mongoose from 'mongoose';

const addOnSchema = new mongoose.Schema(
  {
    restaurantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Restaurant',
      required: true,
      index: true,
    },
    name: {
      type: String,
      required: [true, 'Add-on name is required'],
      trim: true,
    },
    priceINR: {
      type: Number,
      required: true,
      min: 0,
    },
    isVeg: {
      type: Boolean,
      default: true,
    },
    category: {
      type: String,
      default: 'Extra',
    },
    isAvailable: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true }
);

addOnSchema.index({ restaurantId: 1, isAvailable: 1 });

export default mongoose.model('AddOn', addOnSchema);
