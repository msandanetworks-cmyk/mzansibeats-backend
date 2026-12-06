const Purchase = require('../models/Purchase');
const cfg = require('./payoutConfig');

const round2 = (n) => Math.round(n * 100) / 100;

// The pass that covers "now" for this listener, or null
async function getActivePass(userId, at = new Date()) {
  return Purchase.findOne({ userId, startsAt: { $lte: at }, endsAt: { $gt: at } }).sort({ startsAt: 1 });
}

// Net revenue and creator share for a purchase
function priceBreakdown({ product, channel, grossRand }) {
  const p = cfg.PRODUCTS[product];
  const gross = Math.max(0, Number(grossRand) || 0);
  let net = gross / (1 + cfg.VAT_RATE);
  if (channel === 'app_store') net *= 1 - cfg.APP_STORE_FEE_RATE;
  const creatorShare = net * (p.creatorPercent / 100);
  return { grossRand: round2(gross), netRand: round2(net), creatorPercent: p.creatorPercent, creatorShareRand: round2(creatorShare) };
}

// New passes queue after any pass the listener already has, so periods never overlap
async function nextStartDate(userId, now = new Date()) {
  const latest = await Purchase.findOne({ userId, endsAt: { $gt: now } }).sort({ endsAt: -1 });
  return latest ? latest.endsAt : now;
}

module.exports = { getActivePass, priceBreakdown, nextStartDate };
