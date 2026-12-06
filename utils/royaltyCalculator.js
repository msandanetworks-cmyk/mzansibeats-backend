const mongoose = require('mongoose');
const StreamEvent = require('../models/StreamEvent');
const RoyaltyPayout = require('../models/RoyaltyPayout');
const User = require('../models/User');
const cfg = require('./payoutConfig');

const round2 = (n) => Math.round(n * 100) / 100;

/**
 * calculateMonthlyRoyalties(month, creatorPoolRand)
 *
 * Run at month-end (e.g. on the 1st). month: "YYYY-MM".
 * creatorPoolRand: total creator money for the month (e.g. R10 x bundles sold).
 *
 * 1. Split the pool by content type (cfg.POOL_SHARES).
 * 2. Inside each pool, pay creators by PAID MINUTES:
 *      creator payout = pool rand x (creator paid minutes / pool paid minutes)
 * 3. Run fraud checks; suspicious payouts are created ON HOLD for manual review.
 * Re-running for the same month replaces that month's pending/on-hold rows.
 */
const calculateMonthlyRoyalties = async (month, creatorPoolRand) => {
  const events = await StreamEvent.find({ month, paid: true })
    .select('userId artistId contentType paidSeconds deviceId')
    .lean();

  // Listener account ages, for the "brand-new accounts" check
  const userIds = [...new Set(events.map((e) => String(e.userId)))];
  const users = await User.find({ _id: { $in: userIds } }).select('createdAt').lean();
  const createdAt = Object.fromEntries(users.map((u) => [String(u._id), u.createdAt]));
  const [y, m] = month.split('-').map(Number);
  const monthEnd = new Date(y, m, 1);
  const newAccountCutoffMs = cfg.REVIEW.NEW_ACCOUNT_DAYS * 24 * 3600 * 1000;

  const summary = { month, creatorPoolRand, pools: {} };
  const payouts = [];

  for (const [pool, share] of Object.entries(cfg.POOL_SHARES)) {
    const poolRand = round2(creatorPoolRand * share);
    const poolEvents = events.filter((e) => cfg.TYPE_TO_POOL[e.contentType] === pool);
    const poolSeconds = poolEvents.reduce((s, e) => s + e.paidSeconds, 0);
    summary.pools[pool] = { poolRand, paidMinutes: round2(poolSeconds / 60), creators: 0 };
    if (poolSeconds === 0) continue; // nothing streamed: this pool's money is carried over

    // Group by creator
    const byArtist = {};
    for (const e of poolEvents) {
      const a = (byArtist[String(e.artistId)] ||= { seconds: 0, streams: 0, perUser: {}, perDevice: {} });
      a.seconds += e.paidSeconds;
      a.streams += 1;
      a.perUser[String(e.userId)] = (a.perUser[String(e.userId)] || 0) + e.paidSeconds;
      if (e.deviceId) (a.perDevice[e.deviceId] ||= new Set()).add(String(e.userId));
    }

    for (const [artistId, a] of Object.entries(byArtist)) {
      const holdReasons = [];
      if (a.seconds / 60 >= cfg.REVIEW.MIN_MINUTES_TO_REVIEW) {
        const listenerSecs = Object.values(a.perUser).sort((x, z) => z - x);
        const top = listenerSecs.slice(0, cfg.REVIEW.TOP_LISTENERS).reduce((s, v) => s + v, 0);
        if (top / a.seconds > cfg.REVIEW.TOP_LISTENERS_MAX_SHARE) {
          holdReasons.push(`Top ${cfg.REVIEW.TOP_LISTENERS} listeners = ${Math.round((top / a.seconds) * 100)}% of minutes`);
        }
        const newSecs = Object.entries(a.perUser)
          .filter(([uid]) => createdAt[uid] && monthEnd - new Date(createdAt[uid]) < newAccountCutoffMs)
          .reduce((s, [, v]) => s + v, 0);
        if (newSecs / a.seconds > cfg.REVIEW.NEW_ACCOUNT_MAX_SHARE) {
          holdReasons.push(`${Math.round((newSecs / a.seconds) * 100)}% of minutes from accounts under ${cfg.REVIEW.NEW_ACCOUNT_DAYS} days old`);
        }
      }
      const crowdedDevices = Object.values(a.perDevice).filter((s) => s.size > cfg.REVIEW.MAX_ACCOUNTS_PER_DEVICE);
      if (crowdedDevices.length) {
        holdReasons.push(`${crowdedDevices.length} phone(s) used by more than ${cfg.REVIEW.MAX_ACCOUNTS_PER_DEVICE} listener accounts`);
      }

      payouts.push({
        artistId,
        month,
        pool,
        paidMinutes: round2(a.seconds / 60),
        totalStreams: a.streams,
        uniqueListeners: Object.keys(a.perUser).length,
        sharePercent: round2((a.seconds / poolSeconds) * 100),
        poolAmountRand: poolRand,
        payoutAmountRand: round2(poolRand * (a.seconds / poolSeconds)),
        status: holdReasons.length ? 'on_hold' : 'pending',
        holdReasons,
      });
      summary.pools[pool].creators += 1;
    }
  }

  await RoyaltyPayout.deleteMany({ month, status: { $in: ['pending', 'on_hold'] } });
  if (payouts.length) await RoyaltyPayout.insertMany(payouts);

  summary.payouts = payouts.length;
  summary.onHold = payouts.filter((p) => p.status === 'on_hold').length;
  console.log('Royalties calculated:', JSON.stringify(summary));
  return { summary, payouts };
};

module.exports = { calculateMonthlyRoyalties };
