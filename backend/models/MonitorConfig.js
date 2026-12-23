const mongoose = require("mongoose");

// Alert thresholds. scope = company id, or "platform".
const schema = new mongoose.Schema(
  {
    scope: { type: String, required: true, unique: true },
    thresholds: { type: Object, default: {} },
    lastBeat: { type: Date }, // platform row only: when the server was last known to be running
  },
  { versionKey: false, minimize: false },
);

module.exports = mongoose.model("MonitorConfig", schema);
