// All money and fairness rules in one place. Change numbers here — no other code changes needed.
// Every % is of NET revenue: after VAT and app-store fees.

module.exports = {
  // ---- Passes ----
  // Streaming needs an active Pass. A Mzansiway SIM bundle includes one.
  REQUIRE_PASS: true,

  PRODUCTS: {
    sim_bundle: { label: 'Mzansiway SIM data bundle', creatorPercent: 20, defaultDays: 30 },
    pass_7d:    { label: 'MzansiBeats Ticket - 7 days',  creatorPercent: 50, defaultDays: 7,  priceRand: 15 },
    pass_30d:   { label: 'MzansiBeats Ticket - 30 days', creatorPercent: 50, defaultDays: 30, priceRand: 60 },
    admin:      { label: 'Free ticket (staff/testing/app review)', creatorPercent: 0, defaultDays: 30 },
  },

  // Outside advertisers only (Mzansiway's own ads bring in no money, so pay nothing)
  ADS_CREATOR_PERCENT: 50,

  VAT_RATE: 0.15,            // set to 0 if Emnothweni is not VAT-registered — confirm with finance
  APP_STORE_FEE_RATE: 0.15,  // deducted only for purchases made through Google Play / App Store

  // ---- Paying creators ----
  // Creators are only paid once their unpaid total reaches this amount (bank fees make tiny EFTs pointless).
  // Smaller amounts are kept and added to the next month — nothing is lost.
  MIN_PAYOUT_RAND: 50,
  // Universal branch codes for the bank payment file. Check with your bank before the first run.
  BRANCH_CODES: {
    'Absa': '632005', 'African Bank': '430000', 'Capitec': '470010', 'Discovery Bank': '679000',
    'FNB': '250655', 'Investec': '580105', 'Nedbank': '198765', 'Standard Bank': '051001', 'TymeBank': '678910',
  },

  // ---- Fair-play rules ----
  // Minimum seconds actually played before a stream counts at all
  MIN_SECONDS: { track: 30, podcast: 60, video: 60 },

  // A listener cannot generate more than this many paid seconds per day (8 hours)
  DAILY_PAID_SECONDS_CAP: 8 * 60 * 60,

  // Play sessions older than this are treated as abandoned
  MAX_SESSION_SECONDS: 6 * 60 * 60,

  // Extra seconds allowed between server clock and app clock
  CLOCK_GRACE_SECONDS: 5,

  // Reels are free promotion: never paid. Max clip length:
  REEL_MAX_SECONDS: 30,
};
