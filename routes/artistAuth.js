const express = require('express');
const router = express.Router();
const jwt = require('jsonwebtoken');
const Artist = require('../models/Artist');
const { requireArtist } = require('../middleware/auth');

const PHONE_RE = /^\+27[0-9]{9}$/;
const PIN_RE = /^\d{4}$/;
const MAX_ATTEMPTS = 5;
const LOCK_MINUTES = 15;

const signToken = (artist) =>
  jwt.sign(
    { artistId: artist._id, phoneNumber: artist.phoneNumber, role: 'artist' },
    process.env.JWT_SECRET,
    { expiresIn: '365d' }
  );

const publicArtist = (a) => ({
  id: a._id,
  name: a.name,
  phoneNumber: a.phoneNumber,
  verificationStatus: a.verificationStatus,
});

const lockedResponse = (res, a) =>
  res.status(429).json({ error: `Too many wrong PINs. Try again in ${Math.ceil((a.lockUntil - Date.now()) / 60000)} minute(s).` });

async function registerFailure(a) {
  a.failedPinAttempts = (a.failedPinAttempts || 0) + 1;
  if (a.failedPinAttempts >= MAX_ATTEMPTS) {
    a.lockUntil = new Date(Date.now() + LOCK_MINUTES * 60 * 1000);
    a.failedPinAttempts = 0;
  }
  await a.save();
}

// POST /api/artist-auth/register  { phoneNumber, pin, name }
router.post('/register', async (req, res) => {
  try {
    const { phoneNumber, pin, name } = req.body || {};
    if (!phoneNumber || !PHONE_RE.test(phoneNumber)) return res.status(400).json({ error: 'Valid SA phone number required (+27XXXXXXXXX)' });
    if (!pin || !PIN_RE.test(String(pin))) return res.status(400).json({ error: 'PIN must be exactly 4 digits' });
    const cleanName = String(name || '').trim();
    if (cleanName.length < 2) return res.status(400).json({ error: 'Stage or ministry name required' });

    const existing = await Artist.findOne({ phoneNumber });
    if (existing && existing.pin) return res.status(409).json({ error: 'This number already has a creator account. Log in instead.' });

    // Older OTP-era record without a PIN: claim it
    const artist = existing || new Artist({ phoneNumber });
    artist.name = cleanName;
    artist.pin = String(pin);
    await artist.save();
    res.status(201).json({ token: signToken(artist), artist: publicArtist(artist) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Registration failed' });
  }
});

// POST /api/artist-auth/login  { phoneNumber, pin }
router.post('/login', async (req, res) => {
  try {
    const { phoneNumber, pin } = req.body || {};
    if (!phoneNumber || !PHONE_RE.test(phoneNumber)) return res.status(400).json({ error: 'Valid SA phone number required (+27XXXXXXXXX)' });
    if (!pin || !PIN_RE.test(String(pin))) return res.status(400).json({ error: 'PIN must be exactly 4 digits' });

    const artist = await Artist.findOne({ phoneNumber });
    if (!artist || !artist.pin) return res.status(404).json({ error: 'No creator account for this number. Register first.' });
    if (artist.isLocked()) return lockedResponse(res, artist);

    if (!(await artist.checkPin(String(pin)))) {
      await registerFailure(artist);
      if (artist.isLocked()) return lockedResponse(res, artist);
      return res.status(401).json({ error: 'Incorrect PIN' });
    }
    if (artist.failedPinAttempts || artist.lockUntil) {
      artist.failedPinAttempts = 0;
      artist.lockUntil = undefined;
      await artist.save();
    }
    res.json({ token: signToken(artist), artist: publicArtist(artist) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Login failed' });
  }
});

// POST /api/artist-auth/change-pin  { oldPin, newPin }  (creator)
router.post('/change-pin', requireArtist, async (req, res) => {
  try {
    const { oldPin, newPin } = req.body || {};
    if (!newPin || !PIN_RE.test(String(newPin))) return res.status(400).json({ error: 'New PIN must be exactly 4 digits' });
    const artist = await Artist.findById(req.artist.artistId);
    if (!artist) return res.status(404).json({ error: 'Account not found' });
    if (artist.isLocked()) return lockedResponse(res, artist);
    if (!(await artist.checkPin(String(oldPin || '')))) {
      await registerFailure(artist);
      if (artist.isLocked()) return lockedResponse(res, artist);
      return res.status(401).json({ error: 'Incorrect current PIN' });
    }
    artist.pin = String(newPin);
    artist.failedPinAttempts = 0;
    artist.lockUntil = undefined;
    await artist.save();
    res.json({ message: 'PIN updated' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to change PIN' });
  }
});

module.exports = router;
