// Explains, and with --apply corrects, punched days saved with the old late / no-check-out rules.
//   node scripts/recheck-attendance.js --company "Company name" --from 2026-12-25 --to 2026-12-28 [--name pappu] [--apply]
// Without --apply nothing is written. Days HR settled by hand and days already pending are left alone.
// Run it for the current month only: the monthly late allowance is counted against today's month.
require("dotenv").config();
const mongoose = require("mongoose");
const arg = (n) => { const i = process.argv.indexOf(`--${n}`); return i < 0 ? "" : process.argv[i + 1]; };
const ist = (d) => (d ? new Date(d).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" }) : "none");

async function recheck({ company, from, to, name = "", apply }) {
  const Attendance = require("../models/Attendance");
  const Employee = require("../models/Employee");
  const { shiftStartMinutes, computeMinutesLate, resolveStatus, statusForCheckIn } = require("../controllers/attendanceController");
  const { processDate } = require("../jobs/attendanceAutoMark");
  const emps = await Employee.find({ company }).select("firstName lastName shift isCustomShift customShift company otEnabled");
  const byId = new Map(emps.filter((e) => `${e.firstName} ${e.lastName}`.toLowerCase().includes(name.toLowerCase())).map((e) => [String(e._id), e]));
  const out = [];
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += 86400000) {
    const rows = await Attendance.find({
      employee: { $in: [...byId.values()].map((e) => e._id) }, checkIn: { $ne: null },
      date: { $gte: new Date(t - 12 * 3600000), $lt: new Date(t + 12 * 3600000) },
    });
    for (const r of rows) {
      const emp = byId.get(String(r.employee));
      const start = await shiftStartMinutes(emp, company);
      const late = r.status === "present" && !r.statusLocked && (await resolveStatus(emp._id, r.checkIn, "present", company)) === "late";
      out.push({
        date: new Date(t).toISOString().slice(0, 10), name: `${emp.firstName} ${emp.lastName}`, in: ist(r.checkIn), out: ist(r.checkOut),
        status: r.status + (r.approvalPending ? " (pending)" : ""),
        shift: `${emp.isCustomShift ? "custom" : emp.shift ? "assigned" : "company settings"} ${start === null ? "NOT SET" : `${Math.floor(start / 60)}:${String(start % 60).padStart(2, "0")}`}`,
        minutesLate: await computeMinutesLate(emp._id, r.checkIn, company), overtime: !!emp.otEnabled,
        fix: [late && "late or pending", !r.checkOut && ["present", "late"].includes(r.status) && !r.approvalPending && !r.statusLocked && "no check-out rule"].filter(Boolean).join(" + "),
      });
      if (apply && late) await Attendance.updateOne({ _id: r._id }, { $set: await statusForCheckIn(emp._id, company, r.date, r.checkIn) });
    }
    // The no-check-out rule runs for the whole company, so not when only one name was asked for.
    if (apply && !name) await processDate(new Date(t), (Date.now() + 5.5 * 3600000 - t) / 60000, company, true);
  }
  return out;
}
module.exports = { recheck };

if (require.main === module)
  (async () => {
    const [from, to, apply] = [arg("from"), arg("to") || arg("from"), process.argv.includes("--apply")];
    if (!arg("company") || !/^\d{4}-\d\d-\d\d$/.test(from) || !/^\d{4}-\d\d-\d\d$/.test(to)) throw new Error("Use --company, --from and --to (YYYY-MM-DD)");
    await mongoose.connect(process.env.MONGO_URI);
    const found = await require("../models/Company").find({ name: arg("company") }).select("name");
    if (found.length !== 1) throw new Error(`${found.length} companies are named "${arg("company")}"`);
    console.table(await recheck({ company: found[0]._id, from, to, name: arg("name"), apply }));
    console.log(apply ? "Saved." : "Nothing was changed. Add --apply to save.");
  })().catch((e) => { console.error(e.message); process.exitCode = 1; }).finally(() => mongoose.disconnect());
