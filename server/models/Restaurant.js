import mongoose from 'mongoose';

const restaurantSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Restaurant name is required'],
      trim: true,
      maxlength: 140,
    },
    slug: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    tagline: {
      type: String,
      default: 'Fine Dining & Authentic Hospitality',
    },
    description: {
      type: String,
      default: '',
    },
    cuisine: {
      type: [String],
      default: ['Indian', 'Mughlai', 'Tandoor'],
    },
    logo: {
      type: String,
      default: '',
    },
    coverImage: {
      type: String,
      default: '',
    },
    phone: {
      type: String,
      default: '',
    },
    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
    },
    address: {
      street: { type: String, default: '' },
      city: { type: String, default: '' },
      state: { type: String, default: '' },
      pincode: { type: String, default: '' },
      country: { type: String, default: 'India' },
    },
    gstNumber: {
      type: String,
      default: '',
    },
    fssaiLicense: {
      type: String,
      default: '',
    },
    currency: {
      type: String,
      default: 'INR',
    },
    taxRatePercent: {
      type: Number,
      default: 5,
      min: 0,
      max: 28,
    },
    serviceChargePercent: {
      type: Number,
      default: 5,
      min: 0,
      max: 20,
    },
    ownerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    subscriptionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Subscription',
      default: null,
    },
    status: {
      type: String,
      enum: ['active', 'trial', 'suspended'],
      default: 'trial',
      index: true,
    },
    themeColor: {
      type: String,
      default: '#722f37',
    },
    settings: {
      autoAcceptOrders: { type: Boolean, default: false },
      escalationSeconds: { type: Number, default: 60 },
      enableSoundAlerts: { type: Boolean, default: true },
      acceptCashPayment: { type: Boolean, default: true },
      acceptOnlinePayment: { type: Boolean, default: true },
    },
  },
  { timestamps: true }
);

restaurantSchema.index({ ownerId: 1 });

export default mongoose.model('Restaurant', restaurantSchema);
