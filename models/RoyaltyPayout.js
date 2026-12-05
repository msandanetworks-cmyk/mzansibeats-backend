const mongoose = require('mongoose');

// Created once per artist per month by the royalty calculation cron job
const royaltyPayoutSchema = new mongoose.Schema({
  artistId: { type: mongoose.Schema.Types.ObjectId, ref: 'Artist', required: true },
  month: { type: String, required: true }, // e.g. "2026-12"
  totalStreams: { type: Number, default: 0 },
  sharePercent: { type: Number, default: 0 },   // artist's % of total platform streams
  poolAmountRand: { type: Number, default: 0 },  // total pool for the month (R)
  payoutAmountRand: { type: Number, default: 0 }, // artist's share (R)
  status: {
    type: String,
    enum: ['pending', 'paid', 'failed'],
    default: 'pending',
  },
  paidAt: { type: Date },
  createdAt: { type: Date, default: Date.now },
});

module.exports = mongoose.model('RoyaltyPayout', royaltyPayoutSchema);
