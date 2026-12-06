const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const userSchema = new mongoose.Schema({
  phoneNumber: {
    type: String,
    required: true,
    unique: true,
    match: /^\+27[0-9]{9}$/, // SA numbers only
  },
  pin: { type: String }, // bcrypt hash of the 4-digit PIN
  failedPinAttempts: { type: Number, default: 0 },
  lockUntil: { type: Date },
  isVerified: { type: Boolean, default: false },
  plan: {
    type: String,
    enum: ['prepaid', 'premium'],
    default: 'prepaid',
  },
  premiumExpiry: { type: Date },
  createdAt: { type: Date, default: Date.now },
});

// Mongoose 9: async middleware must NOT take or call next()
userSchema.pre('save', async function () {
  if (this.isModified('pin') && this.pin) {
    this.pin = await bcrypt.hash(this.pin, 10);
  }
});

userSchema.methods.checkPin = function (pin) {
  if (!this.pin || typeof pin !== 'string') return Promise.resolve(false);
  return bcrypt.compare(pin, this.pin);
};

userSchema.methods.isLocked = function () {
  return !!(this.lockUntil && this.lockUntil > new Date());
};

module.exports = mongoose.model('User', userSchema);
