const mongoose = require('mongoose');

// Any paid content: a song, a podcast/sermon episode, or a video.
// (Reels are NOT stored here — they are free promo clips that point at one of these.)
const trackSchema = new mongoose.Schema({
  artistId: { type: mongoose.Schema.Types.ObjectId, ref: 'Artist', required: true, index: true },
  title: { type: String, required: true, trim: true, maxlength: 150 },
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

  // Media lives in PRIVATE storage. Apps never see these keys — they get short-lived play links.
  audioKey: { type: String, default: '' },  // audio file, or the video file for type 'video'
  coverKey: { type: String, default: '' },
  mediaSizeBytes: { type: Number, default: 0 },
  mediaEtag: { type: String, default: '', index: true }, // identical files have identical etags (duplicate check)
  audioUrl: { type: String, default: '' },  // legacy public URL (older test data only)
  coverArtUrl: { type: String, default: '' },
  durationSeconds: { type: Number, default: 0 },
  totalStreams: { type: Number, default: 0 },

  // Ownership — only original uploads are paid
  rightsDeclared: { type: Boolean, default: false },   // "I own this or have permission"
  rightsDeclaredAt: { type: Date },
  originalTrackId: { type: mongoose.Schema.Types.ObjectId, ref: 'Track', default: null }, // set if found to be a copy
  audioFingerprint: { type: String, default: '', index: true }, // for a future sound-matching check

  // Creator said they are a SAMRO or CAPASSO member when uploading (needs society licence to go public)
  societyMember: { type: Boolean, default: false },

  // Every upload is checked by staff before going live
  status: { type: String, enum: ['pending', 'published', 'rejected'], default: 'pending', index: true },
  reviewNote: { type: String, default: '' }, // reason shown to the creator if rejected / flagged
  isPublished: { type: Boolean, default: false },
  uploadedAt: { type: Date, default: Date.now },
});

// Never expose storage keys or legacy URLs to apps
trackSchema.set('toJSON', {
  transform: (doc, ret) => {
    delete ret.audioKey;
    delete ret.coverKey;
    delete ret.audioUrl;
    delete ret.mediaEtag;
    delete ret.audioFingerprint;
    delete ret.__v;
    return ret;
  },
});

module.exports = mongoose.model('Track', trackSchema);
