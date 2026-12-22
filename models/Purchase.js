const mongoose = require('mongoose');

// One record per Pass or SIM bundle bought. Each purchase is like buying a CD:
// during its validity, a creator is paid once per item the listener plays,
// and the purchase's creator share is split by minutes listened.
const purchaseSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  phoneNumber: { type: String, required: true },
  product: { type: String, required: true },          // key in payoutConfig.PRODUCTS
  channel: {
    type: String,
    enum: ['sim_bundle', 'mzansiway_wallet', 'app_store', 'admin'],
    required: true,
  },
  externalRef: { type: String, required: true, unique: true }, // Mzansiway transaction id (stops double-counting)

  grossRand: { type: Number, default: 0 },          // what the listener paid (incl. VAT)
  netRand: { type: Number, default: 0 },            // after VAT and store fees
  creatorPercent: { type: Number, default: 0 },
  creatorShareRand: { type: Number, default: 0 },   // money that goes to creators

  startsAt: { type: Date, required: true, index: true },
  endsAt: { type: Date, required: true, index: true },
  settledMonth: { type: String, default: null }, // no longer used: each month now pays its own part of a Ticket
  createdAt: { type: Date, default: Date.now },
});

module.exports = mongoose.model('Purchase', purchaseSchema);
