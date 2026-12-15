import mongoose from 'mongoose';

const selectedAddOnSchema = new mongoose.Schema(
  {
    addOnId: { type: mongoose.Schema.Types.ObjectId, ref: 'AddOn' },
    name: { type: String, required: true },
    priceINR: { type: Number, required: true, min: 0 },
  },
  { _id: false }
);

export const orderItemSchema = new mongoose.Schema(
  {
    restaurantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Restaurant',
      required: true,
      index: true,
    },
    orderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Order',
      default: null,
      index: true,
    },
    menuItemId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'MenuItem',
      required: true,
    },
    name: {
      type: String,
      required: true,
    },
    image: {
      type: String,
      default: '',
    },
    isVeg: {
      type: Boolean,
      default: true,
    },
    unitPriceINR: {
      type: Number,
      required: true,
      min: 0,
    },
    quantity: {
      type: Number,
      required: true,
      min: 1,
      max: 99,
    },
    selectedVariant: {
      name: { type: String, default: '' },
      priceINR: { type: Number, default: 0 },
    },
    selectedAddOns: {
      type: [selectedAddOnSchema],
      default: [],
    },
    specialInstructions: {
      type: String,
      default: '',
      maxlength: 300,
    },
    lineTotalINR: {
      type: Number,
      required: true,
      min: 0,
    },
  },
  { timestamps: true }
);

export default mongoose.model('OrderItem', orderItemSchema);
