const express = require('express');
const router = express.Router();
const jwt = require('jsonwebtoken');
const User = require('../models/User');

const PHONE_RE = /^\+27[0-9]{9}$/;
const PIN_RE = /^\d{4}$/;
const MAX_ATTEMPTS = 5;
const LOCK_MINUTES = 15;

function signToken(user) {
  return jwt.sign(
    { userId: user._id, phoneNumber: user.phoneNumber, role: 'user' },
    process.env.JWT_SECRET,
    { expiresIn: '365d' }
  );
}

function lockedResponse(res, user) {
  const mins = Math.ceil((user.lockUntil - Date.now()) / 60000);
  return res.status(429).json({ error: `Too many wrong PINs. Try again in ${mins} minute(s).` });
}

// Count a wrong PIN; lock the account after MAX_ATTEMPTS
async function registerFailure(user) {
  user.failedPinAttempts = (user.failedPinAttempts || 0) + 1;
  if (user.failedPinAttempts >= MAX_ATTEMPTS) {
    user.lockUntil = new Date(Date.now() + LOCK_MINUTES * 60 * 1000);
    user.failedPinAttempts = 0;
  }
  await user.save();
}

// POST /api/auth/login  { phoneNumber, pin }
// New number -> account created with this PIN.
// Existing number with no PIN yet (old OTP accounts) -> PIN is set now.
router.post('/login', async (req, res) => {
  try {
    const { phoneNumber, pin } = req.body || {};
    if (!phoneNumber || !PHONE_RE.test(phoneNumber)) {
      return res.status(400).json({ error: 'Valid SA phone number required (+27XXXXXXXXX)' });
    }
    if (!pin || !PIN_RE.test(String(pin))) {
      return res.status(400).json({ error: 'PIN must be exactly 4 digits' });
    }
    const pinStr = String(pin);

    let user = await User.findOne({ phoneNumber });

    if (!user) {
      user = new User({ phoneNumber, pin: pinStr, isVerified: true });
      await user.save();
      return res.json({ token: signToken(user), plan: user.plan, isNew: true });
    }

    if (user.isLocked()) return lockedResponse(res, user);

    if (!user.pin) {
      user.pin = pinStr;
      user.isVerified = true;
      await user.save();
      return res.json({ token: signToken(user), plan: user.plan, isNew: false });
    }

    const pinMatch = await user.checkPin(pinStr);
    if (!pinMatch) {
      await registerFailure(user);
      if (user.isLocked()) return lockedResponse(res, user);
      return res.status(401).json({ error: 'Incorrect PIN' });
    }

    if (user.failedPinAttempts || user.lockUntil) {
      user.failedPinAttempts = 0;
      user.lockUntil = undefined;
      await user.save();
    }
    res.json({ token: signToken(user), plan: user.plan, isNew: false });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Login failed' });
  }
});

// POST /api/auth/change-pin  { phoneNumber, oldPin, newPin }
router.post('/change-pin', async (req, res) => {
  try {
    const { phoneNumber, oldPin, newPin } = req.body || {};
    if (!newPin || !PIN_RE.test(String(newPin))) {
      return res.status(400).json({ error: 'New PIN must be exactly 4 digits' });
    }
    const user = await User.findOne({ phoneNumber });
    if (!user) return res.status(404).json({ error: 'User not found' });
    if (user.isLocked()) return lockedResponse(res, user);

    const pinMatch = await user.checkPin(String(oldPin || ''));
    if (!pinMatch) {
      await registerFailure(user);
      if (user.isLocked()) return lockedResponse(res, user);
      return res.status(401).json({ error: 'Incorrect current PIN' });
    }
    user.pin = String(newPin);
    user.failedPinAttempts = 0;
    user.lockUntil = undefined;
    await user.save();
    res.json({ message: 'PIN updated successfully' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to change PIN' });
  }
});

module.exports = router;
