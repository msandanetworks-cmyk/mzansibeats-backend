const express = require('express');
const router = express.Router();
const StreamEvent = require('../models/StreamEvent');
const Track = require('../models/Track');
const { requireUser } = require('../middleware/auth');

// POST /api/streams/log
// Called by the app after 30 seconds of play — counts as a valid stream
router.post('/log', requireUser, async (req, res) => {
  try {
    const { trackId, durationPlayedSeconds } = req.body;

    const track = await Track.findById(trackId);
    if (!track || !track.isPublished) return res.status(404).json({ error: 'Track not found' });

    // Only count if user played at least 30 seconds
    if (!durationPlayedSeconds || durationPlayedSeconds < 30) {
      return res.status(400).json({ error: 'Minimum 30 seconds required to count as a stream' });
    }

    // Log the stream event
    await StreamEvent.create({
      userId: req.user.userId,
      trackId: track._id,
      artistId: track.artistId,
      durationPlayedSeconds,
    });

    // Increment stream count on track and artist
    await Track.findByIdAndUpdate(trackId, { $inc: { totalStreams: 1 } });
    await require('../models/Artist').findByIdAndUpdate(track.artistId, { $inc: { totalStreams: 1 } });

    res.json({ logged: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to log stream' });
  }
});

// GET /api/streams/weekly-summary
// User's personalised weekly summary
router.get('/weekly-summary', requireUser, async (req, res) => {
  try {
    const oneWeekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

    const events = await StreamEvent.find({
      userId: req.user.userId,
      streamedAt: { $gte: oneWeekAgo },
    }).populate('trackId', 'title coverArtUrl').populate('artistId', 'name');

    // Top 5 tracks by stream count
    const trackCounts = {};
    events.forEach(e => {
      const id = e.trackId?._id?.toString();
      if (id) trackCounts[id] = (trackCounts[id] || { count: 0, track: e.trackId });
      if (id) trackCounts[id].count++;
    });
    const topTracks = Object.values(trackCounts)
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);

    // Most played artist
    const artistCounts = {};
    events.forEach(e => {
      const id = e.artistId?._id?.toString();
      if (id) artistCounts[id] = (artistCounts[id] || { count: 0, artist: e.artistId });
      if (id) artistCounts[id].count++;
    });
    const topArtist = Object.values(artistCounts).sort((a, b) => b.count - a.count)[0] || null;

    // Total listening time
    const totalSeconds = events.reduce((sum, e) => sum + (e.durationPlayedSeconds || 0), 0);
    const totalMinutes = Math.round(totalSeconds / 60);

    res.json({
      totalStreams: events.length,
      totalMinutes,
      topTracks,
      topArtist: topArtist?.artist || null,
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to generate weekly summary' });
  }
});

module.exports = router;
