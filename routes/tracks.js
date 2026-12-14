const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const Track = require('../models/Track');
const Artist = require('../models/Artist');
const Reel = require('../models/Reel');
const { requireUser, requireArtist } = require('../middleware/auth');
const storage = require('../utils/storage');

const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').slice(0, 60);
const TYPE_TO_KIND = { track: 'audio', podcast: 'audio', video: 'video' };

// Add a signed cover link to each track for the app
async function withCovers(tracks) {
  return Promise.all(tracks.map(async (t) => ({ ...t.toJSON(), coverUrl: await storage.coverUrlFor(t) })));
}

// GET /api/tracks — browse published content (filters: type, genre, category, search)
router.get('/', requireUser, async (req, res) => {
  try {
    const { genre, type, category, search } = req.query;
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
    const page = Math.max(1, Number(req.query.page) || 1);
    const filter = { isPublished: true };
    if (genre) filter.genre = String(genre);
    if (type) filter.type = String(type);
    if (category) filter.category = String(category); // e.g. ?category=Faith
    if (search) filter.title = { $regex: escapeRegex(search), $options: 'i' };

    const tracks = await Track.find(filter)
      .populate('artistId', 'name profilePhotoUrl')
      .sort({ totalStreams: -1 })
      .skip((page - 1) * limit)
      .limit(limit);

    res.json(await withCovers(tracks));
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch tracks' });
  }
});

// GET /api/tracks/new-releases — latest published content
router.get('/new-releases', requireUser, async (req, res) => {
  try {
    const tracks = await Track.find({ isPublished: true })
      .populate('artistId', 'name profilePhotoUrl')
      .sort({ uploadedAt: -1 })
      .limit(20);
    res.json(await withCovers(tracks));
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch new releases' });
  }
});

// GET /api/tracks/mine — creator's own uploads, any status (creator)
router.get('/mine', requireArtist, async (req, res) => {
  try {
    const tracks = await Track.find({ artistId: req.artist.artistId }).sort({ uploadedAt: -1 });
    res.json(await withCovers(tracks));
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch your uploads' });
  }
});

// POST /api/tracks — creator registers an upload after the file is in storage
// { title, type, genre, category?, audioKey, coverKey?, durationSeconds?, rightsDeclared: true }
// Always starts as 'pending' until MzansiBeats staff approve it.
router.post('/', requireArtist, async (req, res) => {
  try {
    if (!storage.isConfigured()) return res.status(503).json({ error: 'Uploads are not switched on yet' });
    const artistId = req.artist.artistId;
    const b = req.body || {};
    const type = ['track', 'podcast', 'video'].includes(b.type) ? b.type : 'track';

    if (b.rightsDeclared !== true) {
      return res.status(400).json({ error: 'You must confirm you own this content or have permission to upload it' });
    }
    if (!b.title || String(b.title).trim().length < 1) return res.status(400).json({ error: 'Title required' });

    // The media file must be one this creator just uploaded, of the right kind
    const kind = TYPE_TO_KIND[type];
    const prefix = `${storage.KINDS[kind].folder}/${artistId}/`;
    if (typeof b.audioKey !== 'string' || !b.audioKey.startsWith(prefix)) {
      return res.status(400).json({ error: `audioKey must be your own uploaded ${kind} file` });
    }
    const media = await storage.headFile(b.audioKey);
    if (!media) return res.status(400).json({ error: 'File not found in storage. Upload it first.' });
    if (media.sizeBytes > storage.KINDS[kind].maxBytes) return res.status(400).json({ error: 'File too big' });

    let coverKey = '';
    if (b.coverKey) {
      if (typeof b.coverKey !== 'string' || !b.coverKey.startsWith(`${storage.KINDS.cover.folder}/${artistId}/`)) {
        return res.status(400).json({ error: 'coverKey must be your own uploaded image' });
      }
      if (!(await storage.headFile(b.coverKey))) return res.status(400).json({ error: 'Cover image not found. Upload it first.' });
      coverKey = b.coverKey;
    }

    if (await Track.exists({ audioKey: b.audioKey })) return res.status(409).json({ error: 'This file is already registered' });

    // Exact-copy check: the same file already uploaded by a DIFFERENT creator
    let reviewNote = '';
    let originalTrackId = null;
    if (media.etag) {
      const copy = await Track.findOne({ mediaEtag: media.etag, artistId: { $ne: artistId } }).select('_id');
      if (copy) {
        originalTrackId = copy._id;
        reviewNote = 'Possible copy: identical file already uploaded by another creator';
      }
    }

    const me = await Artist.findById(artistId).select('samroMember capassoMember');
    const societyMember = !!(me?.samroMember || me?.capassoMember);
    if (societyMember) {
      reviewNote = (reviewNote ? reviewNote + '. ' : '') + 'Creator is a SAMRO/CAPASSO member: needs society licence before publishing';
    }

    const track = await Track.create({
      artistId,
      societyMember,
      title: String(b.title).trim(),
      type,
      genre: b.genre || (type === 'track' ? undefined : 'Other'),
      category: b.category || 'General',
      audioKey: b.audioKey,
      coverKey,
      mediaSizeBytes: media.sizeBytes,
      mediaEtag: media.etag,
      durationSeconds: Math.max(0, Math.round(Number(b.durationSeconds) || 0)),
      rightsDeclared: true,
      rightsDeclaredAt: new Date(),
      originalTrackId,
      reviewNote,
      status: 'pending',
      isPublished: false,
    });
    res.status(201).json(track);
  } catch (err) {
    if (err.name === 'ValidationError') return res.status(400).json({ error: err.message });
    console.error(err);
    res.status(500).json({ error: 'Failed to save upload' });
  }
});

// GET /api/tracks/:id/preview — creator listens to their OWN upload (any status), e.g. to pick a reel clip
router.get('/:id/preview', requireArtist, async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: 'Not found' });
    const t = await Track.findOne({ _id: req.params.id, artistId: req.artist.artistId });
    if (!t) return res.status(404).json({ error: 'Not found' });
    const previewUrl = t.audioKey ? await storage.signedReadUrl(t.audioKey, 60 * 60) : t.audioUrl;
    res.json({ previewUrl, durationSeconds: t.durationSeconds, type: t.type });
  } catch (err) {
    res.status(500).json({ error: 'Failed to load preview' });
  }
});

// DELETE /api/tracks/:id — creator removes their own upload while it is pending or rejected.
// Live (published) items are kept so play and payout history stays intact; ask support to take one down.
router.delete('/:id', requireArtist, async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: 'Not found' });
    const t = await Track.findOne({ _id: req.params.id, artistId: req.artist.artistId });
    if (!t) return res.status(404).json({ error: 'Not found' });
    if (t.status === 'published') {
      return res.status(409).json({ error: 'This item is live. Contact MzansiBeats support to take it down.' });
    }
    await Track.deleteOne({ _id: t._id });
    await Reel.deleteMany({ trackId: t._id });
    for (const key of [t.audioKey, t.coverKey]) {
      try { await storage.deleteFile(key); } catch (e) { console.error('delete file', key, e.message); }
    }
    res.json({ deleted: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to delete' });
  }
});

// GET /api/tracks/:id — single published item
router.get('/:id', requireUser, async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: 'Track not found' });
    const track = await Track.findById(req.params.id).populate('artistId', 'name profilePhotoUrl bio');
    if (!track || !track.isPublished) return res.status(404).json({ error: 'Track not found' });
    const [withCover] = await withCovers([track]);
    res.json(withCover);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch track' });
  }
});

module.exports = router;
