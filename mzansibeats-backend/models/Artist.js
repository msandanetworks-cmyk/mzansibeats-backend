const mongoose = require('mongoose');

const artistSchema = new mongoose.Schema({
  phoneNumber: {
    type: String,
    required: true,
    unique: true,
    match: /^\+27[0-9]{9}$/,
  },
  otp: { type: String },
  otpExpiry: { type: Date },
  isVerified: { type: Boolean, default: false },
  name: { type: String, required: true },
  bio: { type: String, default: '' },
  profilePhotoUrl: { type: String, default: '' },
  bankAccountNumber: { type: String, default: '' },
  bankName: { type: String, default: '' },
  bankAccountHolder: { type: String, default: '' },
  totalStreams: { type: Number, default: 0 },
  createdAt: { type: Date, default: Date.now },
});

module.exports = mongoose.model('Artist', artistSchema);
