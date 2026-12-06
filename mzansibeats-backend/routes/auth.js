const express = require('express');
const router = express.Router();
const jwt = require('jsonwebtoken');
const User = require('../models/User');

router.post('/login', async (req, res) => {
  try {
    const { phoneNumber, pin } = req.body;
    if (!phoneNumber || !/^\+27[0-9]{9}$/.test(phoneNumber)) {
      return res.status(400).json({ error: 'Valid SA phone number required (+27XXXXXXXXX)' });
    }
    if (!pin || !/^\d{4}$/.test(pin)) {
      return res.status(400).json({ error: 'PIN must be exactly 4 digits' });
    }
    let user = await User.findOne({ phoneNumber });
    if (!user) {
      user = new User({ phoneNumber, pin, isVerified: true });
      await user.save();
      const token = jwt.sign(
        { userId: user._id, phoneNumber: user.phoneNumber, role: 'user' },
        process.env.JWT_SECRET,
        { expiresIn: '30d' }
      );
      return res.json({ token, plan: user.plan, isNew: true });
    }
    const pinMatch = await user.checkPin(pin);
    if (!pinMatch) return res.status(401).json({ error: 'Incorrect PIN' });
    const token = jwt.sign(
      { userId: user._id, phoneNumber: user.phoneNumber, role: 'user' },
      process.env.JWT_SECRET,
      { expiresIn: '30d' }
    );
    res.json({ token, plan: user.plan, isNew: false });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Login failed' });
  }
});

router.post('/change-pin', async (req, res) => {
  try {
    const { phoneNumber, oldPin, newPin } = req.body;
    if (!newPin || !/^\d{4}$/.test(newPin)) {
      return res.status(400).json({ error: 'New PIN must be exactly 4 digits' });
    }
    const user = await User.findOne({ phoneNumber });
    if (!user) return res.status(404).json({ error: 'User not found' });
    const pinMatch = await user.checkPin(oldPin);
    if (!pinMatch) return res.status(401).json({ error: 'Incorrect current PIN' });
    user.pin = newPin;
    await user.save();
    res.json({ message: 'PIN updated successfully' });
  } catch (err) {
    res.status(500).json({ error: 'Failed to change PIN' });
  }
});

module.exports = router;
