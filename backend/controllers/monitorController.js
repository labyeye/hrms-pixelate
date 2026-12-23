// Live Metrics page. Organisation endpoints are always limited to req.user.company; server-wide numbers sit behind
// `platformOnly` (user ids listed in PLATFORM_ADMIN_USER_IDS). Attendance numbers come from the statuses the attendance
// module already stored and from the main dashboard's own statsFor(); nothing is recalculated here.
const os = require("os");
const { execFile } = require("child_process");
const mongoose = require("mongoose");
const asyncHandler = require("express-async-handler");
const Employee = require("../models/Employee");
const User = require("../models/User");
const Attendance = require("../models/Attendance");
const AttendanceCorrectionRequest = require("../models/AttendanceCorrectionRequest");
const Leave = require("../models/Leave");
const Payroll = require("../models/Payroll");
const Session = require("../models/Session");
const AuditLog = require("../models/AuditLog");
const Company = require("../models/Company");
const Department = require("../models/Department");
const BiometricDevice = require("../models/BiometricDevice");
const BiometricLog = require("../models/BiometricLog");
const BiometricCommand = require("../models/BiometricCommand");
const DeviceActivityLog = require("../models/DeviceActivityLog");
const MonitorAlert = require("../models/MonitorAlert");
const MonitorConfig = require("../models/MonitorConfig");
const { statsFor, bustStats } = require("./dashboardController");
const { getCompanyFeatures } = require("../utils/planFeatures");
const stats = require("../utils/apiStats");
const realtime = require("../utils/realtime");
const svc = require("../services/monitorService");

const DAY = 86400000;
const HOUR = 3600000;
const TZ = "+05:30";
const oid = (v) => new mongoose.Types.ObjectId(String(v));
const istDay = (t = Date.now()) => new Date(+t + 5.5 * HOUR).toISOString().slice(0, 10);
const isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v || "") && !isNaN(new Date(v));
// Attendance and leave dates are stored at UTC midnight or IST midnight depending on the writer; this window catches both.
const dayWindow = (day) => ({ $gte: new Date(+new Date(`${day}T00:00:00Z`) - 12 * HOUR), $lt: new Date(+new Date(`${day}T00:00:00Z`) + 12 * HOUR) });
const nameOf = (e) => `${e?.firstName || ""} ${e?.lastName || ""}`.trim();
const pct = (a, b) => (b ? Math.round((a / b) * 100) : null);

// Short per-company cache so ten open dashboards cost the same as one; dropped the moment that company's data changes.
// ponytail: per process, like the main dashboard's.
const cache = new Map(); // company -> Map(key -> { at, value })
realtime.onChange((company) => {
  cache.delete(company);
  bustStats(company);
});
const cached = (company, key, make, ttl = 15000) => {
  const id = String(company);
  if (cache.size > 2000) cache.clear();
  if (!cache.has(id)) cache.set(id, new Map());
  const mine = cache.get(id);
  const hit = mine.get(key);
  if (hit && Date.now() - hit.at < ttl) return hit.value;
  if (mine.size > 50) mine.clear();
  const value = Promise.resolve(make()); // a Mongoose query runs again on every await; a promise does not
  mine.set(key, { at: Date.now(), value });
  value.catch(() => mine.delete(key));
  return value;
};
const send = (key, make) => asyncHandler(async (req, res) => {
  res.set("Cache-Control", "no-store");
  // `at` is when the numbers were read, not when this copy was served.
  res.json({ success: true, ...(await cached(req.user.company, key, async () => ({ at: new Date(), data: await make(req.user.company) }))) });
});

const people = (company) => cached(company, "people", () =>
  Employee.find({ company }).select("firstName lastName employeeId department avatar status user joinDate").populate("department", "name").lean(), 60000);
const deptOf = (e) => e?.department?.name || "No department";
const todayRows = (company) => cached(company, "todayRows", async () => {
  const emps = await people(company);
  return Attendance.find({ employee: { $in: emps.map((e) => e._id) }, date: dayWindow(istDay()) })
    .select("employee status checkIn checkOut earlyLeaving verifyMode").lean();
});
const PUNCHES = {
  face: "Face recognition", fingerprint: "Fingerprint", card: "Card", password: "Device PIN", manual: "Manual entry", auto: "Automatic", geo_camera: "Mobile app (selfie)",
};

// ── Access ──────────────────────────────────────────────────────────────────
const platformOnly = (req, res, next) =>
  realtime.isPlatformAdmin(req.user) ? next() : res.status(403).json({ success: false, message: "Platform administrators only" });
const access = asyncHandler(async (req, res) => {
  const f = await getCompanyFeatures(req.user.company);
  res.json({ success: true, data: { platform: realtime.isPlatformAdmin(req.user), security: !!f.auditLog, payroll: !!f.payroll } });
});

// ── 1. Overview ─────────────────────────────────────────────────────────────
const overview = send("overview", async (company) => {
  const [base, rows, emps] = await Promise.all([statsFor(company), todayRows(company), people(company)]);
  const s = base.data.stats;
  const users = await User.find({ company, status: { $ne: "inactive" } }).distinct("_id");
  const online = (await Session.distinct("userId", { userId: { $in: users }, lastActiveAt: { $gte: new Date(Date.now() - 10 * 60000) } })).length;
  const inNow = rows.filter((r) => r.checkIn && !r.checkOut).length;
  const hours = Array.from({ length: 24 }, (_, h) => ({ hour: h, in: 0, out: 0 }));
  const hourOf = (d) => new Date(+new Date(d) + 5.5 * HOUR).getUTCHours();
  for (const r of rows) {
    if (r.checkIn) hours[hourOf(r.checkIn)].in++;
    if (r.checkOut) hours[hourOf(r.checkOut)].out++;
  }
  const activeIds = new Set(emps.filter((e) => e.status === "active").map((e) => String(e._id)));
  const marked = rows.filter((r) => activeIds.has(String(r.employee))).length;
  const alerts = await MonitorAlert.countDocuments({ company, open: true });
  return {
    employees: { total: s.totalEmployees, active: s.activeEmployees, inactive: s.totalEmployees - s.activeEmployees, online, working: inNow, newThisMonth: s.newHires },
    today: {
      attended: s.todayAttended, present: s.todayPresent, late: s.todayLate, halfDay: s.todayHalfDay, absent: s.todayAbsent, onLeave: s.todayOnLeave,
      earlyDepartures: rows.filter((r) => r.earlyLeaving).length, checkedIn: inNow, rate: s.attendanceRate, notMarked: Math.max(0, activeIds.size - marked),
    },
    week: base.data.dailyStats, hours, openAlerts: alerts,
    // Whether the service this organisation depends on is up; the numbers behind it are platform-only.
    service: { backend: "operational", database: mongoose.connection.readyState === 1 ? "operational" : "down" },
  };
});

// ── 2. Employee activity ────────────────────────────────────────────────────
const KINDS = {
  "auth.login": "login", "auth.logout": "logout", employee_created: "employee_new", employee_terminated: "employee_status", exit_initiated: "employee_status", exit_updated: "employee_status",
  employee_updated: "profile", "profile.updated": "profile", "salary.revised": "profile", leave_approved: "leave_approved", leave_rejected: "leave_rejected", leave_cancelled: "leave_cancelled",
};
const kindOf = (action) => KINDS[action] || (action.startsWith("attendance.") ? "attendance_edit" : action.startsWith("payroll.") ? "payroll" : "admin");
const readable = (a) => a.replace(/[._]/g, " ").replace(/^./, (c) => c.toUpperCase());

async function buildActivity(company, day) {
  const emps = await people(company);
  const byId = new Map(emps.map((e) => [String(e._id), e]));
  const byUser = new Map(emps.filter((e) => e.user).map((e) => [String(e.user), e]));
  const range = { $gte: new Date(`${day}T00:00:00${TZ}`), $lte: new Date(`${day}T23:59:59.999${TZ}`) };
  const [rows, logs, leaves, fixes] = await Promise.all([
    Attendance.find({ employee: { $in: emps.map((e) => e._id) }, date: dayWindow(day), $or: [{ checkIn: { $ne: null } }, { checkOut: { $ne: null } }] }).select("employee checkIn checkOut status verifyMode").lean(),
    // Failed sign-ins and refused access belong to the Security tab.
    AuditLog.find({ company, createdAt: range, action: { $nin: ["auth.login_failed", "auth.locked", "security.forbidden"] } }).sort({ createdAt: -1 }).limit(2000).select("-ip").lean(),
    Leave.find({ company, createdAt: range }).select("employee leaveType days status createdAt").lean(),
    AttendanceCorrectionRequest.find({ company, $or: [{ createdAt: range }, { updatedAt: range }] }).select("employee type status createdAt updatedAt").lean(),
  ]);
  const out = [];
  const add = (id, kind, at, emp, more) => out.push({ id, kind, at, employee: emp ? String(emp._id) : null, name: nameOf(emp) || more.name || "Unknown", code: emp?.employeeId, department: emp ? deptOf(emp) : null, ...more });
  for (const r of rows) {
    const e = byId.get(String(r.employee));
    const source = PUNCHES[r.verifyMode] || r.verifyMode;
    if (r.checkIn) add(`${r._id}-in`, "check_in", r.checkIn, e, { source, status: r.status });
    if (r.checkOut) add(`${r._id}-out`, "check_out", r.checkOut, e, { source, status: r.status });
  }
  for (const l of leaves)
    add(`l-${l._id}`, "leave_applied", l.createdAt, byId.get(String(l.employee)), { status: l.status, detail: `${l.leaveType.replace(/_/g, " ")}, ${l.days} day${l.days === 1 ? "" : "s"}` });
  const within = (d) => d >= range.$gte && d <= range.$lte;
  for (const c of fixes) {
    const e = byId.get(String(c.employee));
    if (within(c.createdAt)) add(`c-${c._id}`, "correction", c.createdAt, e, { status: c.status, detail: c.type.replace(/_/g, " ") });
    if (c.status !== "pending" && within(c.updatedAt)) add(`cr-${c._id}`, "correction", c.updatedAt, e, { status: c.status, detail: `Request ${c.status}` });
  }
  for (const a of logs) {
    const d = a.details || {};
    const kind = kindOf(a.action);
    const actor = byUser.get(String(a.user));
    // Whom it is about: the employee record when there is one, otherwise whoever did it.
    const about = a.entity === "Employee" ? byId.get(String(a.entityId)) : ["login", "logout"].includes(kind) || a.action === "profile.updated" ? actor : null;
    add(String(a._id), kind, a.createdAt, about, {
      name: d.employeeName || d.name || a.userName || a.userEmail, by: a.userName, source: d.device || "Admin panel",
      status: a.action.endsWith("_failed") ? "failed" : "done", detail: ["login", "logout"].includes(kind) ? undefined : readable(a.action),
    });
  }
  return out.sort((x, y) => new Date(y.at) - new Date(x.at));
}
const activity = asyncHandler(async (req, res) => {
  const { company } = req.user;
  const q = req.query;
  const day = isDay(q.date) ? q.date : istDay();
  const all = await cached(company, `activity:${day}`, () => buildActivity(company, day));
  const text = String(q.q || "").trim().toLowerCase().slice(0, 80);
  const list = all.filter((e) =>
    (!q.kind || e.kind === q.kind) && (!q.department || e.department === q.department) && (!q.status || e.status === q.status) &&
    (!text || `${e.name} ${e.code || ""}`.toLowerCase().includes(text)));
  const page = Math.max(1, parseInt(q.page) || 1);
  const size = 30;
  const data = list.slice((page - 1) * size, page * size);
  // Photos can be large inline images, so each person's is sent once per page, not once per event.
  const avatars = {};
  const byId = new Map((await people(company)).map((e) => [String(e._id), e]));
  for (const e of data) if (e.employee && byId.get(e.employee)?.avatar) avatars[e.employee] = byId.get(e.employee).avatar;
  res.set("Cache-Control", "no-store");
  res.json({ success: true, at: new Date(), data, avatars, total: list.length, page, pages: Math.max(1, Math.ceil(list.length / size)), statuses: [...new Set(all.map((e) => e.status).filter(Boolean))].sort() });
});
const departments = send("departments", async (company) => (await Department.find({ company }).select("name").sort({ name: 1 }).lean()).map((d) => d.name));

// ── 3. Attendance ───────────────────────────────────────────────────────────
const attendance = send("attendance", async (company) => {
  const [base, rows, emps] = await Promise.all([statsFor(company), todayRows(company), people(company)]);
  const byId = new Map(emps.map((e) => [String(e._id), e]));
  const ids = emps.map((e) => e._id);
  const local = { date: "$date", timezone: TZ };
  const clock = (f) => ({ $add: [{ $multiply: [{ $hour: { date: f, timezone: TZ } }, 60] }, { $minute: { date: f, timezone: TZ } }] });
  const [daily, clocks, open] = await Promise.all([
    Attendance.aggregate([
      { $match: { employee: { $in: ids }, date: { $gte: new Date(Date.now() - 182 * DAY), $lt: new Date(Date.now() + DAY) }, status: { $in: ["present", "late", "half_day", "absent", "on_leave"] } } },
      { $group: { _id: { d: { $dateToString: { ...local, format: "%Y-%m-%d" } }, s: "$status" }, n: { $sum: 1 } } },
    ]),
    Attendance.aggregate([
      { $match: { employee: { $in: ids }, date: { $gte: new Date(Date.now() - 14 * DAY) }, checkIn: { $ne: null } } },
      { $project: { d: { $dateToString: { ...local, format: "%Y-%m-%d" } }, in: clock("$checkIn"), out: { $cond: [{ $gt: ["$checkOut", null] }, clock("$checkOut"), null] } } },
      { $group: { _id: "$d", first: { $min: "$in" }, avgIn: { $avg: "$in" }, last: { $max: "$out" }, avgOut: { $avg: "$out" } } },
      { $sort: { _id: 1 } },
    ]),
    Attendance.find({ employee: { $in: ids }, date: { $gte: new Date(Date.now() - 8 * DAY), $lt: dayWindow(istDay()).$gte }, checkIn: { $ne: null }, checkOut: null }).sort({ date: -1 }).select("employee date checkIn").limit(200).lean(),
  ]);
  const bucket = (keyOf) => {
    const m = new Map();
    for (const r of daily) {
      const k = keyOf(r._id.d);
      if (!m.has(k)) m.set(k, { key: k, present: 0, late: 0, half_day: 0, absent: 0, on_leave: 0 });
      m.get(k)[r._id.s] += r.n;
    }
    return [...m.values()].sort((a, b) => a.key.localeCompare(b.key));
  };
  const monday = (d) => { const t = new Date(`${d}T00:00:00Z`); return new Date(+t - ((t.getUTCDay() + 6) % 7) * DAY).toISOString().slice(0, 10); };
  const depts = new Map();
  for (const e of emps) if (e.status === "active") {
    const k = deptOf(e);
    if (!depts.has(k)) depts.set(k, { department: k, active: 0, attended: 0, late: 0, absent: 0, onLeave: 0 });
    depts.get(k).active++;
  }
  const methods = {};
  const person = (r) => { const e = byId.get(String(r.employee)); return { name: nameOf(e), code: e?.employeeId, department: deptOf(e) }; };
  for (const r of rows) {
    if (r.checkIn) methods[PUNCHES[r.verifyMode] || "Other"] = (methods[PUNCHES[r.verifyMode] || "Other"] || 0) + 1;
    const d = byId.get(String(r.employee))?.status === "active" && depts.get(deptOf(byId.get(String(r.employee))));
    if (!d) continue;
    if (["present", "late", "half_day"].includes(r.status)) d.attended++;
    if (r.status === "late") d.late++;
    if (r.status === "absent") d.absent++;
    if (r.status === "on_leave") d.onLeave++;
  }
  const punches = rows.flatMap((r) => [
    r.checkIn && { id: `${r._id}-in`, kind: "check_in", at: r.checkIn, source: PUNCHES[r.verifyMode], ...person(r) },
    r.checkOut && { id: `${r._id}-out`, kind: "check_out", at: r.checkOut, source: PUNCHES[r.verifyMode], ...person(r) },
  ].filter(Boolean)).sort((a, b) => b.at - a.at);
  const s = base.data.stats;
  return {
    today: {
      rate: s.attendanceRate, attended: s.todayAttended, present: s.todayPresent, absent: s.todayAbsent, late: s.todayLate, halfDay: s.todayHalfDay, onLeave: s.todayOnLeave,
      early: rows.filter((r) => r.earlyLeaving).length, checkedIn: rows.filter((r) => r.checkIn && !r.checkOut).length, checkedOut: rows.filter((r) => r.checkOut).length, incomplete: open.length,
    },
    methods: Object.entries(methods).map(([name, value]) => ({ name, value })),
    departments: [...depts.values()].map((d) => ({ ...d, rate: pct(d.attended, d.active) })).sort((a, b) => b.active - a.active),
    daily: bucket((d) => d).slice(-30), weekly: bucket(monday).slice(-12), monthly: bucket((d) => d.slice(0, 7)).slice(-6),
    clocks: clocks.map((c) => ({ day: c._id, first: c.first, avgIn: Math.round(c.avgIn), last: c.last, avgOut: c.avgOut == null ? null : Math.round(c.avgOut) })),
    incomplete: open.slice(0, 50).map((r) => ({ id: r._id, day: istDay(r.date), checkIn: r.checkIn, ...person(r) })),
    punches: punches.slice(0, 40),
    branches: null, // NestHR has no branch field on employees
  };
});

// ── 4. Devices ──────────────────────────────────────────────────────────────
const devices = send("devices", async (company) => {
  const [list, limits, org] = await Promise.all([
    BiometricDevice.find({ company }).select("name serialNumber location isActive lastSeenAt lastPunchAt syncError deviceMeta.model createdAt").populate("location", "name").lean(),
    svc.getThresholds(company),
    Company.findById(company).select("hikvisionAgentSeen hikvisionDevice.host").lean(),
  ]);
  const ids = list.map((d) => d._id);
  const serials = list.map((d) => d.serialNumber).filter(Boolean);
  const [logs, tablets, commands, recent] = await Promise.all([
    DeviceActivityLog.aggregate([
      { $match: { serialNumber: { $in: serials }, $or: [{ company: oid(company) }, { company: null }] } },
      { $group: { _id: "$serialNumber", events: { $sum: { $ifNull: ["$records", 0] } }, failed: { $sum: { $ifNull: ["$failed", 0] } }, errors: { $sum: { $cond: [{ $eq: ["$status", "error"] }, 1, 0] } } } },
    ]),
    BiometricLog.aggregate([
      { $match: { company: oid(company), device: { $in: ids }, createdAt: { $gte: new Date(Date.now() - 30 * DAY) } } },
      { $group: { _id: "$device", events: { $sum: 1 }, last: { $max: "$timestamp" } } },
    ]),
    BiometricCommand.aggregate([
      { $match: { company: oid(company), device: { $in: ids }, status: { $in: ["pending", "sent", "failed"] } } },
      { $group: { _id: { d: "$device", s: "$status" }, n: { $sum: 1 } } },
    ]),
    DeviceActivityLog.find({ serialNumber: { $in: serials }, $or: [{ company }, { company: null }], event: { $nin: ["command_poll"] } }).sort({ createdAt: -1 }).limit(25).select("serialNumber event status summary records createdAt").lean(),
  ]);
  const logBy = new Map(logs.map((l) => [l._id, l]));
  const tabBy = new Map(tablets.map((t) => [String(t._id), t]));
  const cmd = (d, ...s) => commands.filter((c) => String(c._id.d) === String(d) && s.includes(c._id.s)).reduce((n, c) => n + c.n, 0);
  const rows = list.map((d) => {
    const l = logBy.get(d.serialNumber) || {};
    const t = tabBy.get(String(d._id)) || {};
    const lastPunchAt = d.lastPunchAt || t.last || null;
    const adms = !!d.serialNumber;
    return {
      id: String(d._id), name: d.name, model: d.deviceMeta?.model || null, serial: d.serialNumber || null, location: d.location?.name || null,
      link: adms ? "ADMS push (eSSL / ZKTeco)" : "NestHR tablet or kiosk", active: d.isActive, lastSeenAt: d.lastSeenAt || null, lastPunchAt,
      events: adms ? l.events || 0 : t.events || 0, failed: adms ? l.failed || 0 : null, errors: l.errors || 0,
      commandsWaiting: adms ? cmd(d._id, "pending", "sent") : null, commandsFailed: adms ? cmd(d._id, "failed") : null,
      error: d.syncError?.at ? { at: d.syncError.at, message: d.syncError.message } : null,
      ...svc.deviceState({ ...d, lastPunchAt }, limits),
    };
  });
  if (org?.hikvisionDevice?.host || org?.hikvisionAgentSeen) {
    const seen = org.hikvisionAgentSeen;
    rows.push({
      id: "hikvision", name: "Hikvision site agent", model: "Hikvision terminal", serial: null, location: null, link: "Site agent", active: true, lastSeenAt: seen || null, lastPunchAt: null,
      events: null, failed: null, errors: 0, commandsWaiting: null, commandsFailed: null, error: null,
      connection: !seen ? "never" : Date.now() - seen < 2 * 60000 ? "online" : "offline", sync: "not_tracked",
    });
  }
  const n = (f) => rows.filter(f).length;
  const today = await todayRows(company);
  const by = (m) => today.filter((r) => r.checkIn && r.verifyMode === m).length;
  return {
    totals: {
      registered: rows.length, online: n((d) => d.connection === "online"), offline: n((d) => d.connection === "offline"),
      issues: n((d) => ["error", "stale"].includes(d.sync) || d.connection === "never"),
      lastSync: rows.map((d) => d.lastPunchAt).filter(Boolean).sort((a, b) => b - a)[0] || null,
      events: rows.reduce((s, d) => s + (d.events || 0), 0), failed: rows.reduce((s, d) => s + (d.failed || 0), 0), errors: rows.reduce((s, d) => s + d.errors, 0),
      face: by("face") + by("geo_camera"), fingerprint: by("fingerprint"),
      pending: null, // punches still inside a device are invisible to the server
    },
    devices: rows, recent: recent.map((r) => ({ id: r._id, serial: r.serialNumber, event: r.event, status: r.status, summary: r.summary, records: r.records, at: r.createdAt })), thresholds: limits,
  };
});

// ── 5. Leave ────────────────────────────────────────────────────────────────
const leave = send("leave", async (company) => {
  const c = oid(company);
  const now = new Date();
  const w = dayWindow(istDay());
  const yearStart = new Date(`${istDay().slice(0, 4)}-01-01T00:00:00${TZ}`);
  const months = Array.from({ length: 6 }, (_, i) => istDay(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 5 + i, 15)).slice(0, 7));
  const away = { $nin: ["wfh", "outdoor_duty"] }; // approved, but the person is working
  const covering = { status: "approved", leaveType: away, startDate: { $lt: w.$lt }, endDate: { $gte: w.$gte } };
  const pick = "employee leaveType days startDate endDate status createdAt";
  const emp = { path: "employee", select: "firstName lastName employeeId department", populate: { path: "department", select: "name" } };
  const [counts, onLeave, upcoming, types, depts, trend, speed, recent] = await Promise.all([
    Leave.aggregate([{ $match: { company: c, createdAt: { $gte: yearStart } } }, { $group: { _id: "$status", n: { $sum: 1 } } }]),
    Leave.find({ company, ...covering }).select(pick).populate(emp).limit(200).lean(),
    Leave.find({ company, status: "approved", leaveType: away, startDate: { $gte: w.$lt, $lt: new Date(Date.now() + 30 * DAY) } }).sort({ startDate: 1 }).select(pick).populate(emp).limit(50).lean(),
    Leave.aggregate([{ $match: { company: c, status: "approved", startDate: { $gte: yearStart } } }, { $group: { _id: "$leaveType", n: { $sum: 1 }, days: { $sum: "$days" } } }, { $sort: { days: -1 } }]),
    Leave.aggregate([
      { $match: { company: c, status: "approved", startDate: { $gte: yearStart } } },
      { $lookup: { from: "employees", localField: "employee", foreignField: "_id", as: "e", pipeline: [{ $project: { department: 1 } }] } },
      { $group: { _id: { $first: "$e.department" }, days: { $sum: "$days" }, n: { $sum: 1 } } },
      { $lookup: { from: "departments", localField: "_id", foreignField: "_id", as: "d", pipeline: [{ $project: { name: 1 } }] } },
      { $project: { _id: 0, name: { $ifNull: [{ $first: "$d.name" }, "No department"] }, days: 1, n: 1 } },
      { $sort: { days: -1 } },
    ]),
    Leave.aggregate([
      { $match: { company: c, createdAt: { $gte: new Date(`${months[0]}-01T00:00:00${TZ}`) } } },
      { $group: { _id: { m: { $dateToString: { date: "$createdAt", format: "%Y-%m", timezone: TZ } }, s: "$status" }, n: { $sum: 1 } } },
    ]),
    Leave.aggregate([{ $match: { company: c, status: "approved", approvedAt: { $gte: new Date(Date.now() - 180 * DAY) } } }, { $group: { _id: null, ms: { $avg: { $subtract: ["$approvedAt", "$createdAt"] } }, n: { $sum: 1 } } }]),
    Leave.find({ company }).sort({ updatedAt: -1 }).limit(20).select(`${pick} updatedAt`).populate(emp).lean(),
  ]);
  const view = (l) => ({ id: l._id, name: nameOf(l.employee), code: l.employee?.employeeId, department: deptOf(l.employee), type: l.leaveType, days: l.days, from: istDay(l.startDate), to: istDay(l.endDate), status: l.status, at: l.updatedAt || l.createdAt });
  const n = (s) => counts.find((x) => x._id === s)?.n || 0;
  return {
    // Anything still waiting counts, even if it was asked for last year.
    totals: { pending: await Leave.countDocuments({ company, status: "pending" }), approved: n("approved"), rejected: n("rejected"), onLeave: new Set(onLeave.map((l) => String(l.employee?._id))).size, upcoming: upcoming.length, avgApprovalHours: speed[0] ? Math.round((speed[0].ms / HOUR) * 10) / 10 : null },
    types: types.map((t) => ({ name: t._id.replace(/_/g, " "), days: t.days, n: t.n })), departments: depts,
    trend: months.map((m) => ({ month: m, ...Object.fromEntries(["approved", "rejected", "pending"].map((s) => [s, trend.find((t) => t._id.m === m && t._id.s === s)?.n || 0])) })),
    onLeave: onLeave.map(view), upcoming: upcoming.map(view), recent: recent.map(view),
  };
});

// ── 6. Payroll (role + plan checked in the route) ───────────────────────────
const payroll = send("payroll", async (company) => {
  const c = oid(company);
  const [y, m] = istDay().split("-").map(Number);
  // Salaries are normally run after the month ends, so the page shows the newest month that has a run.
  const last = await Payroll.findOne({ company, $or: [{ year: { $lt: y } }, { year: y, month: { $lte: m } }] }).sort({ year: -1, month: -1 }).select("month year").lean();
  const months = Array.from({ length: 12 }, (_, i) => { const d = new Date(Date.UTC(y, m - 12 + i, 1)); return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1 }; });
  const since = new Date(Date.now() - 180 * DAY);
  const [by, depts, trend, runs, firstRun, active] = await Promise.all([
    last ? Payroll.aggregate([{ $match: { company: c, month: last.month, year: last.year } }, { $group: { _id: "$status", n: { $sum: 1 }, net: { $sum: "$netSalary" } } }]) : [],
    last ? Payroll.aggregate([
      { $match: { company: c, month: last.month, year: last.year } },
      { $lookup: { from: "employees", localField: "employee", foreignField: "_id", as: "e", pipeline: [{ $project: { department: 1 } }] } },
      { $group: { _id: { $first: "$e.department" }, net: { $sum: "$netSalary" }, n: { $sum: 1 } } },
      { $lookup: { from: "departments", localField: "_id", foreignField: "_id", as: "d", pipeline: [{ $project: { name: 1 } }] } },
      { $project: { _id: 0, name: { $ifNull: [{ $first: "$d.name" }, "No department"] }, net: 1, n: 1 } },
      { $sort: { net: -1 } },
    ]) : [],
    Payroll.aggregate([{ $match: { company: c, $or: months } }, { $group: { _id: { month: "$month", year: "$year" }, net: { $sum: "$netSalary" }, n: { $sum: 1 } } }]),
    AuditLog.aggregate([{ $match: { company: c, createdAt: { $gte: since }, action: { $in: ["payroll.processed", "payroll.process_failed"] } } }, { $group: { _id: "$action", n: { $sum: 1 } } }]),
    AuditLog.find({ company, action: /^payroll\./ }).sort({ createdAt: -1 }).limit(15).select("action userName details.month details.year createdAt").lean(),
    Employee.countDocuments({ company, status: "active" }),
  ]);
  const st = (s) => by.find((b) => b._id === s) || { n: 0, net: 0 };
  const included = by.reduce((s, b) => s + b.n, 0);
  const run = (a) => runs.find((r) => r._id === a)?.n || 0;
  return {
    period: last ? { month: last.month, year: last.year } : null, included, active, net: by.reduce((s, b) => s + b.net, 0),
    draft: st("draft"), processed: st("processed"), paid: st("paid"), unpaid: { n: st("draft").n + st("processed").n, net: st("draft").net + st("processed").net }, missing: Math.max(0, active - included),
    state: !included ? "not_started" : st("paid").n === included ? "paid" : st("paid").n ? "partly_paid" : st("draft").n ? "draft" : "processed",
    runs: { ok: run("payroll.processed"), failed: run("payroll.process_failed") },
    departments: depts, trend: months.map((p) => ({ ...p, net: trend.find((t) => t._id.month === p.month && t._id.year === p.year)?.net || 0 })),
    recent: firstRun.map((r) => ({ id: r._id, action: r.action, by: r.userName, month: r.details?.month, year: r.details?.year, at: r.createdAt })),
  };
});

// ── 9. Security (plan checked in the route) ─────────────────────────────────
const security = send("security", async (company) => {
  const c = oid(company);
  const week = new Date(Date.now() - 7 * DAY);
  const users = await User.find({ company }).select("name email role").lean();
  const uBy = new Map(users.map((u) => [String(u._id), u]));
  const [groups, fails, multi, suspicious] = await Promise.all([
    AuditLog.aggregate([{ $match: { company: c, createdAt: { $gte: week } } }, { $group: { _id: "$action", n: { $sum: 1 }, today: { $sum: { $cond: [{ $gte: ["$createdAt", new Date(Date.now() - DAY)] }, 1, 0] } } } }]),
    AuditLog.aggregate([
      { $match: { company: c, createdAt: { $gte: week }, action: "auth.login_failed" } },
      { $group: { _id: "$user", n: { $sum: 1 }, last: { $max: "$createdAt" }, ips: { $addToSet: "$ip" }, email: { $first: "$userEmail" } } },
      { $sort: { n: -1 } }, { $limit: 20 },
    ]),
    Session.aggregate([
      { $match: { userId: { $in: users.map((u) => u._id) }, lastActiveAt: { $gte: new Date(Date.now() - DAY) } } },
      { $group: { _id: "$userId", n: { $sum: 1 }, devices: { $addToSet: "$deviceName" }, last: { $max: "$lastActiveAt" } } },
      { $match: { n: { $gt: 1 } } }, { $sort: { n: -1 } }, { $limit: 50 },
    ]),
    MonitorAlert.countDocuments({ company, type: "suspicious_login", createdAt: { $gte: week } }),
  ]);
  const sum = (f) => groups.filter((g) => f(g._id)).reduce((s, g) => ({ week: s.week + g.n, day: s.day + g.today }), { week: 0, day: 0 });
  return {
    totals: {
      failedLogins: sum((a) => a === "auth.login_failed"), lockouts: sum((a) => a === "auth.locked"), suspicious, forbidden: sum((a) => a === "security.forbidden"), multiSession: multi.length,
      admin: sum((a) => kindOf(a) === "admin" && !/^(auth|security|role)\./.test(a)), attendanceEdits: sum((a) => a.startsWith("attendance.")), payrollEdits: sum((a) => a.startsWith("payroll.")),
      employeeEdits: sum((a) => /^employee_|^salary\./.test(a)), roleChanges: sum((a) => a === "role.changed"),
    },
    failed: fails.map((f) => ({ id: String(f._id), name: uBy.get(String(f._id))?.name, email: f.email, n: f.n, last: f.last, addresses: f.ips.filter(Boolean).length })),
    sessions: multi.map((s) => ({ id: String(s._id), name: uBy.get(String(s._id))?.name, email: uBy.get(String(s._id))?.email, n: s.n, devices: s.devices, last: s.last })),
  };
});

// ── 10. Alerts ──────────────────────────────────────────────────────────────
// scope=platform is for platform administrators; everyone else only ever reaches their own company's alerts.
const scopeOf = (req, res) => {
  if ((req.query.scope || req.body?.scope) !== "platform") return req.user.company;
  if (realtime.isPlatformAdmin(req.user)) return null;
  res.status(403);
  throw new Error("Platform administrators only");
};
const alerts = asyncHandler(async (req, res) => {
  const company = scopeOf(req, res);
  const kind = company ? "company" : "platform";
  const f = { company, ...(req.query.status === "history" ? { open: false } : { open: true }) };
  const [data, open, thresholds] = await Promise.all([
    MonitorAlert.find(f).sort({ lastAt: -1 }).limit(100).lean(),
    MonitorAlert.aggregate([{ $match: { company: company ? oid(company) : null, open: true } }, { $group: { _id: "$severity", n: { $sum: 1 } } }]),
    svc.getThresholds(company),
  ]);
  res.json({ success: true, at: new Date(), data: { alerts: data.map(svc.alertView), open: Object.fromEntries(open.map((o) => [o._id, o.n])), thresholds, limits: svc.LIMITS[kind] } });
});
const CONDITIONS = ["device_offline", "device_not_syncing", "sync_failure", "suspicious_login", "high_error_rate", "high_cpu", "high_ram", "disk_full"];
const actOnAlert = asyncHandler(async (req, res) => {
  const company = scopeOf(req, res);
  const { id, action } = req.params;
  if (!mongoose.isValidObjectId(id) || !["acknowledge", "resolve"].includes(action)) {
    res.status(400);
    throw new Error("Invalid alert action");
  }
  const a = await MonitorAlert.findOne({ _id: id, company, open: true });
  if (!a) {
    res.status(404);
    throw new Error("Alert not found or already resolved");
  }
  const now = new Date();
  if (action === "acknowledge") Object.assign(a, { status: "acknowledged", acknowledgedBy: req.user.name, acknowledgedAt: now });
  else Object.assign(a, { status: "resolved", open: false, resolvedBy: req.user.name, resolvedAt: now, held: CONDITIONS.includes(a.type) });
  await a.save();
  realtime.changed(company || req.user.company, "alerts");
  res.json({ success: true, data: svc.alertView(a.toObject()) });
});
const saveThresholds = asyncHandler(async (req, res) => {
  const company = scopeOf(req, res);
  const kind = company ? "company" : "platform";
  const clean = {};
  for (const [k, [, min, max]] of Object.entries(svc.LIMITS[kind])) {
    const v = req.body?.thresholds?.[k];
    if (v === undefined) continue;
    if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max) {
      res.status(400);
      throw new Error(`${k} must be between ${min} and ${max}`);
    }
    clean[`thresholds.${k}`] = v;
  }
  if (Object.keys(clean).length) await MonitorConfig.updateOne({ scope: company ? String(company) : "platform" }, { $set: clean }, { upsert: true });
  realtime.changed(company || req.user.company, "alerts", "devices");
  res.json({ success: true, data: await svc.getThresholds(company) });
});

// ── 7 + 8. Platform: server, API and database ───────────────────────────────
const timed = new Map(); // name -> { at, value }: slow outside checks run at most once a minute
const slowCheck = async (name, fn) => {
  const hit = timed.get(name);
  if (hit && Date.now() - hit.at < 60000) return hit.value;
  const value = await fn().catch(() => null);
  timed.set(name, { at: Date.now(), value });
  return value;
};
const pm2 = () => new Promise((resolve) => {
  if (process.env.pm_id === undefined) return resolve(null);
  execFile("pm2", ["jlist"], { timeout: 5000, maxBuffer: 2e7 }, (err, out) => {
    try {
      // jlist also contains every app's environment, so only these fields leave this function.
      resolve(err ? null : JSON.parse(out.slice(out.indexOf("[{"))).map((p) => ({ name: p.name, status: p.pm2_env?.status, restarts: p.pm2_env?.restart_time, upSince: p.pm2_env?.pm_uptime, memoryMb: Math.round((p.monit?.memory || 0) / 1048576), cpu: p.monit?.cpu })));
    } catch {
      resolve(null);
    }
  });
});
const FRONTEND = () => process.env.MONITOR_FRONTEND_URL || "";
const frontend = async () => {
  if (!FRONTEND()) return null;
  const t = Date.now();
  try {
    const r = await fetch(FRONTEND(), { signal: AbortSignal.timeout(5000) });
    return { ok: r.ok, status: r.status, ms: Date.now() - t };
  } catch {
    return { ok: false, status: null, ms: null };
  }
};
let net = null; // previous reading, to turn counters into a rate
const network = () => {
  const now = svc.networkBytes();
  if (!now) return null;
  const at = Date.now();
  const rate = net && at > net.at ? { rxKbps: Math.round(((now.rx - net.rx) * 8) / (at - net.at)), txKbps: Math.round(((now.tx - net.tx) * 8) / (at - net.at)) } : { rxKbps: null, txKbps: null };
  net = { ...now, at };
  return rate;
};
const dbConnections = async () => {
  const s = await mongoose.connection.db.admin().command({ serverStatus: 1, repl: 0, metrics: 0, locks: 0 });
  return { current: s.connections.current, available: s.connections.available };
};
let platformHit = null;
const platform = asyncHandler(async (req, res) => {
  res.set("Cache-Control", "no-store");
  if (!platformHit || Date.now() - platformHit.at > 4000) {
    platformHit = { at: Date.now(), value: buildPlatform() };
    platformHit.value.catch(() => (platformHit = null));
  }
  res.json({ success: true, at: new Date(platformHit.at), data: await platformHit.value });
});
async function buildPlatform() {
  const { serverStats } = require("../utils/telemetry");
  const Minute = mongoose.models.UsageMinute;
  const [server, pm, front, conns, hours, limits, minutes] = await Promise.all([
    serverStats(), slowCheck("pm2", pm2), slowCheck("frontend", frontend), slowCheck("db", dbConnections),
    Minute ? Minute.aggregate([
      { $match: { minute: { $gte: new Date(Date.now() - DAY) } } },
      { $group: { _id: { $dateToString: { date: "$minute", format: "%Y-%m-%dT%H:00:00Z" } }, n: { $sum: "$n" }, c5: { $sum: "$c5" }, c4: { $sum: "$c4" }, ms: { $sum: "$ms" } } }, { $sort: { _id: 1 } },
    ]) : [],
    svc.getThresholds(null),
    Minute ? Minute.aggregate([{ $match: { minute: { $gte: new Date(Date.now() - HOUR) } } }, { $group: { _id: "$minute", n: { $sum: "$n" }, c5: { $sum: "$c5" }, ms: { $sum: "$ms" } } }, { $sort: { _id: 1 } }]) : [],
  ]);
  const hour = stats.api.summary(60);
  const five = stats.api.summary(5).all;
  const db = stats.db.summary(60);
  const errPct = (c) => (c.calls ? Math.round((c.c5 / c.calls) * 1000) / 10 : 0);
  const ramPct = Math.round((1 - server.memory.systemFreeMb / server.memory.systemTotalMb) * 100);
  const diskPct = server.disk ? Math.round((1 - server.disk.freeGb / server.disk.totalGb) * 100) : null;
  const up = mongoose.connection.readyState === 1;
  const waOn = !!(process.env.META_WA_TOKEN && process.env.META_WA_PHONE_ID);
  const wa = svc.wa;
  const top = (rows, by, n = 12) => [...rows].sort((a, b) => b[by] - a[by]).slice(0, n);
  return {
    services: [
      { name: "Backend API", state: five.calls >= 20 && errPct(five) >= limits.errorRatePct ? "degraded" : "operational", note: `${errPct(five)}% errors in the last 5 minutes` },
      { name: "MongoDB", state: !up ? "down" : db.all.failed ? "degraded" : "operational", note: up ? `${db.all.failed} failed commands in the last hour` : "Disconnected" },
      { name: "Live updates (Socket.IO)", state: realtime.connections() == null ? "down" : "operational", note: `${realtime.connections() ?? 0} connections` },
      { name: "Web app", state: !FRONTEND() ? "not_configured" : front?.ok ? "operational" : "down", note: !FRONTEND() ? "Set MONITOR_FRONTEND_URL" : front?.ms != null ? `HTTP ${front.status} in ${front.ms} ms` : "No answer" },
      { name: "WhatsApp", state: !waOn ? "not_configured" : wa.lastErrorAt && (!wa.lastOkAt || wa.lastErrorAt > wa.lastOkAt) ? "degraded" : "operational", note: !waOn ? "No Meta token on the server" : `${wa.sent} sent, ${wa.failed} failed since restart` },
      { name: "PM2", state: pm ? (pm.every((x) => x.status === "online") ? "operational" : "degraded") : "not_configured", note: pm ? `${pm.length} processes` : "Not running under PM2, or not readable" },
    ],
    server: { ...server, ramPct, diskPct, cpuCores: os.cpus().length }, network: network(), pm2: pm, sockets: realtime.connections(), limits,
    api: { rpm: Math.round((five.calls / 5) * 10) / 10, hour: hour.all, errorPct: errPct(hour.all), since: new Date(Math.max(stats.startedAt, Date.now() - HOUR)), status: Object.entries(hour.status).map(([code, n]) => ({ code, n })), busiest: top(hour.rows, "calls"), slowest: top(hour.rows.filter((r) => r.calls >= 3), "p95"), failing: top(hour.rows.filter((r) => r.c4 + r.c5), "c5") },
    db: { hour: db.all, connections: conns, busiest: top(db.rows, "calls"), slowest: top(db.rows.filter((r) => r.calls >= 3), "p95"), slow: stats.slow.slice(0, 20), slowMs: stats.SLOW_QUERY_MS, lastError: stats.lastDbError.at ? stats.lastDbError : null },
    minutes: minutes.map((x) => ({ at: x._id, requests: x.n, errors: x.c5, avgMs: x.n ? Math.round(x.ms / x.n) : 0 })),
    hours: hours.map((x) => ({ at: x._id, requests: x.n, errors: x.c5, clientErrors: x.c4, avgMs: x.n ? Math.round(x.ms / x.n) : 0 })),
  };
}

module.exports = { access, platformOnly, overview, activity, departments, attendance, devices, leave, payroll, security, alerts, actOnAlert, saveThresholds, platform, kindOf };
