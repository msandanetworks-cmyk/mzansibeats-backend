const StreamEvent = require('../models/StreamEvent');
const Purchase = require('../models/Purchase');
const RoyaltyPayout = require('../models/RoyaltyPayout');
const cfg = require('./payoutConfig');

const round2 = (n) => Math.round(n * 100) / 100;

/**
 * calculateMonthlyRoyalties(month, adRevenueNetRand = 0)
 *
 * Run on the 1st for the month just ended. month: "YYYY-MM".
 *
 * The rule, in words an artist can check:
 *  1. PASSES ("like a CD"): each Pass or SIM bundle that ENDED this month sends its creator
 *     share only to the creators that listener played during that Pass, split by minutes.
 *     A creator is paid once per item per Pass — replays add nothing.
 *  2. ADS: the creator % of outside-advertiser money is shared by everyone's paid minutes this month.
 *  3. UNCLAIMED: creator money from Passes where nothing was streamed is added to (2).
 *  If nothing at all was streamed this month, pooled money is carried to next month (reported).
 *
 * Re-running for the same month replaces its pending rows (paid rows are never touched).
 */
const calculateMonthlyRoyalties = async (month, adRevenueNetRand = 0) => {
  const [y, m] = month.split('-').map(Number);
  const monthEnd = new Date(y, m, 1);

  const purchases = await Purchase.find({
    endsAt: { $lt: monthEnd },
    $or: [{ settledMonth: null }, { settledMonth: month }],
  }).lean();

  const perArtist = {};
  const row = (id) => (perArtist[id] ||= {
    paidSeconds: 0, paidStreams: 0, passes: 0, fromPassesRand: 0, fromAdsRand: 0, fromUnclaimedRand: 0,
  });

  // 1. Each pass pays only what its listener played
  let unclaimedRand = 0;
  for (const p of purchases) {
    if (!p.creatorShareRand) continue;
    const events = await StreamEvent.find({ purchaseId: p._id, paid: true }).select('artistId paidSeconds').lean();
    const total = events.reduce((s, e) => s + e.paidSeconds, 0);
    if (!total) { unclaimedRand += p.creatorShareRand; continue; }

    const byArtist = {};
    events.forEach((e) => { byArtist[String(e.artistId)] = (byArtist[String(e.artistId)] || 0) + e.paidSeconds; });
    for (const [artistId, secs] of Object.entries(byArtist)) {
      const r = row(artistId);
      r.fromPassesRand += p.creatorShareRand * (secs / total);
      r.passes += 1;
    }
  }

  // Minutes and streams this month (also the basis for ads + unclaimed)
  const monthEvents = await StreamEvent.find({ month, paid: true }).select('artistId paidSeconds').lean();
  const monthSeconds = monthEvents.reduce((s, e) => s + e.paidSeconds, 0);
  monthEvents.forEach((e) => {
    const r = row(String(e.artistId));
    r.paidSeconds += e.paidSeconds;
    r.paidStreams += 1;
  });

  // 2 + 3. Ads and unclaimed, shared by minutes
  const adsCreatorRand = round2(Math.max(0, adRevenueNetRand) * (cfg.ADS_CREATOR_PERCENT / 100));
  let carriedOverRand = 0;
  if (monthSeconds > 0) {
    for (const [, r] of Object.entries(perArtist)) {
      const share = r.paidSeconds / monthSeconds;
      r.fromAdsRand += adsCreatorRand * share;
      r.fromUnclaimedRand += unclaimedRand * share;
    }
  } else {
    carriedOverRand = round2(adsCreatorRand + unclaimedRand);
  }

  const payouts = Object.entries(perArtist)
    .map(([artistId, r]) => {
      const total = r.fromPassesRand + r.fromAdsRand + r.fromUnclaimedRand;
      return {
        artistId,
        month,
        paidMinutes: round2(r.paidSeconds / 60),
        paidStreams: r.paidStreams,
        passesThatPlayedYou: r.passes,
        fromPassesRand: round2(r.fromPassesRand),
        fromAdsRand: round2(r.fromAdsRand),
        fromUnclaimedRand: round2(r.fromUnclaimedRand),
        payoutAmountRand: round2(total),
        status: 'pending',
      };
    })
    .filter((p) => p.payoutAmountRand > 0); // minutes on passes still running are paid when those passes end

  await RoyaltyPayout.deleteMany({ month, status: { $in: ['pending', 'on_hold'] } });
  if (payouts.length) await RoyaltyPayout.insertMany(payouts);
  await Purchase.updateMany({ _id: { $in: purchases.map((p) => p._id) } }, { $set: { settledMonth: month } });

  const summary = {
    month,
    passesSettled: purchases.length,
    fromPassesRand: round2(payouts.reduce((s, p) => s + p.fromPassesRand, 0)),
    adsCreatorRand,
    unclaimedRand: round2(unclaimedRand),
    carriedOverRand,
    creatorsPaid: payouts.length,
    totalPayoutRand: round2(payouts.reduce((s, p) => s + p.payoutAmountRand, 0)),
  };
  console.log('Royalties calculated:', JSON.stringify(summary));
  return { summary, payouts };
};

module.exports = { calculateMonthlyRoyalties };
