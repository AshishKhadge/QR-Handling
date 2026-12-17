import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';

export const USER_ROLES = [
  'super_admin',
  'restaurant_owner',
  'manager',
  'receptionist',
  'waiter',
  'kitchen_staff',
];

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Name is required'],
      trim: true,
      maxlength: 100,
    },
    email: {
      type: String,
      required: [true, 'Email is required'],
      unique: true,
      lowercase: true,
      trim: true,
    },
    password: {
      type: String,
      required: [true, 'Password is required'],
      minlength: 6,
      select: false,
    },
    phone: {
      type: String,
      trim: true,
      default: '',
    },
    role: {
      type: String,
      enum: USER_ROLES,
      required: true,
      default: 'restaurant_owner',
    },
    restaurantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Restaurant',
      default: null,
      index: true,
    },
    branchId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Branch',
      default: null,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    isAvailable: {
      type: Boolean,
      default: true,
    },
    avatar: {
      type: String,
      default: '',
    },
    permissions: {
      type: [String],
      default: [],
    },
    shift: {
      type: String,
      default: 'Full Day',
    },
    lastActiveAt: {
      type: Date,
      default: Date.now,
    },
    attendanceOtpCode: {
      type: String,
      default: '',
    },
    attendanceOtpStatus: {
      type: String,
      enum: ['none', 'generated', 'sent', 'verified'],
      default: 'none',
    },
    attendanceOtpGeneratedAt: {
      type: Date,
      default: null,
    },
    attendanceOtpSentAt: {
      type: Date,
      default: null,
    },
    attendanceVerifiedAt: {
      type: Date,
      default: null,
    },
    attendanceExpiresAt: {
      type: Date,
      default: null,
    },
    resetPasswordToken: String,
    resetPasswordExpires: Date,
  },
  { timestamps: true }
);

userSchema.index({ restaurantId: 1, role: 1, isActive: 1 });

userSchema.pre('save', async function (next) {
  if (!this.isModified('password')) return next();
  const salt = await bcrypt.genSalt(10);
  this.password = await bcrypt.hash(this.password, salt);
  next();
});

userSchema.methods.comparePassword = async function (candidatePassword) {
  return bcrypt.compare(candidatePassword, this.password);
};

userSchema.methods.createPasswordResetToken = function () {
  const rawToken = crypto.randomBytes(24).toString('hex');
  this.resetPasswordToken = crypto.createHash('sha256').update(rawToken).digest('hex');
  this.resetPasswordExpires = new Date(Date.now() + 30 * 60 * 1000);
  return rawToken;
};

export default mongoose.model('User', userSchema);
