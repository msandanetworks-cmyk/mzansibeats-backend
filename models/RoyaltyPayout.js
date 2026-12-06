const mongoose = require('mongoose');

// Created once per creator per content pool per month by the royalty job
const royaltyPayoutSchema = new mongoose.Schema({
  artistId: { type: mongoose.Schema.Types.ObjectId, ref: 'Artist', required: true },
  month: { type: String, required: true }, // e.g. "2026-12"
  pool: { type: String, enum: ['music', 'podcast', 'video'], default: 'music' },
  paidMinutes: { type: Number, default: 0 },
  totalStreams: { type: Number, default: 0 },     // paid streams
  uniqueListeners: { type: Number, default: 0 },
  sharePercent: { type: Number, default: 0 },     // creator's % of that pool's minutes
  poolAmountRand: { type: Number, default: 0 },   // that pool's rand amount for the month
  payoutAmountRand: { type: Number, default: 0 },
  status: {
    type: String,
    enum: ['pending', 'on_hold', 'paid', 'failed'],
    default: 'pending',
  },
  holdReasons: [{ type: String }],
  paidAt: { type: Date },
  createdAt: { type: Date, default: Date.now },
});

royaltyPayoutSchema.index({ artistId: 1, month: 1, pool: 1 }, { unique: true });

module.exports = mongoose.model('RoyaltyPayout', royaltyPayoutSchema);
