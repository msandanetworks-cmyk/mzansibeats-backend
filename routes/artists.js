const express = require('express');
const router = express.Router();
const Artist = require('../models/Artist');
const Track = require('../models/Track');
const RoyaltyPayout = require('../models/RoyaltyPayout');
const { requireUser, requireArtist } = require('../middleware/auth');

// GET /api/artists — list all artists (public)
router.get('/', requireUser, async (req, res) => {
  try {
    const artists = await Artist.find({ isVerified: true })
      .select('name profilePhotoUrl totalStreams')
      .sort({ totalStreams: -1 });
    res.json(artists);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch artists' });
  }
});

// GET /api/artists/:id — artist profile + their tracks
router.get('/:id', requireUser, async (req, res) => {
  try {
    const artist = await Artist.findById(req.params.id)
      .select('name bio profilePhotoUrl totalStreams createdAt');
    if (!artist) return res.status(404).json({ error: 'Artist not found' });

    const tracks = await Track.find({ artistId: req.params.id, isPublished: true })
      .sort({ totalStreams: -1 });

    res.json({ artist, tracks });
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch artist' });
  }
});

// GET /api/artists/dashboard/me — artist's own dashboard (requires artist token)
router.get('/dashboard/me', requireArtist, async (req, res) => {
  try {
    const artist = await Artist.findById(req.artist.artistId);
    if (!artist) return res.status(404).json({ error: 'Artist not found' });

    const tracks = await Track.find({ artistId: artist._id });
    const payouts = await RoyaltyPayout.find({ artistId: artist._id }).sort({ month: -1 }).limit(12);

    res.json({ artist, tracks, payouts });
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch dashboard' });
  }
});

// PATCH /api/artists/me — update artist profile (name, bio, bank details)
router.patch('/me', requireArtist, async (req, res) => {
  try {
    const { name, bio, bankAccountNumber, bankName, bankAccountHolder } = req.body;
    const artist = await Artist.findByIdAndUpdate(
      req.artist.artistId,
      { name, bio, bankAccountNumber, bankName, bankAccountHolder },
      { new: true }
    );
    res.json(artist);
  } catch (err) {
    res.status(500).json({ error: 'Failed to update profile' });
  }
});

module.exports = router;
