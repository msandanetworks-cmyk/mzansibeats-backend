const express = require('express');
const router = express.Router();
const Artist = require('../models/Artist');
const Track = require('../models/Track');
const RoyaltyPayout = require('../models/RoyaltyPayout');
const StreamEvent = require('../models/StreamEvent');
const Reel = require('../models/Reel');
const mongoose = require('mongoose');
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

// GET /api/artists/stats/me — creator's numbers: paid plays, minutes, listeners, per item, reels
router.get('/stats/me', requireArtist, async (req, res) => {
  try {
    const artistId = new mongoose.Types.ObjectId(req.artist.artistId);
    const now = new Date();
    const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

    const [perTrack, totals, thisMonth, reels] = await Promise.all([
      StreamEvent.aggregate([
        { $match: { artistId, paid: true } },
        { $group: { _id: '$trackId', paidStreams: { $sum: 1 }, paidSeconds: { $sum: '$paidSeconds' }, listeners: { $addToSet: '$userId' } } },
      ]),
      StreamEvent.aggregate([
        { $match: { artistId, paid: true } },
        { $group: { _id: null, paidStreams: { $sum: 1 }, paidSeconds: { $sum: '$paidSeconds' }, listeners: { $addToSet: '$userId' } } },
      ]),
      StreamEvent.aggregate([
        { $match: { artistId, paid: true, month } },
        { $group: { _id: null, paidStreams: { $sum: 1 }, paidSeconds: { $sum: '$paidSeconds' } } },
      ]),
      Reel.aggregate([
        { $match: { artistId } },
        { $group: { _id: null, reels: { $sum: 1 }, views: { $sum: '$views' }, openedOriginal: { $sum: '$openedOriginal' } } },
      ]),
    ]);

    const tracks = await Track.find({ artistId }).select('title type status uploadedAt').sort({ uploadedAt: -1 });
    const byId = Object.fromEntries(perTrack.map((t) => [String(t._id), t]));
    const t0 = totals[0] || {};
    const m0 = thisMonth[0] || {};
    const r0 = reels[0] || {};

    res.json({
      allTime: {
        paidStreams: t0.paidStreams || 0,
        paidMinutes: Math.round((t0.paidSeconds || 0) / 60),
        uniqueListeners: (t0.listeners || []).length,
      },
      thisMonth: { month, paidStreams: m0.paidStreams || 0, paidMinutes: Math.round((m0.paidSeconds || 0) / 60) },
      reels: { count: r0.reels || 0, views: r0.views || 0, tapsToFull: r0.openedOriginal || 0 },
      items: tracks.map((t) => {
        const s = byId[String(t._id)] || {};
        return {
          id: t._id, title: t.title, type: t.type, status: t.status,
          paidStreams: s.paidStreams || 0,
          paidMinutes: Math.round((s.paidSeconds || 0) / 60),
          listeners: (s.listeners || []).length,
        };
      }),
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to load stats' });
  }
});

// PATCH /api/artists/me — update profile (name, bio, bank details)
// Changing bank details sends the account back for checking before the next payout.
router.patch('/me', requireArtist, async (req, res) => {
  try {
    const artist = await Artist.findById(req.artist.artistId);
    if (!artist) return res.status(404).json({ error: 'Artist not found' });

    const fields = ['name', 'bio', 'bankAccountNumber', 'bankName', 'bankAccountHolder'];
    let bankChanged = false;
    for (const f of fields) {
      if (req.body?.[f] === undefined) continue;
      const v = String(req.body[f]).trim();
      if (f === 'name' && v.length < 2) return res.status(400).json({ error: 'Name too short' });
      if (f.startsWith('bank') && v !== artist[f]) bankChanged = true;
      artist[f] = v;
    }
    for (const f of ['samroMember', 'capassoMember']) {
      if (typeof req.body?.[f] === 'boolean') artist[f] = req.body[f];
    }
    if (bankChanged && artist.bankAccountNumber && artist.bankAccountHolder) {
      artist.verificationStatus = 'pending';
      artist.isVerified = false;
    }
    await artist.save();
    res.json(artist);
  } catch (err) {
    res.status(500).json({ error: 'Failed to update profile' });
  }
});

module.exports = router;
