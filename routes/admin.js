const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const Track = require('../models/Track');
const Artist = require('../models/Artist');
const storage = require('../utils/storage');
const RoyaltyPayout = require('../models/RoyaltyPayout');
const PayoutBatch = require('../models/PayoutBatch');
const cfg = require('../utils/payoutConfig');
const { calculateMonthlyRoyalties } = require('../utils/royaltyCalculator');

// Staff only: every request needs header  x-admin-key: <ADMIN_KEY from Railway>
router.use((req, res, next) => {
  const key = process.env.ADMIN_KEY;
  if (!key || req.headers['x-admin-key'] !== key) return res.status(401).json({ error: 'Not allowed' });
  next();
});

const isId = (v) => mongoose.isValidObjectId(v);

// GET /api/admin/tracks?status=pending — uploads waiting for review
router.get('/tracks', async (req, res) => {
  const status = ['pending', 'published', 'rejected'].includes(req.query.status) ? req.query.status : 'pending';
  const tracks = await Track.find({ status })
    .populate('artistId', 'name phoneNumber verificationStatus')
    .sort({ uploadedAt: 1 })
    .limit(100);
  res.json(tracks.map((t) => ({ ...t.toJSON(), audioKey: t.audioKey })));
});

// GET /api/admin/tracks/:id/preview — signed link to listen/watch before approving
router.get('/tracks/:id/preview', async (req, res) => {
  if (!isId(req.params.id)) return res.status(400).json({ error: 'Bad id' });
  const t = await Track.findById(req.params.id);
  if (!t) return res.status(404).json({ error: 'Not found' });
  res.json({ previewUrl: t.audioKey ? await storage.signedReadUrl(t.audioKey, 30 * 60) : t.audioUrl });
});

// POST /api/admin/tracks/:id/approve
router.post('/tracks/:id/approve', async (req, res) => {
  if (!isId(req.params.id)) return res.status(400).json({ error: 'Bad id' });
  const t = await Track.findByIdAndUpdate(
    req.params.id,
    { $set: { status: 'published', isPublished: true, reviewNote: '' } },
    { new: true }
  );
  if (!t) return res.status(404).json({ error: 'Not found' });
  res.json({ ok: true, status: t.status });
});

// POST /api/admin/tracks/:id/reject  { reason }
router.post('/tracks/:id/reject', async (req, res) => {
  if (!isId(req.params.id)) return res.status(400).json({ error: 'Bad id' });
  const reason = String(req.body?.reason || 'Not approved').slice(0, 300);
  const t = await Track.findByIdAndUpdate(
    req.params.id,
    { $set: { status: 'rejected', isPublished: false, reviewNote: reason } },
    { new: true }
  );
  if (!t) return res.status(404).json({ error: 'Not found' });
  res.json({ ok: true, status: t.status });
});

// GET /api/admin/artists?status=pending — creators waiting for ID/bank check
router.get('/artists', async (req, res) => {
  const status = ['unverified', 'pending', 'verified', 'rejected'].includes(req.query.status) ? req.query.status : 'pending';
  const artists = await Artist.find({ verificationStatus: status }).sort({ createdAt: 1 }).limit(100);
  res.json(artists);
});

// POST /api/admin/artists/:id/verify  { status: 'verified' | 'rejected' }
router.post('/artists/:id/verify', async (req, res) => {
  if (!isId(req.params.id)) return res.status(400).json({ error: 'Bad id' });
  const status = req.body?.status === 'rejected' ? 'rejected' : 'verified';
  const a = await Artist.findByIdAndUpdate(
    req.params.id,
    { $set: { verificationStatus: status, isVerified: status === 'verified' } },
    { new: true }
  );
  if (!a) return res.status(404).json({ error: 'Not found' });
  res.json({ ok: true, verificationStatus: a.verificationStatus });
});

// ===================== PAYOUTS =====================
const round2 = (n) => Math.round(n * 100) / 100;
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const thisMonth = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

// POST /api/admin/payouts/calculate  { month: "2026-11", adRevenueNetRand: 0 }
// Works out every creator's earnings for a finished month. Safe to re-run until money goes out.
router.post('/payouts/calculate', async (req, res) => {
  const { month, adRevenueNetRand } = req.body || {};
  if (!MONTH_RE.test(String(month))) return res.status(400).json({ error: 'month must look like 2026-11' });
  if (month >= thisMonth()) return res.status(400).json({ error: 'You can only calculate a month that has finished' });
  if (await RoyaltyPayout.exists({ month, status: { $in: ['processing', 'paid'] } })) {
    return res.status(409).json({ error: `${month} already has payouts in a bank file or paid. It can't be recalculated.` });
  }
  const ads = Math.max(0, Number(adRevenueNetRand) || 0);
  const { summary } = await calculateMonthlyRoyalties(month, ads);
  res.json(summary);
});

// GET /api/admin/payouts?month=2026-11 — every creator's line for a month
router.get('/payouts', async (req, res) => {
  const { month } = req.query;
  if (!MONTH_RE.test(String(month))) return res.status(400).json({ error: 'month required, e.g. 2026-11' });
  const rows = await RoyaltyPayout.find({ month }).populate('artistId', 'name phoneNumber verificationStatus').sort({ payoutAmountRand: -1 });
  const total = round2(rows.reduce((t, r) => t + r.payoutAmountRand, 0));
  res.json({ month, total, rows });
});

// Who can be paid now: verified creators with full bank details whose unpaid total (all months) ≥ minimum
async function readyToPay() {
  const unpaid = await RoyaltyPayout.find({ status: 'pending', payoutAmountRand: { $gt: 0 } })
    .populate('artistId', 'name phoneNumber verificationStatus bankName bankAccountNumber bankAccountHolder');
  const byArtist = {};
  for (const p of unpaid) {
    if (!p.artistId) continue;
    const id = String(p.artistId._id);
    (byArtist[id] ||= { artist: p.artistId, payouts: [] }).payouts.push(p);
  }
  const ready = [];
  const waiting = [];
  for (const { artist, payouts } of Object.values(byArtist)) {
    const amountRand = round2(payouts.reduce((t, p) => t + p.payoutAmountRand, 0));
    const row = {
      artistId: artist._id, name: artist.name, phoneNumber: artist.phoneNumber,
      bankName: artist.bankName, branchCode: cfg.BRANCH_CODES[artist.bankName] || '',
      bankAccountNumber: artist.bankAccountNumber, bankAccountHolder: artist.bankAccountHolder,
      months: [...new Set(payouts.map((p) => p.month))].sort(),
      payoutIds: payouts.map((p) => p._id), amountRand,
    };
    let reason = null;
    if (artist.verificationStatus !== 'verified') reason = 'Creator not verified yet';
    else if (!artist.bankAccountNumber || !artist.bankAccountHolder || !artist.bankName) reason = 'Bank details incomplete';
    else if (!row.branchCode) reason = `No branch code for bank "${artist.bankName}"`;
    else if (amountRand < cfg.MIN_PAYOUT_RAND) reason = `Below R${cfg.MIN_PAYOUT_RAND} minimum (carried forward)`;
    if (reason) waiting.push({ ...row, reason });
    else ready.push(row);
  }
  ready.sort((a, b) => b.amountRand - a.amountRand);
  return { ready, waiting };
}

// GET /api/admin/payouts/ready — preview of the next bank file
router.get('/payouts/ready', async (req, res) => {
  const { ready, waiting } = await readyToPay();
  res.json({
    minimumRand: cfg.MIN_PAYOUT_RAND,
    ready, readyTotal: round2(ready.reduce((t, r) => t + r.amountRand, 0)),
    waiting, waitingTotal: round2(waiting.reduce((t, r) => t + r.amountRand, 0)),
  });
});

// POST /api/admin/payouts/batches — create a bank file from everyone ready; locks their payouts
router.post('/payouts/batches', async (req, res) => {
  const { ready } = await readyToPay();
  if (!ready.length) return res.status(400).json({ error: 'Nobody is ready to be paid right now' });
  const last = await PayoutBatch.findOne().sort({ number: -1 });
  const batch = await PayoutBatch.create({
    number: (last?.number || 0) + 1,
    items: ready,
    totalRand: round2(ready.reduce((t, r) => t + r.amountRand, 0)),
  });
  await RoyaltyPayout.updateMany(
    { _id: { $in: ready.flatMap((r) => r.payoutIds) }, status: 'pending' },
    { $set: { status: 'processing', batchId: batch._id } }
  );
  res.status(201).json(batch);
});

// GET /api/admin/payouts/batches — all bank files, newest first
router.get('/payouts/batches', async (req, res) => {
  res.json(await PayoutBatch.find().sort({ number: -1 }).limit(50));
});

const batchRef = (b) => `MZB-${String(b.number).padStart(4, '0')}`;
const csvCell = (v) => {
  const t = String(v ?? '');
  return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
};

// GET /api/admin/payouts/batches/:id/csv — bank payment file (import into internet banking)
router.get('/payouts/batches/:id/csv', async (req, res) => {
  if (!isId(req.params.id)) return res.status(400).json({ error: 'Bad id' });
  const b = await PayoutBatch.findById(req.params.id);
  if (!b) return res.status(404).json({ error: 'Not found' });
  const ref = batchRef(b);
  const lines = [['Beneficiary name', 'Bank', 'Branch code', 'Account number', 'Amount', 'Their reference', 'Our reference', 'Months']];
  for (const i of b.items) {
    lines.push([i.bankAccountHolder, i.bankName, i.branchCode, i.bankAccountNumber, i.amountRand.toFixed(2),
      `MzansiBeats ${ref}`.slice(0, 20), `${ref} ${i.name}`.slice(0, 30), i.months.join(' ')]);
  }
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${ref}.csv"`);
  res.send(lines.map((l) => l.map(csvCell).join(',')).join('\r\n') + '\r\n');
});

// POST /api/admin/payouts/batches/:id/paid — the bank has paid it
router.post('/payouts/batches/:id/paid', async (req, res) => {
  if (!isId(req.params.id)) return res.status(400).json({ error: 'Bad id' });
  const b = await PayoutBatch.findById(req.params.id);
  if (!b) return res.status(404).json({ error: 'Not found' });
  if (b.status !== 'exported') return res.status(409).json({ error: `Batch is already ${b.status}` });
  const now = new Date();
  await RoyaltyPayout.updateMany({ batchId: b._id, status: 'processing' }, { $set: { status: 'paid', paidAt: now } });
  b.status = 'paid';
  b.paidAt = now;
  await b.save();
  res.json({ ok: true, status: b.status });
});

// POST /api/admin/payouts/batches/:id/cancel — the bank rejected it / not sent: unlock the payouts
router.post('/payouts/batches/:id/cancel', async (req, res) => {
  if (!isId(req.params.id)) return res.status(400).json({ error: 'Bad id' });
  const b = await PayoutBatch.findById(req.params.id);
  if (!b) return res.status(404).json({ error: 'Not found' });
  if (b.status !== 'exported') return res.status(409).json({ error: `Batch is already ${b.status}` });
  await RoyaltyPayout.updateMany({ batchId: b._id, status: 'processing' }, { $set: { status: 'pending', batchId: null } });
  b.status = 'cancelled';
  await b.save();
  res.json({ ok: true, status: b.status });
});

module.exports = router;
