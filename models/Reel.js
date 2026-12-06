const mongoose = require('mongoose');

// A reel is a free promotional clip of an original song, podcast/sermon or video.
// It is never paid. Its job is to send listeners to the original, where plays are paid.
const reelSchema = new mongoose.Schema({
  trackId: { type: mongoose.Schema.Types.ObjectId, ref: 'Track', required: true, index: true }, // the original
  artistId: { type: mongoose.Schema.Types.ObjectId, ref: 'Artist', required: true },           // original's creator
  createdBy: { type: mongoose.Schema.Types.ObjectId, required: true }, // artist now; fans later
  caption: { type: String, default: '', maxlength: 150 },
  startSeconds: { type: Number, required: true, min: 0 },
  endSeconds: { type: Number, required: true },
  views: { type: Number, default: 0 },          // shown to creators, never paid
  openedOriginal: { type: Number, default: 0 }, // taps through to the full content
  isPublished: { type: Boolean, default: true },
  createdAt: { type: Date, default: Date.now },
});

module.exports = mongoose.model('Reel', reelSchema);
