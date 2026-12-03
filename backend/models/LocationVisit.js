const mongoose = require("mongoose");

// One numbered point of an employee's day: where they reached, when they left, how long they stayed.
const locationVisitSchema = new mongoose.Schema(
  {
    company: { type: mongoose.Schema.Types.ObjectId, ref: "Company", required: true },
    employee: { type: mongoose.Schema.Types.ObjectId, ref: "Employee", required: true },
    date: { type: String, required: true }, // "YYYY-MM-DD"
    no: { type: Number, required: true },
    type: { type: String, enum: ["start", "stop", "end"], required: true },
    latitude: { type: Number, required: true },
    longitude: { type: Number, required: true },
    reachedAt: { type: Date, required: true },
    leftAt: { type: Date, default: null }, // null = last point of the day so far
    minutes: { type: Number, default: 0 },
    kmFromPrevious: { type: Number, default: 0 },
    address: { type: String, default: null },
  },
  { timestamps: true },
);
locationVisitSchema.index({ company: 1, employee: 1, date: 1, no: 1 }, { unique: true });

module.exports = mongoose.model("LocationVisit", locationVisitSchema);
