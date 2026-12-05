const StreamEvent = require('../models/StreamEvent');
const RoyaltyPayout = require('../models/RoyaltyPayout');
const Artist = require('../models/Artist');

/**
 * calculateMonthlyRoyalties(month, poolAmountRand)
 *
 * Run this at month-end (e.g. via a cron job on the 1st of each month).
 * month: "YYYY-MM" string e.g. "2026-12"
 * poolAmountRand: total rand amount in the pool for that month
 *                 (bundles sold × R10 + ad revenue + premium revenue)
 */
const calculateMonthlyRoyalties = async (month, poolAmountRand) => {
  console.log(`Calculating royalties for ${month}, pool: R${poolAmountRand}`);

  // Get all stream events for the month
  const events = await StreamEvent.find({ month });
  const totalStreams = events.length;

  if (totalStreams === 0) {
    console.log('No streams this month — no payouts generated.');
    return;
  }

  // Count streams per artist
  const artistStreamCounts = {};
  events.forEach(e => {
    const id = e.artistId.toString();
    artistStreamCounts[id] = (artistStreamCounts[id] || 0) + 1;
  });

  // Create a payout record for each artist
  const payouts = [];
  for (const [artistId, streamCount] of Object.entries(artistStreamCounts)) {
    const sharePercent = (streamCount / totalStreams) * 100;
    const payoutAmountRand = (sharePercent / 100) * poolAmountRand;

    payouts.push({
      artistId,
      month,
      totalStreams: streamCount,
      sharePercent: parseFloat(sharePercent.toFixed(4)),
      poolAmountRand,
      payoutAmountRand: parseFloat(payoutAmountRand.toFixed(2)),
      status: 'pending',
    });
  }

  // Insert all payout records
  await RoyaltyPayout.insertMany(payouts);
  console.log(`Generated ${payouts.length} payout records for ${month}.`);

  return payouts;
};

module.exports = { calculateMonthlyRoyalties };
