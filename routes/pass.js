const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const User = require('../models/User');
const Purchase = require('../models/Purchase');
const { requireUser } = require('../middleware/auth');
const cfg = require('../utils/payoutConfig');
const { getActivePass, priceBreakdown, nextStartDate } = require('../utils/pass');

const PHONE_RE = /^\+27[0-9]{9}$/;
const DAY_MS = 24 * 60 * 60 * 1000;

// Record a purchase for a phone number (creates the listener if they haven't signed up yet;
// they set their PIN on first login).
async function recordPurchase({ phoneNumber, product, channel, externalRef, grossRand, validDays }) {
  let user = await User.findOne({ phoneNumber });
  if (!user) {
    user = new User({ phoneNumber });
    await user.save();
  }
  const existing = await Purchase.findOne({ externalRef });
  if (existing) return { purchase: existing, duplicate: true };

  const days = Number(validDays) > 0 ? Number(validDays) : cfg.PRODUCTS[product].defaultDays;
  const startsAt = await nextStartDate(user._id);
  const money = priceBreakdown({ product, channel, grossRand });

  const purchase = await Purchase.create({
    userId: user._id,
    phoneNumber,
    product,
    channel,
    externalRef,
    ...money,
    startsAt,
    endsAt: new Date(startsAt.getTime() + days * DAY_MS),
  });
  return { purchase, duplicate: false };
}

function validate(body) {
  const { phoneNumber, product, channel, externalRef } = body || {};
  if (!phoneNumber || !PHONE_RE.test(phoneNumber)) return 'Valid SA phone number required (+27XXXXXXXXX)';
  if (!cfg.PRODUCTS[product] || product === 'admin') return 'Unknown product';
  if (!['sim_bundle', 'mzansiway_wallet', 'app_store'].includes(channel)) return 'Unknown channel';
  if (!externalRef) return 'externalRef required';
  return null;
}

// GET /api/pass/status — does this listener have an active Pass?
router.get('/status', requireUser, async (req, res) => {
  try {
    const pass = await getActivePass(req.user.userId);
    const queued = await Purchase.countDocuments({ userId: req.user.userId, startsAt: { $gt: new Date() } });
    res.json({
      active: !!pass,
      product: pass?.product || null,
      label: pass ? cfg.PRODUCTS[pass.product]?.label : null,
      endsAt: pass?.endsAt || null,
      queuedPasses: queued,
      products: Object.entries(cfg.PRODUCTS)
        .filter(([k, p]) => p.priceRand)
        .map(([k, p]) => ({ product: k, label: p.label, priceRand: p.priceRand, days: p.defaultDays })),
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to check pass' });
  }
});

// POST /api/pass/webhook/mzansiway
// Called by the Mzansiway backend when a SIM bundle or Pass is paid for.
// Header x-mzansiway-signature = hex HMAC-SHA256 of the raw JSON body using MZANSIWAY_WEBHOOK_SECRET.
// Body: { externalRef, phoneNumber, product, channel, grossRand, validDays? }
router.post('/webhook/mzansiway', async (req, res) => {
  try {
    const secret = process.env.MZANSIWAY_WEBHOOK_SECRET;
    if (!secret) return res.status(503).json({ error: 'Webhook not configured' });

    const sig = String(req.headers['x-mzansiway-signature'] || '');
    const expected = crypto.createHmac('sha256', secret).update(req.rawBody || '').digest('hex');
    const ok = sig.length === expected.length &&
      crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
    if (!ok) return res.status(401).json({ error: 'Bad signature' });

    const err = validate(req.body);
    if (err) return res.status(400).json({ error: err });

    const { purchase, duplicate } = await recordPurchase(req.body);
    res.json({ received: true, duplicate, purchaseId: purchase._id, startsAt: purchase.startsAt, endsAt: purchase.endsAt });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to record purchase' });
  }
});

// POST /api/pass/admin/grant   header x-admin-key   { phoneNumber, days? }
// Free pass for staff, testing and App Store / Play Store reviewers. Pays creators nothing.
router.post('/admin/grant', async (req, res) => {
  try {
    const key = process.env.ADMIN_KEY;
    if (!key || req.headers['x-admin-key'] !== key) return res.status(401).json({ error: 'Not allowed' });
    const { phoneNumber, days } = req.body || {};
    if (!phoneNumber || !PHONE_RE.test(phoneNumber)) return res.status(400).json({ error: 'Valid SA phone number required' });

    const { purchase } = await recordPurchase({
      phoneNumber,
      product: 'admin',
      channel: 'admin',
      externalRef: `admin-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
      grossRand: 0,
      validDays: days,
    });
    res.json({ granted: true, startsAt: purchase.startsAt, endsAt: purchase.endsAt });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to grant pass' });
  }
});

module.exports = router;
module.exports.recordPurchase = recordPurchase;
