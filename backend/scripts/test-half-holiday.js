// node scripts/test-half-holiday.js <local mongodb url>   (uses and drops its own throwaway database)
process.env.TZ = "Asia/Kolkata"; // the server runs in IST
const assert = require("assert");
const mongoose = require("mongoose");
const url = process.argv[2] || "";
assert(/^mongodb:\/\/(127\.0\.0\.1|localhost)[:/]/.test(url), "local database only");
delete process.env.MONGO_URI;
const M = (n) => require(`../models/${n}`);
const { createHoliday, updateHoliday, deleteHoliday } = require("../controllers/holidayController");
const { statusForCheckIn, updateAttendance, bulkUpdateAttendance } = require("../controllers/attendanceController");
const payroll = require("../controllers/payrollController");
const { processDate } = require("../jobs/attendanceAutoMark");
const { workWindow } = require("../utils/halfHoliday");

const now = new Date(Date.now() + 5.5 * 3600000);
const [Y, MO] = [now.getUTCFullYear(), now.getUTCMonth() + 1]; // the late allowance is kept for the current month
let dd = 10;
while (new Date(Date.UTC(Y, MO - 1, dd)).getUTCDay() === 0) dd++;
const DAY = `${Y}-${String(MO).padStart(2, "0")}-${dd}`;
const utc = new Date(`${DAY}T00:00:00Z`), local = new Date(`${DAY}T00:00:00+05:30`);
const at = (t) => new Date(`${DAY}T${t}:00+05:30`);
const call = (fn, req) => new Promise((ok, no) => { const res = { status() { return res; }, json: ok }; fn({ headers: {}, get: () => "", query: {}, ...req }, res, no); });

(async () => {
  // 10:00-18:00, night 22:00-06:00, and a time outside the shift
  assert.deepStrictEqual(workWindow(600, 1080, { halfDay: "second_half" }), { start: 600, end: 840 });
  assert.deepStrictEqual(workWindow(600, 1080, { halfDay: "first_half", halfDayTime: "14:30" }), { start: 870, end: 1080 });
  assert.deepStrictEqual(workWindow(1320, 360, { halfDay: "second_half" }), { start: 1320, end: 1560 });
  assert.deepStrictEqual(workWindow(600, 1080, { halfDay: "second_half", halfDayTime: "20:00" }), { start: 600, end: 840 });

  await mongoose.connect(url, { dbName: `test_half_${Date.now()}` });
  const [Attendance, Employee, Shift, Rule, Late, Balance, Holiday] = ["Attendance", "Employee", "Shift", "DeductionRule", "LateApproval", "AttendanceBalance", "Holiday"].map(M);
  const company = new mongoose.Types.ObjectId();
  const user = { _id: new mongoose.Types.ObjectId(), company, role: "hr_manager", name: "HR" };
  await Rule.create({ company, shiftStartHour: 10, shiftEndHour: 18, lateAllowance: { mode: "bulk", bulkCount: 1 } });
  const shift = await Shift.create({ company, name: "Day", startTime: "10:00", endTime: "18:00" });
  const [deptA, deptB] = [new mongoose.Types.ObjectId(), new mongoose.Types.ObjectId()];
  let n = 0;
  const emp = async (extra = {}) => {
    const _id = new mongoose.Types.ObjectId();
    await Employee.collection.insertOne({ _id, company, firstName: `E${++n}`, lastName: "T", employeeId: `E${n}`, status: "active", shift: shift._id, salary: 26000, workDaysPerWeek: 7, department: deptA, ...extra });
    return _id;
  };
  const row = (employee, x, date = local) => Attendance.create({ employee, date, status: "present", ...x });
  const get = (employee) => Attendance.findOne({ employee }).lean();
  const post = (body) => call(createHoliday, { user, body: { name: "Eve", date: DAY, type: "national", ...body } });
  const days = new Date(Y, MO, 0).getDate(), rate = 26000 / days;
  // pay of one person whose only row is this day, in days of salary
  const paid = async (id) => {
    const r = await call(payroll.previewPayroll, { user, body: { month: MO, year: Y, employeeIds: [String(id)] }, query: { month: MO, year: Y, employeeIds: String(id) } });
    const list = Array.isArray(r.data) ? r.data : r.data.previews || r.data.payrolls;
    return +(list.find((p) => String(p.employee._id) === String(id)).netSalary / rate).toFixed(3);
  };

  await assert.rejects(post({ halfDay: "second_half", halfDayTime: "25:00" }), /HH:MM/);

  // Second half off, decided after some people had already left early
  const [full, left, absent, half, unpaid, locked, other] = [await emp(), await emp(), await emp(), await emp(), await emp(), await emp(), await emp({ department: deptB })];
  await row(full, { checkIn: at("10:00"), checkOut: at("14:00"), earlyLeaving: true });
  await row(left, { checkIn: at("10:00"), checkOut: at("12:00"), earlyLeaving: true });
  await row(half, { status: "half_day" });
  await row(unpaid, { status: "on_leave", leaveDeductSalary: true });
  await row(other, { checkIn: at("10:00"), checkOut: at("14:00"), earlyLeaving: true });
  assert.strictEqual(await paid(full), 0.5); // the problem today
  const { data: h, attendanceMarked } = await post({ halfDay: "second_half", scope: "departments", departments: [] }).catch(() => ({ data: null }));
  assert(!h && attendanceMarked === undefined); // no department chosen
  const second = (await post({ halfDay: "second_half", scope: "employees", employees: [full, left, absent, half, unpaid, locked] })).data;
  assert.strictEqual(second.halfDay, "second_half");
  assert.strictEqual(await Attendance.countDocuments({ status: "holiday" }), 0);
  assert.deepStrictEqual([(await get(full)).earlyLeaving, (await get(left)).earlyLeaving, (await get(other)).earlyLeaving], [false, true, true]);
  await processDate(utc, 23 * 60, company);
  assert.strictEqual((await get(absent)).status, "absent"); // still a working day
  assert.deepStrictEqual([await paid(full), await paid(left), await paid(absent), await paid(half), await paid(unpaid), await paid(other)], [1, 0.75, 0.5, 0.75, 0.5, 0.5]);
  // the payroll that is saved says the same as the preview
  await call(payroll.processPayroll, { user, body: { month: MO, year: Y, employeeIds: [full, left, absent, half, unpaid].map(String) } });
  const saved = await M("Payroll").find({ company }).lean();
  const net = (id) => +(saved.find((p) => String(p.employee) === String(id)).netSalary / rate).toFixed(3);
  assert.deepStrictEqual([full, left, absent, half, unpaid].map(net), [1, 0.75, 0.5, 0.75, 0.5]);
  // HR can edit the day (a full holiday blocks that)
  assert.strictEqual((await call(bulkUpdateAttendance, { user, body: { date: DAY, employees: [String(absent)], status: "present", checkIn: "10:00", checkOut: "14:00" } })).updated, 1);
  assert.deepStrictEqual([(await get(absent)).status, (await get(absent)).earlyLeaving], ["present", false]);
  await call(updateAttendance, { user, params: { id: (await get(absent))._id }, body: { checkOut: at("12:00") } });
  assert.strictEqual((await get(absent)).earlyLeaving, true);
  // an edit from an older app, without the new field, keeps the half day
  await call(updateHoliday, { user, params: { id: second._id }, body: { name: "Eve 2" } });
  assert.strictEqual((await Holiday.findById(second._id)).halfDay, "second_half");
  await call(deleteHoliday, { user, params: { id: second._id } });
  assert.strictEqual((await get(full)).earlyLeaving, true);

  // First half off: late is counted from the middle of the shift, also for punches made before HR added it
  const [a, b, c] = [await emp(), await emp(), await emp()];
  for (const id of [a, b]) await row(id, { checkIn: at("13:55"), ...(await statusForCheckIn(id, company, local, at("13:55"))) });
  await row(c, { checkIn: at("10:20"), checkOut: at("18:00"), ...(await statusForCheckIn(c, company, local, at("10:20"))) });
  assert.deepStrictEqual([(await get(a)).status, (await get(a)).approvalPending, (await get(c)).status, (await get(c)).approvalPending], ["late", true, "late", false]);
  const first = (await post({ halfDay: "first_half" })).data;
  for (const id of [a, b, c]) assert.deepStrictEqual([(await get(id)).status, (await get(id)).approvalPending], ["present", false]);
  assert.strictEqual(await Late.countDocuments({ status: "pending" }), 0);
  assert.strictEqual((await Balance.findOne({ employee: c })).lateUsed, 0); // allowance given back
  assert.strictEqual((await statusForCheckIn(a, company, utc, at("14:10"))).status, "present"); // 15 minutes of grace
  assert.strictEqual((await statusForCheckIn(a, company, utc, at("14:30"))).status, "late");
  await Attendance.updateOne({ employee: a }, { checkOut: at("18:00") });
  assert.strictEqual(await paid(a), 1);
  // own time: 15:00
  await call(updateHoliday, { user, params: { id: first._id }, body: { halfDay: "first_half", halfDayTime: "15:00" } });
  assert.strictEqual((await statusForCheckIn(b, company, utc, at("15:10"))).status, "present");
  // changed to a full day: nobody with a punch is touched, the rest become holiday
  const fresh = await emp();
  await call(updateHoliday, { user, params: { id: first._id }, body: { halfDay: "" } });
  assert.deepStrictEqual([(await get(fresh)).status, (await get(a)).status], ["holiday", "late"]);
  console.log("full-day holiday pays", await paid(fresh), "day");
  await call(updateHoliday, { user, params: { id: first._id }, body: { halfDay: "second_half" } });
  assert.strictEqual(await get(fresh), null);
  console.log("half holiday ok");
})().catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(async () => { if (mongoose.connection.db) await mongoose.connection.dropDatabase(); await mongoose.disconnect(); });
