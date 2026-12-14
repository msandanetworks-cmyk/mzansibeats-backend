const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const Reel = require('../models/Reel');
const Track = require('../models/Track');
const { requireUser, requireArtist } = require('../middleware/auth');
const cfg = require('../utils/payoutConfig');
const storage = require('../utils/storage');

const isId = (v) => mongoose.isValidObjectId(v);

// GET /api/reels?page=1 — reel feed (newest first). Watching reels needs no Pass:
// they are free promotion. Playing the original does need a Pass.
router.get('/', requireUser, async (req, res) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const reels = await Reel.find({ isPublished: true })
      .populate({ path: 'trackId', match: { isPublished: true }, select: 'title type audioKey audioUrl coverKey coverArtUrl category genre durationSeconds' })
      .populate('artistId', 'name profilePhotoUrl')
      .sort({ createdAt: -1 })
      .skip((page - 1) * 20)
      .limit(20);

    // Reels are free, so each gets a 1-hour link to its media (the app only plays the clip part)
    const out = [];
    for (const r of reels) {
      if (!r.trackId) continue; // original removed or not live
      const t = r.trackId;
      let clipUrl = t.audioUrl || null;
      if (t.audioKey) {
        try { clipUrl = await storage.signedReadUrl(t.audioKey, 60 * 60); } catch (e) { clipUrl = null; }
      }
      if (!clipUrl) continue;
      out.push({ ...r.toJSON(), clipUrl, coverUrl: await storage.coverUrlFor(t) });
    }
    res.json(out);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to load reels' });
  }
});

// GET /api/reels/mine — creator's own reels with their numbers (creator)
router.get('/mine', requireArtist, async (req, res) => {
  try {
    const reels = await Reel.find({ artistId: req.artist.artistId })
      .populate('trackId', 'title type status')
      .sort({ createdAt: -1 });
    res.json(reels);
  } catch (err) {
    res.status(500).json({ error: 'Failed to load your reels' });
  }
});

// DELETE /api/reels/:id — creator removes one of their reels
router.delete('/:id', requireArtist, async (req, res) => {
  if (!isId(req.params.id)) return res.status(404).json({ error: 'Not found' });
  const r = await Reel.findOneAndDelete({ _id: req.params.id, artistId: req.artist.artistId });
  if (!r) return res.status(404).json({ error: 'Not found' });
  res.json({ deleted: true });
});

// POST /api/reels/:id/view — count a view (stats only)
router.post('/:id/view', requireUser, async (req, res) => {
  if (!isId(req.params.id)) return res.status(400).json({ error: 'Bad id' });
  await Reel.findByIdAndUpdate(req.params.id, { $inc: { views: 1 } });
  res.json({ ok: true });
});

// POST /api/reels/:id/open — listener tapped "Play full". Returns the original to play.
router.post('/:id/open', requireUser, async (req, res) => {
  try {
    if (!isId(req.params.id)) return res.status(400).json({ error: 'Bad id' });
    const reel = await Reel.findByIdAndUpdate(req.params.id, { $inc: { openedOriginal: 1 } }, { new: true });
    if (!reel) return res.status(404).json({ error: 'Reel not found' });
    // App then calls /api/streams/start with { trackId, source: 'reel' }
    res.json({ trackId: reel.trackId });
  } catch (err) {
    res.status(500).json({ error: 'Failed to open original' });
  }
});

// POST /api/reels   (artist)   { trackId, startSeconds, endSeconds, caption? }
// Creators clip their own content. Max length in payoutConfig.REEL_MAX_SECONDS.
router.post('/', requireArtist, async (req, res) => {
  try {
    const { trackId, startSeconds, endSeconds, caption } = req.body || {};
    if (!isId(trackId)) return res.status(400).json({ error: 'trackId required' });
    const track = await Track.findById(trackId);
    if (!track) return res.status(404).json({ error: 'Track not found' });
    if (String(track.artistId) !== String(req.artist.artistId)) {
      return res.status(403).json({ error: 'You can only make reels from your own content' });
    }
    const start = Number(startSeconds), end = Number(endSeconds);
    if (!(start >= 0) || !(end > start)) return res.status(400).json({ error: 'Invalid start/end' });
    if (end - start > cfg.REEL_MAX_SECONDS) {
      return res.status(400).json({ error: `Reels can be at most ${cfg.REEL_MAX_SECONDS} seconds` });
    }
    if (track.durationSeconds > 0 && end > track.durationSeconds) {
      return res.status(400).json({ error: 'Clip goes past the end of the content' });
    }
    const reel = await Reel.create({
      trackId: track._id,
      artistId: track.artistId,
      createdBy: req.artist.artistId,
      caption: String(caption || '').slice(0, 150),
      startSeconds: start,
      endSeconds: end,
    });
    res.status(201).json(reel);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to create reel' });
  }
});

module.exports = router;
