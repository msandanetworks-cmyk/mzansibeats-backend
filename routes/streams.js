const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const StreamEvent = require('../models/StreamEvent');
const PlaySession = require('../models/PlaySession');
const Track = require('../models/Track');
const Artist = require('../models/Artist');
const User = require('../models/User');
const { requireUser } = require('../middleware/auth');
const cfg = require('../utils/payoutConfig');
const { getActivePass } = require('../utils/pass');
const storage = require('../utils/storage');

const isId = (v) => mongoose.isValidObjectId(v);
const dayKey = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// POST /api/streams/start   { trackId, source? }   header x-device-id (optional)
// Call when playback starts. Needs an active Pass (402 PASS_REQUIRED otherwise).
// A phone plays one thing at a time, so any other open session is closed now.
router.post('/start', requireUser, async (req, res) => {
  try {
    const { trackId, source } = req.body || {};
    if (!isId(trackId)) return res.status(400).json({ error: 'trackId required' });

    const track = await Track.findById(trackId);
    if (!track || !track.isPublished) return res.status(404).json({ error: 'Track not found' });

    const now = new Date();
    const pass = await getActivePass(req.user.userId, now);
    if (cfg.REQUIRE_PASS && !pass) {
      return res.status(402).json({ error: 'You need an active MzansiBeats Ticket to stream', code: 'PASS_REQUIRED' });
    }

    await PlaySession.updateMany(
      { userId: req.user.userId, status: 'open' },
      { $set: { status: 'superseded', endedAt: now } }
    );

    const session = await PlaySession.create({
      userId: req.user.userId,
      trackId: track._id,
      artistId: track.artistId,
      purchaseId: pass?._id,
      deviceId: String(req.headers['x-device-id'] || '').slice(0, 100),
      source: ['direct', 'reel', 'share'].includes(source) ? source : 'direct',
      startedAt: now,
    });

    // Private media: the play link is only handed out after the Pass check above
    let playUrl = track.audioUrl || null;
    if (track.audioKey) {
      try { playUrl = await storage.signedReadUrl(track.audioKey); } catch (e) { playUrl = null; }
    }
    if (!playUrl) {
      await PlaySession.updateOne({ _id: session._id }, { $set: { status: 'ended', endedAt: new Date() } });
      return res.status(503).json({ error: 'This item cannot be played right now', code: 'MEDIA_UNAVAILABLE' });
    }
    res.json({ sessionId: session._id, playUrl, expiresInSeconds: storage.PLAY_LINK_SECONDS });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to start stream' });
  }
});

// Decide whether a finished play earns money, and why not if it doesn't.
// "Like buying a CD": a creator is paid once per item, per listener, per Pass.
async function decidePayment({ userId, track, artist, purchaseId, creditedSeconds, now }) {
  const minSeconds = cfg.MIN_SECONDS[track.type] ?? 30;
  if (creditedSeconds < minSeconds) return { paid: false, reason: 'too_short' };
  if (!purchaseId) return { paid: false, reason: 'unverified' };

  // Creator streaming their own content
  const user = await User.findById(userId).select('phoneNumber');
  if (user && artist && user.phoneNumber === artist.phoneNumber) {
    return { paid: false, reason: 'self_stream' };
  }

  // Already paid for this item during this Pass
  if (await StreamEvent.exists({ userId, trackId: track._id, purchaseId, paid: true })) {
    return { paid: false, reason: 'repeat_stream' };
  }

  // Daily cap per listener
  const [today] = await StreamEvent.aggregate([
    { $match: { userId: new mongoose.Types.ObjectId(userId), day: dayKey(now), paid: true } },
    { $group: { _id: null, s: { $sum: '$paidSeconds' } } },
  ]);
  const usedToday = today?.s || 0;
  if (usedToday >= cfg.DAILY_PAID_SECONDS_CAP) return { paid: false, reason: 'daily_cap' };

  return { paid: true, paidSeconds: Math.min(creditedSeconds, cfg.DAILY_PAID_SECONDS_CAP - usedToday) };
}

// POST /api/streams/end   { sessionId, durationPlayedSeconds }
// Call when playback stops, finishes, or the user skips.
router.post('/end', requireUser, async (req, res) => {
  try {
    const { sessionId, durationPlayedSeconds } = req.body || {};
    if (!isId(sessionId)) return res.status(400).json({ error: 'sessionId required' });

    const session = await PlaySession.findOne({ _id: sessionId, userId: req.user.userId });
    if (!session) return res.status(404).json({ error: 'Session not found' });
    if (session.status === 'ended') return res.status(409).json({ error: 'Session already ended' });

    const now = new Date();
    const endedAt = session.status === 'superseded' ? session.endedAt : now;
    const track = await Track.findById(session.trackId);
    const artist = await Artist.findById(session.artistId).select('phoneNumber');

    // The server's clock is the truth: you cannot play longer than real time passed,
    // longer than the track itself, or longer than a session is allowed to live.
    const reported = Math.max(0, Number(durationPlayedSeconds) || 0);
    const elapsed = (endedAt - session.startedAt) / 1000 + cfg.CLOCK_GRACE_SECONDS;
    let credited = Math.min(reported, elapsed, cfg.MAX_SESSION_SECONDS);
    if (track?.durationSeconds > 0) credited = Math.min(credited, track.durationSeconds);
    credited = Math.floor(credited);

    session.status = 'ended';
    session.endedAt = endedAt;
    await session.save();

    const decision = track
      ? await decidePayment({ userId: req.user.userId, track, artist, purchaseId: session.purchaseId, creditedSeconds: credited, now })
      : { paid: false, reason: 'unverified' };

    // Too-short plays are not stored at all (same as before)
    if (decision.reason === 'too_short') {
      return res.json({ logged: false, paid: false, reason: 'too_short' });
    }

    await StreamEvent.create({
      userId: req.user.userId,
      trackId: session.trackId,
      artistId: session.artistId,
      contentType: track.type,
      sessionId: session._id,
      purchaseId: session.purchaseId,
      deviceId: session.deviceId,
      source: session.source,
      durationPlayedSeconds: reported,
      creditedSeconds: credited,
      paid: decision.paid,
      paidSeconds: decision.paid ? decision.paidSeconds : 0,
      unpaidReason: decision.paid ? null : decision.reason,
      streamedAt: now,
    });

    await Track.findByIdAndUpdate(session.trackId, { $inc: { totalStreams: 1 } });
    await Artist.findByIdAndUpdate(session.artistId, { $inc: { totalStreams: 1 } });

    res.json({ logged: true, paid: decision.paid, reason: decision.paid ? null : decision.reason });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to end stream' });
  }
});

// POST /api/streams/log   (OLD — kept so the current app doesn't break)
// No server-side timing, so these plays are recorded for stats but never paid.
// Remove once the app uses /start and /end.
router.post('/log', requireUser, async (req, res) => {
  try {
    const { trackId, durationPlayedSeconds } = req.body || {};
    if (!isId(trackId)) return res.status(400).json({ error: 'trackId required' });
    const track = await Track.findById(trackId);
    if (!track || !track.isPublished) return res.status(404).json({ error: 'Track not found' });
    if (!durationPlayedSeconds || durationPlayedSeconds < 30) {
      return res.status(400).json({ error: 'Minimum 30 seconds required to count as a stream' });
    }
    await StreamEvent.create({
      userId: req.user.userId,
      trackId: track._id,
      artistId: track.artistId,
      contentType: track.type,
      durationPlayedSeconds,
      creditedSeconds: 0,
      paid: false,
      unpaidReason: 'unverified',
    });
    await Track.findByIdAndUpdate(trackId, { $inc: { totalStreams: 1 } });
    await Artist.findByIdAndUpdate(track.artistId, { $inc: { totalStreams: 1 } });
    res.json({ logged: true, paid: false, reason: 'unverified' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to log stream' });
  }
});

// GET /api/streams/weekly-summary — listener's own week (all plays, paid or not)
router.get('/weekly-summary', requireUser, async (req, res) => {
  try {
    const oneWeekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const events = await StreamEvent.find({
      userId: req.user.userId,
      streamedAt: { $gte: oneWeekAgo },
    }).populate('trackId', 'title coverArtUrl').populate('artistId', 'name');

    const tally = (keyFn, itemFn) => {
      const m = {};
      events.forEach((e) => {
        const id = keyFn(e);
        if (!id) return;
        m[id] = m[id] || { count: 0, item: itemFn(e) };
        m[id].count++;
      });
      return Object.values(m).sort((a, b) => b.count - a.count);
    };

    const topTracks = tally((e) => e.trackId?._id?.toString(), (e) => e.trackId)
      .slice(0, 5)
      .map((t) => ({ count: t.count, track: t.item }));
    const topArtist = tally((e) => e.artistId?._id?.toString(), (e) => e.artistId)[0]?.item || null;
    const totalSeconds = events.reduce(
      (sum, e) => sum + (e.creditedSeconds || e.durationPlayedSeconds || 0), 0
    );

    res.json({
      totalStreams: events.length,
      totalMinutes: Math.round(totalSeconds / 60),
      topTracks,
      topArtist,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to generate weekly summary' });
  }
});

module.exports = router;
