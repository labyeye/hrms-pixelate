const mongoose = require("mongoose");

// How many WhatsApp messages a company without credits sent per IST day. Companies on credits are already
// recorded message by message in CreditLedger. A count only: no phone number, no text.
const schema = new mongoose.Schema(
  {
    company: { type: mongoose.Schema.Types.ObjectId, ref: "Company", required: true },
    day: { type: Date, required: true }, // midnight IST
    sent: { type: Number, default: 0 },
  },
  { versionKey: false },
);
schema.index({ company: 1, day: 1 }, { unique: true });

const DAY = 86400000;
const IST = 5.5 * 3600000;
// Never throws: a counter must not make a delivered message look failed.
schema.statics.count = async function (company) {
  try {
    const day = new Date(Math.floor((Date.now() + IST) / DAY) * DAY - IST);
    await this.updateOne({ company, day }, { $inc: { sent: 1 } }, { upsert: true });
  } catch {
    /* best effort */
  }
};

module.exports = mongoose.model("WhatsAppDaily", schema);
