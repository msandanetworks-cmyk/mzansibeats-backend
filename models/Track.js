const mongoose = require('mongoose');

// Any paid content: a song, a podcast/sermon episode, or a video.
// (Reels are NOT stored here — they are free promo clips that point at one of these.)
const trackSchema = new mongoose.Schema({
  artistId: { type: mongoose.Schema.Types.ObjectId, ref: 'Artist', required: true, index: true },
  title: { type: String, required: true },
  type: {
    type: String,
    enum: ['track', 'video', 'podcast'],
    default: 'track',
  },
  // Music genres
  genre: {
    type: String,
    enum: ['Amapiano', 'Afrobeats', 'Kwaito', 'Gospel', 'Hip Hop', 'RnB', 'Jazz', 'House', 'Maskandi', 'Other'],
    required: true,
  },
  // Cross-format grouping, e.g. a "Gospel & Faith" shelf can pull songs, sermons and worship videos
  category: {
    type: String,
    enum: ['General', 'Faith', 'News & Talk', 'Comedy', 'Education', 'Business', 'Sport', 'Lifestyle'],
    default: 'General',
    index: true,
  },
  audioUrl: { type: String, required: true },   // S3 URL (audio, or video file for type 'video')
  coverArtUrl: { type: String, default: '' },
  durationSeconds: { type: Number, default: 0 },
  totalStreams: { type: Number, default: 0 },

  // Ownership — only original uploads are paid
  rightsDeclared: { type: Boolean, default: false },   // "I own this or have permission"
  rightsDeclaredAt: { type: Date },
  originalTrackId: { type: mongoose.Schema.Types.ObjectId, ref: 'Track', default: null }, // set if found to be a copy
  audioFingerprint: { type: String, default: '', index: true }, // filled by the upload pipeline (duplicate check)

  isPublished: { type: Boolean, default: false }, // manual review before going live
  uploadedAt: { type: Date, default: Date.now },
});

module.exports = mongoose.model('Track', trackSchema);
