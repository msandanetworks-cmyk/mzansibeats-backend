// All payout rules in one place. Change numbers here — no other code changes needed.

module.exports = {
  // How the monthly creator pool is split by content type (must add up to 1.0).
  // Reels are promotional only and are never paid.
  POOL_SHARES: {
    music: 0.65,
    podcast: 0.20,
    video: 0.15,
  },

  // Map Track.type -> pool
  TYPE_TO_POOL: {
    track: 'music',
    podcast: 'podcast',
    video: 'video',
  },

  // Minimum seconds actually played before a stream counts at all
  MIN_SECONDS: {
    track: 30,
    podcast: 60,
    video: 60,
  },

  // true  = only a listener's FIRST qualifying stream of an item is ever paid
  // false = one paid stream per listener per item per day
  PAY_ONLY_FIRST_STREAM: true,

  // A listener cannot earn creators more than this many paid seconds per day (8 hours)
  DAILY_PAID_SECONDS_CAP: 8 * 60 * 60,

  // Play sessions older than this are treated as abandoned
  MAX_SESSION_SECONDS: 6 * 60 * 60,

  // Extra seconds allowed between server clock and app clock
  CLOCK_GRACE_SECONDS: 5,

  // Month-end review: a creator's payout is put ON HOLD (not cancelled) if…
  REVIEW: {
    MIN_MINUTES_TO_REVIEW: 60,        // ignore tiny creators
    TOP_LISTENERS: 3,
    TOP_LISTENERS_MAX_SHARE: 0.5,     // top 3 listeners give more than 50% of their minutes
    NEW_ACCOUNT_DAYS: 7,
    NEW_ACCOUNT_MAX_SHARE: 0.8,       // over 80% of minutes from accounts younger than 7 days
    MAX_ACCOUNTS_PER_DEVICE: 2,       // 3+ listener accounts on one phone streaming the same creator
  },
};
