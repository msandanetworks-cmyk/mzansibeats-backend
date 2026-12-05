const mongoose = require('mongoose');

const trackSchema = new mongoose.Schema({
  artistId: { type: mongoose.Schema.Types.ObjectId, ref: 'Artist', required: true },
  title: { type: String, required: true },
  genre: {
    type: String,
    enum: ['Amapiano', 'Afrobeats', 'Kwaito', 'Gospel', 'Hip Hop', 'RnB', 'Jazz', 'House', 'Maskandi', 'Other'],
    required: true,
  },
  type: {
    type: String,
    enum: ['track', 'video', 'podcast'],
    default: 'track',
  },
  audioUrl: { type: String, required: true },   // S3 URL
  coverArtUrl: { type: String, default: '' },
  durationSeconds: { type: Number, default: 0 },
  totalStreams: { type: Number, default: 0 },
  isPublished: { type: Boolean, default: false }, // manual review before going live
  uploadedAt: { type: Date, default: Date.now },
});

module.exports = mongoose.model('Track', trackSchema);
