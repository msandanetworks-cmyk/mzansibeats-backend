const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const Track = require('../models/Track');
const Artist = require('../models/Artist');
const storage = require('../utils/storage');

// Staff only: every request needs header  x-admin-key: <ADMIN_KEY from Railway>
router.use((req, res, next) => {
  const key = process.env.ADMIN_KEY;
  if (!key || req.headers['x-admin-key'] !== key) return res.status(401).json({ error: 'Not allowed' });
  next();
});

const isId = (v) => mongoose.isValidObjectId(v);

// GET /api/admin/tracks?status=pending — uploads waiting for review
router.get('/tracks', async (req, res) => {
  const status = ['pending', 'published', 'rejected'].includes(req.query.status) ? req.query.status : 'pending';
  const tracks = await Track.find({ status })
    .populate('artistId', 'name phoneNumber verificationStatus')
    .sort({ uploadedAt: 1 })
    .limit(100);
  res.json(tracks.map((t) => ({ ...t.toJSON(), audioKey: t.audioKey })));
});

// GET /api/admin/tracks/:id/preview — signed link to listen/watch before approving
router.get('/tracks/:id/preview', async (req, res) => {
  if (!isId(req.params.id)) return res.status(400).json({ error: 'Bad id' });
  const t = await Track.findById(req.params.id);
  if (!t) return res.status(404).json({ error: 'Not found' });
  res.json({ previewUrl: t.audioKey ? await storage.signedReadUrl(t.audioKey, 30 * 60) : t.audioUrl });
});

// POST /api/admin/tracks/:id/approve
router.post('/tracks/:id/approve', async (req, res) => {
  if (!isId(req.params.id)) return res.status(400).json({ error: 'Bad id' });
  const t = await Track.findByIdAndUpdate(
    req.params.id,
    { $set: { status: 'published', isPublished: true, reviewNote: '' } },
    { new: true }
  );
  if (!t) return res.status(404).json({ error: 'Not found' });
  res.json({ ok: true, status: t.status });
});

// POST /api/admin/tracks/:id/reject  { reason }
router.post('/tracks/:id/reject', async (req, res) => {
  if (!isId(req.params.id)) return res.status(400).json({ error: 'Bad id' });
  const reason = String(req.body?.reason || 'Not approved').slice(0, 300);
  const t = await Track.findByIdAndUpdate(
    req.params.id,
    { $set: { status: 'rejected', isPublished: false, reviewNote: reason } },
    { new: true }
  );
  if (!t) return res.status(404).json({ error: 'Not found' });
  res.json({ ok: true, status: t.status });
});

// GET /api/admin/artists?status=pending — creators waiting for ID/bank check
router.get('/artists', async (req, res) => {
  const status = ['unverified', 'pending', 'verified', 'rejected'].includes(req.query.status) ? req.query.status : 'pending';
  const artists = await Artist.find({ verificationStatus: status }).sort({ createdAt: 1 }).limit(100);
  res.json(artists);
});

// POST /api/admin/artists/:id/verify  { status: 'verified' | 'rejected' }
router.post('/artists/:id/verify', async (req, res) => {
  if (!isId(req.params.id)) return res.status(400).json({ error: 'Bad id' });
  const status = req.body?.status === 'rejected' ? 'rejected' : 'verified';
  const a = await Artist.findByIdAndUpdate(
    req.params.id,
    { $set: { verificationStatus: status, isVerified: status === 'verified' } },
    { new: true }
  );
  if (!a) return res.status(404).json({ error: 'Not found' });
  res.json({ ok: true, verificationStatus: a.verificationStatus });
});

module.exports = router;
