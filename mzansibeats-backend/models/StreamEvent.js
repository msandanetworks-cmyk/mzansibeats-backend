const mongoose = require('mongoose');

// Logged every time a user plays a track (after 30 seconds to avoid accidental counts)
const streamEventSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  trackId: { type: mongoose.Schema.Types.ObjectId, ref: 'Track', required: true },
  artistId: { type: mongoose.Schema.Types.ObjectId, ref: 'Artist', required: true },
  durationPlayedSeconds: { type: Number, default: 0 },
  streamedAt: { type: Date, default: Date.now },
  month: { type: String }, // e.g. "2026-12" — set on save for easy aggregation
});

streamEventSchema.pre('save', function (next) {
  const d = this.streamedAt || new Date();
  this.month = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  next();
});

module.exports = mongoose.model('StreamEvent', streamEventSchema);
