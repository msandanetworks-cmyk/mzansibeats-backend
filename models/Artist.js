const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

// A creator: musician, podcaster, pastor/ministry, video maker.
const artistSchema = new mongoose.Schema({
  phoneNumber: {
    type: String,
    required: true,
    unique: true,
    match: /^\+27[0-9]{9}$/,
  },
  pin: { type: String },                 // bcrypt hash of 4-digit PIN
  failedPinAttempts: { type: Number, default: 0 },
  lockUntil: { type: Date },

  name: { type: String, required: true, trim: true, maxlength: 80 }, // stage / ministry name
  bio: { type: String, default: '', maxlength: 1000 },
  profilePhotoUrl: { type: String, default: '' },

  // Payout details — must be an SA bank account in the creator's own name
  bankAccountNumber: { type: String, default: '' },
  bankName: { type: String, default: '' },
  bankAccountHolder: { type: String, default: '' },

  // Songwriting rights: members have given SAMRO / CAPASSO the right to license their compositions.
  // null = not answered yet. MzansiBeats needs society licences before members' music can go public.
  samroMember: { type: Boolean, default: null },
  capassoMember: { type: Boolean, default: null },

  // Set by MzansiBeats staff after checking ID + bank account match
  verificationStatus: {
    type: String,
    enum: ['unverified', 'pending', 'verified', 'rejected'],
    default: 'unverified',
  },
  isVerified: { type: Boolean, default: false }, // kept for older code: true once verified

  totalStreams: { type: Number, default: 0 },
  createdAt: { type: Date, default: Date.now },
});

// Mongoose 9: async middleware must NOT take or call next()
artistSchema.pre('save', async function () {
  if (this.isModified('pin') && this.pin) {
    this.pin = await bcrypt.hash(this.pin, 10);
  }
});

artistSchema.methods.checkPin = function (pin) {
  if (!this.pin || typeof pin !== 'string') return Promise.resolve(false);
  return bcrypt.compare(pin, this.pin);
};

artistSchema.methods.isLocked = function () {
  return !!(this.lockUntil && this.lockUntil > new Date());
};

// Never send the PIN hash or lockout counters to any app or browser
artistSchema.set('toJSON', {
  transform: (doc, ret) => {
    delete ret.pin;
    delete ret.failedPinAttempts;
    delete ret.lockUntil;
    delete ret.__v;
    return ret;
  },
});

module.exports = mongoose.model('Artist', artistSchema);
