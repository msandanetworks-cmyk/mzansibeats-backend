const express = require('express');
const router = express.Router();
const Track = require('../models/Track');
const { requireUser } = require('../middleware/auth');

// GET /api/tracks — browse published tracks (with optional filters)
router.get('/', requireUser, async (req, res) => {
  try {
    const { genre, type, category, search, limit = 20, page = 1 } = req.query;
    const filter = { isPublished: true };
    if (genre) filter.genre = genre;
    if (type) filter.type = type;
    if (category) filter.category = category; // e.g. ?category=Faith
    if (search) filter.title = { $regex: search, $options: 'i' };

    const tracks = await Track.find(filter)
      .populate('artistId', 'name profilePhotoUrl')
      .sort({ totalStreams: -1 })
      .skip((page - 1) * limit)
      .limit(Number(limit));

    res.json(tracks);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch tracks' });
  }
});

// GET /api/tracks/new-releases — latest published tracks
router.get('/new-releases', requireUser, async (req, res) => {
  try {
    const tracks = await Track.find({ isPublished: true })
      .populate('artistId', 'name profilePhotoUrl')
      .sort({ uploadedAt: -1 })
      .limit(20);
    res.json(tracks);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch new releases' });
  }
});

// GET /api/tracks/:id — single track detail
router.get('/:id', requireUser, async (req, res) => {
  try {
    const track = await Track.findById(req.params.id)
      .populate('artistId', 'name profilePhotoUrl bio');
    if (!track || !track.isPublished) return res.status(404).json({ error: 'Track not found' });
    res.json(track);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch track' });
  }
});

module.exports = router;
