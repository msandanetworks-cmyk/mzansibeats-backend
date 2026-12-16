const mongoose = require('mongoose');

// One record per creator per month, with a breakdown an artist can check line by line.
const royaltyPayoutSchema = new mongoose.Schema({
  artistId: { type: mongoose.Schema.Types.ObjectId, ref: 'Artist', required: true },
  month: { type: String, required: true }, // e.g. "2026-12"

  paidMinutes: { type: Number, default: 0 },
  paidStreams: { type: Number, default: 0 },
  passesThatPlayedYou: { type: Number, default: 0 }, // "CDs sold": listener passes that played this creator

  fromPassesRand: { type: Number, default: 0 },    // listeners' own pass/bundle money
  fromAdsRand: { type: Number, default: 0 },       // outside advertisers
  fromUnclaimedRand: { type: Number, default: 0 }, // creator money from passes where nothing was streamed
  payoutAmountRand: { type: Number, default: 0 },

  status: {
    type: String,
    enum: ['pending', 'on_hold', 'processing', 'paid', 'failed'],
    default: 'pending',
  },
  holdReasons: [{ type: String }],
  batchId: { type: mongoose.Schema.Types.ObjectId, ref: 'PayoutBatch', default: null }, // set while in a bank file
  paidAt: { type: Date },
  createdAt: { type: Date, default: Date.now },
});

royaltyPayoutSchema.index({ artistId: 1, month: 1 }, { unique: true });

module.exports = mongoose.model('RoyaltyPayout', royaltyPayoutSchema);
