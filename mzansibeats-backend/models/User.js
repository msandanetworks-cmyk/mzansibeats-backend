const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const userSchema = new mongoose.Schema({
  phoneNumber: { type: String, required: true, unique: true, match: /^\+27[0-9]{9}$/ },
  pin: { type: String },
  isVerified: { type: Boolean, default: false },
  plan: { type: String, enum: ['prepaid', 'premium'], default: 'prepaid' },
  premiumExpiry: { type: Date },
  createdAt: { type: Date, default: Date.now },
});

userSchema.pre('save', async function (next) {
  if (this.isModified('pin') && this.pin) {
    this.pin = await bcrypt.hash(this.pin, 10);
  }
  next();
});

userSchema.methods.checkPin = function (pin) {
  return bcrypt.compare(pin, this.pin);
};

module.exports = mongoose.model('User', userSchema);