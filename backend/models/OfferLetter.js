const mongoose = require("mongoose");

const offerLetterSchema = new mongoose.Schema(
  {
    company: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Company",
      required: true,
    },
    name: { type: String, required: true },
    forRole: { type: String, default: "All" },
    body: { type: String, default: "" },
    uses: { type: Number, default: 0 },
    status: { type: String, enum: ["active", "inactive"], default: "active" },
  },
  { timestamps: true },
);

// What a company starts with.
const DEFAULT_TEMPLATES = [
  {
    name: "Standard Offer Letter",
    forRole: "All",
    body: "Dear {{name}},\n\nWe are pleased to offer you the position of {{designation}} at {{company}}.\n\nYour starting date will be {{joiningDate}} and your CTC will be ₹{{ctc}} per annum.\n\nKindly sign and return this letter as acceptance.\n\nWarm regards,\nHR Team",
  },
  {
    name: "Appointment Letter",
    forRole: "All",
    body: "Dear {{name}},\n\nThis is to confirm your appointment as {{designation}} effective {{joiningDate}}.\n\nYour employment is subject to our standard terms and conditions.\n\nHR Team",
  },
  {
    name: "Experience Certificate",
    forRole: "All",
    body: "To Whom It May Concern,\n\nThis is to certify that {{name}} (ID: {{empId}}) has worked with us as {{designation}} from {{fromDate}} to {{toDate}}.\n\nWe wish them the best in their future endeavors.\n\nHR Team",
  },
  {
    name: "Relieving Letter",
    forRole: "All",
    body: "Dear {{name}},\n\nThis is to acknowledge that you have been relieved from your duties as {{designation}} effective {{exitDate}}.\n\nWe thank you for your contribution and wish you success.\n\nHR Team",
  },
];

module.exports = mongoose.model("OfferLetter", offerLetterSchema);
module.exports.DEFAULT_TEMPLATES = DEFAULT_TEMPLATES;
