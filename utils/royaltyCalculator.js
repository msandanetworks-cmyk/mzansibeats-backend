const StreamEvent = require('../models/StreamEvent');
const Purchase = require('../models/Purchase');
const RoyaltyPayout = require('../models/RoyaltyPayout');
const cfg = require('./payoutConfig');

const round2 = (n) => Math.round(n * 100) / 100;

/**
 * calculateMonthlyRoyalties(month, adRevenueNetRand = 0)
 *
 * Run on the 1st for the month just ended. month: "YYYY-MM".
 * Each calendar month pays only its own plays.
 *
 * The rule, in words an artist can check:
 *  1. TICKETS ("like a CD"): a Ticket or SIM bundle's creator share is split across the
 *     calendar months it covers, by days. A Ticket from 20 Dec to 19 Jan gives 12/30 to
 *     December and 18/30 to January. Each month's part goes only to the creators that
 *     listener played in that month on that Ticket, split by minutes.
 *     A creator is paid once per item per Ticket: replays add nothing.
 *  2. ADS: the creator % of outside-advertiser money is shared by everyone's paid minutes this month.
 *  3. UNCLAIMED: a Ticket's monthly part where nothing was played that month is added to (2).
 *  If nothing at all was streamed this month, pooled money is carried to next month (reported).
 *
 * Re-running for the same month gives the same result and replaces its pending rows
 * (rows in a bank file or paid are never touched).
 */
const calculateMonthlyRoyalties = async (month, adRevenueNetRand = 0) => {
  const [y, m] = month.split('-').map(Number);
  const monthStart = new Date(y, m - 1, 1);
  const monthEnd = new Date(y, m, 1);

  // Every Ticket that covers at least part of this month
  const purchases = await Purchase.find({
    startsAt: { $lt: monthEnd },
    endsAt: { $gt: monthStart },
  }).lean();

  const perArtist = {};
  const row = (id) => (perArtist[id] ||= {
    paidSeconds: 0, paidStreams: 0, passes: 0, fromPassesRand: 0, fromAdsRand: 0, fromUnclaimedRand: 0,
  });

  // 1. This month's part of each Ticket pays only what its listener played this month
  let unclaimedRand = 0;
  let ticketMoneyThisMonthRand = 0;
  for (const p of purchases) {
    if (!p.creatorShareRand) continue;
    const start = new Date(p.startsAt).getTime();
    const end = new Date(p.endsAt).getTime();
    const length = end - start;
    if (length <= 0) continue;
    const overlap = Math.min(end, monthEnd.getTime()) - Math.max(start, monthStart.getTime());
    if (overlap <= 0) continue;
    const part = p.creatorShareRand * (overlap / length);
    ticketMoneyThisMonthRand += part;

    const events = await StreamEvent.find({ purchaseId: p._id, month, paid: true }).select('artistId paidSeconds').lean();
    const total = events.reduce((s, e) => s + e.paidSeconds, 0);
    if (!total) { unclaimedRand += part; continue; }

    const byArtist = {};
    events.forEach((e) => { byArtist[String(e.artistId)] = (byArtist[String(e.artistId)] || 0) + e.paidSeconds; });
    for (const [artistId, secs] of Object.entries(byArtist)) {
      const r = row(artistId);
      r.fromPassesRand += part * (secs / total);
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
    .filter((p) => p.payoutAmountRand > 0);

  await RoyaltyPayout.deleteMany({ month, status: { $in: ['pending', 'on_hold'] } });
  if (payouts.length) await RoyaltyPayout.insertMany(payouts);

  const summary = {
    month,
    ticketsCovered: purchases.length,
    ticketMoneyThisMonthRand: round2(ticketMoneyThisMonthRand),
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
