const mongoose = require('mongoose');

// One record per finished play. Every play is kept for stats,
// but only rows with paid: true earn the creator money.
const streamEventSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  trackId: { type: mongoose.Schema.Types.ObjectId, ref: 'Track', required: true },
  artistId: { type: mongoose.Schema.Types.ObjectId, ref: 'Artist', required: true, index: true },
  contentType: { type: String, enum: ['track', 'video', 'podcast'], default: 'track' },
  sessionId: { type: mongoose.Schema.Types.ObjectId, ref: 'PlaySession' },
  purchaseId: { type: mongoose.Schema.Types.ObjectId, ref: 'Purchase', index: true },
  deviceId: { type: String, default: '' },
  source: { type: String, default: 'direct' },

  durationPlayedSeconds: { type: Number, default: 0 }, // what the app reported
  creditedSeconds: { type: Number, default: 0 },       // what the server accepts as real

  paid: { type: Boolean, default: false, index: true },
  paidSeconds: { type: Number, default: 0 },
  unpaidReason: {
    type: String,
    enum: [null, 'too_short', 'repeat_stream', 'self_stream', 'daily_cap', 'unverified'],
    default: null,
  },

  streamedAt: { type: Date, default: Date.now },
  day: { type: String },   // "2026-12-06"
  month: { type: String, index: true }, // "2026-12"
});

// Mongoose 9: sync middleware must NOT take or call next()
streamEventSchema.pre('save', function () {
  const d = this.streamedAt || new Date();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  this.month = `${d.getFullYear()}-${m}`;
  this.day = `${d.getFullYear()}-${m}-${day}`;
});

module.exports = mongoose.model('StreamEvent', streamEventSchema);
