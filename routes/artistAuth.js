const express = require('express');
const router = express.Router();
const jwt = require('jsonwebtoken');
const Artist = require('../models/Artist');
const { generateOTP, sendOTP } = require('../utils/otp');

// POST /api/artist-auth/request-otp
router.post('/request-otp', async (req, res) => {
  try {
    const { phoneNumber } = req.body;
    if (!phoneNumber || !/^\+27[0-9]{9}$/.test(phoneNumber)) {
      return res.status(400).json({ error: 'Valid South African phone number required' });
    }
    const otp = generateOTP();
    const otpExpiry = new Date(Date.now() + 10 * 60 * 1000);

    await Artist.findOneAndUpdate(
      { phoneNumber },
      { otp, otpExpiry },
      { upsert: true, new: true }
    );

    await sendOTP(phoneNumber, otp);
    res.json({ message: 'OTP sent' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to send OTP' });
  }
});

// POST /api/artist-auth/verify-otp
router.post('/verify-otp', async (req, res) => {
  try {
    const { phoneNumber, otp, name } = req.body;
    let artist = await Artist.findOne({ phoneNumber });

    if (!artist) return res.status(404).json({ error: 'Phone number not found' });
    if (artist.otp !== otp) return res.status(400).json({ error: 'Invalid OTP' });
    if (artist.otpExpiry < new Date()) return res.status(400).json({ error: 'OTP expired' });

    // Set name on first verification if provided
    if (name && !artist.name) artist.name = name;
    artist.isVerified = true;
    artist.otp = null;
    artist.otpExpiry = null;
    await artist.save();

    const token = jwt.sign(
      { artistId: artist._id, phoneNumber: artist.phoneNumber, role: 'artist' },
      process.env.JWT_SECRET,
      { expiresIn: '365d' }
    );

    res.json({ token, artist: { name: artist.name, isVerified: artist.isVerified } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Verification failed' });
  }
});

module.exports = router;
