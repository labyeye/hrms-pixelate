// node scripts/test-attendance-rules.js <local mongodb url>   (uses and drops its own throwaway database)
const assert = require("assert");
const mongoose = require("mongoose");
const url = process.argv[2] || "";
assert(/^mongodb:\/\/(127\.0\.0\.1|localhost)[:/]/.test(url), "local database only");
delete process.env.MONGO_URI;
const M = (n) => require(`../models/${n}`);
const { statusForCheckIn, updateAttendance } = require("../controllers/attendanceController");
const { resolveLateApproval } = require("../controllers/lateApprovalController");
const { processDate } = require("../jobs/attendanceAutoMark");
const { recheck } = require("./recheck-attendance");

const DAY = "2026-12-24"; // a Thursday
const utc = new Date(`${DAY}T00:00:00Z`); // device rows
const local = new Date(`${DAY}T00:00:00+05:30`); // app, kiosk and manual rows
const at = (t) => new Date(`${DAY}T${t}:00+05:30`);
const call = (fn, req) => new Promise((ok, no) => { const res = { status() { return res; }, json: ok }; fn({ headers: {}, get: () => "", ...req }, res, no); });

(async () => {
  await mongoose.connect(url, { dbName: `test_attendance_${Date.now()}` });
  const [Attendance, Employee, Shift, Rule, Late] = ["Attendance", "Employee", "Shift", "DeductionRule", "LateApproval"].map(M);
  const company = new mongoose.Types.ObjectId();
  const hr = { _id: new mongoose.Types.ObjectId(), company, role: "hr_manager", name: "HR" };
  await Rule.create({ company, shiftStartHour: 9, shiftStartMinute: 30, lateAllowance: { mode: "bulk", bulkCount: 1 } });
  const shift = await Shift.create({ company, name: "Day", startTime: "10:00", endTime: "18:00" });
  let n = 0;
  const emp = async (extra) => {
    const _id = new mongoose.Types.ObjectId();
    await Employee.collection.insertOne({ _id, company, firstName: `E${++n}`, lastName: "Test", employeeId: `E${n}`, status: "active", ...extra });
    return _id;
  };
  const row = (employee, date, x) => Attendance.create({ employee, date, status: "present", ...x });
  const get = (employee) => Attendance.findOne({ employee, checkIn: { $ne: null } }).lean();
  const custom = { isCustomShift: true, customShift: { startTime: "09:30", endTime: "18:30" } };

  // Late: custom shift, assigned shift, company settings
  const [a, b, c] = [await emp(custom), await emp({ shift: shift._id }), await emp({})];
  assert.deepStrictEqual(await statusForCheckIn(a, company, utc, at("10:34")), { status: "late", approvalPending: false }); // first late is allowed
  assert.deepStrictEqual(await statusForCheckIn(a, company, utc, at("10:34")), { status: "late", approvalPending: true }); // allowance used up
  await statusForCheckIn(a, company, utc, at("10:34"));
  assert.strictEqual(await Late.countDocuments({ employee: a }), 1); // not queued twice
  assert.strictEqual((await statusForCheckIn(b, company, utc, at("10:10"))).status, "present"); // within 15 minutes
  assert.deepStrictEqual(await statusForCheckIn(b, company, utc, at("12:30")), { status: "late", approvalPending: true }); // over the limit, allowance or not
  assert.strictEqual((await statusForCheckIn(c, company, utc, at("10:34"))).status, "late");

  // No check-out
  const e = {};
  for (const k of ["device", "app", "noShift", "ot", "manual", "locked", "none", "back"]) e[k] = await emp(k === "noShift" ? {} : k === "ot" ? { ...custom, otEnabled: true } : custom);
  const night = await emp({ isCustomShift: true, customShift: { startTime: "21:00", endTime: "06:00" } });
  await row(e.device, utc, { checkIn: at("09:30") });
  await row(e.app, local, { checkIn: at("09:30") });
  await row(e.noShift, local, { checkIn: at("09:30") });
  await row(e.ot, local, { checkIn: at("09:30") });
  await row(e.manual, local, {}); // HR marked present, no times
  await row(e.locked, local, { checkIn: at("09:30"), statusLocked: true });
  await row(e.back, local, { checkIn: at("09:30") });
  await row(night, local, { checkIn: at("21:00") });
  await row(a, utc, { checkIn: at("10:34"), status: "late", approvalPending: true });
  const run = (h) => processDate(utc, h * 60, company);
  await run(19); // before the cut-off
  assert.strictEqual((await get(e.app)).status, "present");
  await run(23);
  for (const k of ["device", "app", "noShift"]) assert.strictEqual((await get(e[k])).status, "half_day", k);
  assert.strictEqual((await get(e.ot)).status, "present"); // may still be working
  assert.strictEqual((await get(night)).status, "present");
  assert.strictEqual((await get(e.locked)).status, "present");
  assert.strictEqual((await get(a)).status, "late"); // waits for HR
  assert.deepStrictEqual((await Attendance.find({ employee: e.manual })).map((r) => r.status), ["present"]);
  assert.strictEqual((await Attendance.findOne({ employee: e.none })).status, "absent");
  assert.strictEqual(await Attendance.countDocuments({ employee: c }), 0); // no shift: never absent
  await Attendance.updateOne({ employee: e.back }, { checkOut: at("21:00") }); // left late, after the job ran
  await run(24 + 8);
  assert.deepStrictEqual([(await get(e.back)).status, (await get(e.back)).notes], ["present", ""]);
  assert.strictEqual((await get(e.ot)).status, "half_day");
  assert.strictEqual((await get(night)).status, "half_day");

  // HR settles pending days: from the queue, and by editing the attendance
  await call(resolveLateApproval, { user: hr, params: { id: (await Late.findOne({ employee: a }))._id }, body: { resolvedStatus: "present" } });
  await run(24 + 9);
  assert.deepStrictEqual([(await get(a)).status, (await get(a)).approvalPending], ["present", false]);
  const r = await Attendance.findOneAndUpdate({ employee: b }, { checkIn: at("12:30"), status: "late", approvalPending: true });
  await call(updateAttendance, { user: hr, params: { id: r._id }, body: { status: "present" } });
  await run(24 + 9);
  assert.deepStrictEqual([(await get(b)).status, (await get(b)).approvalPending], ["present", false]);
  assert.strictEqual(await Late.countDocuments({ employee: b, status: "pending" }), 0);

  // The row from the bug report: present, 10:34, no check-out
  const p = await emp(custom);
  await row(p, utc, { checkIn: at("10:34"), verifyMode: "fingerprint" });
  const dry = (await recheck({ company, from: DAY, to: DAY })).find((x) => x.name.startsWith(`E${n} `));
  assert.strictEqual(dry.fix, "late or pending + no check-out rule");
  assert.strictEqual((await get(p)).status, "present");
  await recheck({ company, from: DAY, to: DAY, apply: true });
  assert.strictEqual((await get(p)).status, "half_day");

  // The real device route: finger punch, custom shift; and a check-out here for a check-in made in the app
  const [f, g] = [await emp({ ...custom, biometricUserId: "71" }), await emp({ ...custom, biometricUserId: "72" })];
  await M("BiometricDevice").collection.insertOne({ company, serialNumber: "SN1", name: "Gate", isActive: true });
  await row(g, local, { checkIn: at("09:30") });
  const server = require("express")().use("/iclock", require("../routes/admsRoutes")).listen(0);
  await new Promise((ok) => server.once("listening", ok));
  await fetch(`http://127.0.0.1:${server.address().port}/iclock/cdata?SN=SN1&table=ATTLOG&Stamp=1`, {
    method: "POST", headers: { "Content-Type": "text/plain" }, body: `71\t${DAY} 13:00:00\t0\t1\n72\t${DAY} 18:30:00\t1\t1\n`,
  });
  for (let i = 0; i < 40 && !((await get(f)) && (await get(g)).checkOut); i++) await new Promise((ok) => setTimeout(ok, 100));
  server.close();
  assert.deepStrictEqual([(await get(f)).status, (await get(f)).approvalPending], ["late", true]);
  assert(await Late.exists({ employee: f, status: "pending", minutesLate: 210 }));
  assert.deepStrictEqual([await Attendance.countDocuments({ employee: g }), (await get(g)).workHours], [1, 9]);
  console.log("attendance rules ok");
})().catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(async () => { if (mongoose.connection.db) await mongoose.connection.dropDatabase(); await mongoose.disconnect(); });
