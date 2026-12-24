const mongoose = require("mongoose");

// Alerts for the Live Metrics page. company = null means a platform (server) alert.
const schema = new mongoose.Schema(
  {
    company: { type: mongoose.Schema.Types.ObjectId, ref: "Company", default: null },
    key: { type: String, required: true }, // what is wrong with what, e.g. "device_offline:<device id>"
    type: { type: String, required: true },
    severity: { type: String, enum: ["info", "warning", "critical"], default: "warning" },
    title: { type: String, required: true },
    detail: { type: String },
    status: { type: String, enum: ["open", "acknowledged", "resolved"], default: "open" },
    open: { type: Boolean, default: true }, // false once resolved; backs the "one open alert per key" index
    // Resolved by hand while the problem was still there: stay quiet until it has gone away once.
    held: { type: Boolean, default: false },
    count: { type: Number, default: 1 },
    lastAt: { type: Date, default: Date.now },
    acknowledgedBy: { type: String },
    acknowledgedAt: { type: Date },
    resolvedBy: { type: String }, // a person's name, or "auto"
    resolvedAt: { type: Date },
    createdAt: { type: Date, default: Date.now, expires: 180 * 24 * 3600 },
  },
  { versionKey: false },
);
schema.index({ company: 1, key: 1 }, { unique: true, partialFilterExpression: { open: true } });
schema.index({ company: 1, createdAt: -1 });

module.exports = mongoose.model("MonitorAlert", schema);
