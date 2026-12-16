const mongoose = require('mongoose');

// One bank payment file. Its payouts are locked ('processing') until the batch is
// marked paid, or cancelled (e.g. the bank rejected the file), so nobody is paid twice.
const payoutBatchSchema = new mongoose.Schema({
  number: { type: Number, required: true, unique: true }, // MZB-0001, MZB-0002…
  status: { type: String, enum: ['exported', 'paid', 'cancelled'], default: 'exported' },
  items: [{
    artistId: { type: mongoose.Schema.Types.ObjectId, ref: 'Artist' },
    name: String,
    bankName: String,
    branchCode: String,
    bankAccountNumber: String,
    bankAccountHolder: String,
    months: [String],
    payoutIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'RoyaltyPayout' }],
    amountRand: Number,
  }],
  totalRand: { type: Number, default: 0 },
  createdAt: { type: Date, default: Date.now },
  paidAt: { type: Date },
});

module.exports = mongoose.model('PayoutBatch', payoutBatchSchema);
