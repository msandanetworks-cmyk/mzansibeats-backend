const mongoose = require('mongoose');

// Created when playback STARTS, closed when it ends.
// The server's own clock decides how long something really played.
const playSessionSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  trackId: { type: mongoose.Schema.Types.ObjectId, ref: 'Track', required: true },
  artistId: { type: mongoose.Schema.Types.ObjectId, ref: 'Artist', required: true },
  purchaseId: { type: mongoose.Schema.Types.ObjectId, ref: 'Purchase' }, // the pass that covered this play
  deviceId: { type: String, default: '' },
  source: { type: String, enum: ['direct', 'reel', 'share', 'other'], default: 'direct' },
  startedAt: { type: Date, default: Date.now },
  endedAt: { type: Date },
  status: { type: String, enum: ['open', 'ended', 'superseded'], default: 'open', index: true },
});

module.exports = mongoose.model('PlaySession', playSessionSchema);
