const express = require("express");
const asyncHandler = require("express-async-handler");
const Attendance = require("../models/Attendance");
const Company = require("../models/Company");
const Department = require("../models/Department");
const Employee = require("../models/Employee");
const Holiday = require("../models/Holiday");
const Leave = require("../models/Leave");
const Payroll = require("../models/Payroll");
require("../models/Subscription");
const { createEmployee } = require("../controllers/employeeController");
const { mount, fail } = require("../utils/nestoConnect");

// Data for Nesto, and one change: adding an employee after the person presses Confirm in Nesto. Only the fields listed here leave NestHR: never salary of one person, bank, PAN,
// Aadhaar, PF, leave reasons, documents or face data.
const router = express.Router();
const HR = ["super_admin", "hr_manager"];
const TEAM = [...HR, "department_head"]; // same people who see everyone's attendance and leave in NestHR
const MAX_ROWS = 50;
const HALF_DAY_MS = 12 * 3600000;

mount(router, async (user, res) => {
  const company =
    user.company &&
    (await Company.findById(user.company)
      .select("name subscription")
      .populate("subscription", "status")
      .lean());
  if (!company) fail(res, 403, "This account has no company in NestHR.");
  // Same rule as the web app (ProtectedRoute in App.tsx).
  if (!["active", "pending_renewal"].includes(company.subscription?.status))
    fail(res, 403, "The NestHR plan of this company is not active.");
  return { name: user.name, role: user.role, company: company.name };
});

const only =
  (...roles) =>
  (req, res, next) => {
    if (!roles.includes(req.user.role))
      fail(res, 403, "Your role in NestHR does not allow this.");
    next();
  };
const text = (v) => (typeof v === "string" ? v.trim().slice(0, 80) : "");
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const fullName = (e) => `${e.firstName} ${e.lastName}`.trim();
const day = (d) =>
  d ? new Date(+new Date(d) + 5.5 * 3600000).toISOString().slice(0, 10) : null;

// Rows are stored at local or UTC midnight of the day: see getAttendance in attendanceController.js.
const around = (date) => {
  const mid = new Date(`${date}T00:00:00.000Z`).getTime();
  return { $gte: new Date(mid - HALF_DAY_MS), $lt: new Date(mid + HALF_DAY_MS) };
};

// Employees see themselves only. Returns null for people who may see the whole company.
async function ownId(user) {
  if (TEAM.includes(user.role)) return null;
  const me =
    (await Employee.findOne({ user: user._id, company: user.company }).select("_id").lean()) ||
    (await Employee.findOne({ email: user.email, company: user.company }).select("_id").lean());
  return me?._id || user._id; // no employee record: an id that matches nobody
}

router.get(
  "/attendance",
  asyncHandler(async (req, res) => {
    const date = text(req.query.date);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || isNaN(new Date(date)))
      fail(res, 400, "Date must be YYYY-MM-DD.");
    const self = await ownId(req.user);
    const people = await Employee.find({
      company: req.user.company,
      ...(self ? { _id: self } : { status: { $in: ["active", "on_leave"] } }),
    })
      .select("firstName lastName joinDate department")
      .populate("department", "name")
      .sort({ firstName: 1, lastName: 1 })
      .lean();
    const [rows, holiday] = await Promise.all([
      Attendance.find({ employee: { $in: people.map((p) => p._id) }, date: around(date) })
        .select("employee status approvalPending")
        .lean(),
      Holiday.findOne({ company: req.user.company, date: around(date), scope: "all", isActive: { $ne: false } })
        .select("name halfDay")
        .lean(),
    ]);
    // Out-of-office punches wait for HR: not absent until resolved (same as getDailySummary).
    const status = new Map();
    for (const r of rows) {
      const s = r.status === "absent" && r.approvalPending ? "pending_approval" : r.status;
      const id = String(r.employee);
      if (!status.has(id) || status.get(id) === "absent") status.set(id, s); // an old duplicate "absent" row never wins
    }
    const groups = {};
    for (const p of people) {
      if (p.joinDate && day(p.joinDate) > date) continue;
      const s = status.get(String(p._id)) || "no_check_in";
      (groups[s] ||= []).push({ name: fullName(p), department: p.department?.name || "" });
    }
    const counts = Object.fromEntries(Object.entries(groups).map(([k, v]) => [k, v.length]));
    const list = (k) => (groups[k] || []).slice(0, MAX_ROWS);
    res.json({
      success: true,
      data: {
        date,
        scope: self ? "self" : "company",
        holiday: holiday ? `${holiday.name}${holiday.halfDay ? " (half day)" : ""}` : null,
        counts,
        absent: list("absent"),
        on_leave: list("on_leave"),
        pending_approval: list("pending_approval"),
        no_check_in: list("no_check_in"),
        late: list("late"),
        half_day: list("half_day"),
      },
    });
  }),
);

router.get(
  "/employees",
  asyncHandler(async (req, res) => {
    const hr = HR.includes(req.user.role);
    const words = text(req.query.search).split(/\s+/).filter(Boolean).slice(0, 5);
    if (!words.length) fail(res, 400, "Search text is required.");
    const and = await Promise.all(
      words.map(async (w) => {
        const like = new RegExp(escapeRegex(w), "i");
        const departments = await Department.find({ company: req.user.company, name: like }).distinct("_id");
        return {
          $or: [
            { firstName: like },
            { lastName: like },
            { designation: like },
            ...(departments.length ? [{ department: { $in: departments } }] : []),
            ...(hr ? [{ employeeId: like }] : []),
          ],
        };
      }),
    );
    const filter = {
      company: req.user.company,
      $and: and,
      ...(hr ? {} : { status: { $in: ["active", "on_leave"] } }),
    };
    const [total, rows] = await Promise.all([
      Employee.countDocuments(filter),
      Employee.find(filter)
        .select("firstName lastName designation department employeeId status joinDate")
        .populate("department", "name")
        .sort({ firstName: 1, lastName: 1 })
        .limit(MAX_ROWS)
        .lean(),
    ]);
    res.json({
      success: true,
      data: {
        total,
        employees: rows.map((e) => ({
          name: fullName(e),
          designation: e.designation,
          department: e.department?.name || "",
          ...(hr && { employeeId: e.employeeId, status: e.status, joined: day(e.joinDate) }),
        })),
      },
    });
  }),
);

router.get(
  "/leaves",
  asyncHandler(async (req, res) => {
    const status = text(req.query.status);
    if (status && !["pending", "approved", "rejected", "cancelled"].includes(status))
      fail(res, 400, "Unknown leave status.");
    const self = await ownId(req.user);
    const filter = {
      company: req.user.company,
      ...(self && { employee: self }),
      ...(status && { status }),
    };
    const [total, rows] = await Promise.all([
      Leave.countDocuments(filter),
      Leave.find(filter)
        .select("employee leaveType startDate endDate days status")
        .populate("employee", "firstName lastName")
        .sort({ createdAt: -1 })
        .limit(MAX_ROWS)
        .lean(),
    ]);
    res.json({
      success: true,
      data: {
        scope: self ? "self" : "company",
        total,
        leaves: rows.map((l) => ({
          name: l.employee ? fullName(l.employee) : "Former employee",
          type: l.leaveType,
          from: day(l.startDate),
          to: day(l.endDate),
          days: l.days,
          status: l.status,
        })),
      },
    });
  }),
);

router.get(
  "/payroll-summary",
  only(...HR),
  asyncHandler(async (req, res) => {
    const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(text(req.query.month));
    if (!m) fail(res, 400, "Month must be YYYY-MM.");
    const sum = (f) => ({ $sum: `$${f}` });
    const [t] = await Payroll.aggregate([
      { $match: { company: req.user.company, year: +m[1], month: +m[2] } },
      {
        $group: {
          _id: null,
          employees: { $sum: 1 },
          paid: { $sum: { $cond: [{ $eq: ["$status", "paid"] }, 1, 0] } },
          gross: sum("grossSalary"),
          deductions: sum("totalDeductions"),
          net: sum("netSalary"),
        },
      },
    ]);
    const round = (n) => Math.round(n * 100) / 100;
    // One person's "total" would be that person's salary.
    const few = t && t.employees < 2;
    res.json({
      success: true,
      data: {
        month: m[0],
        saved: !!t,
        ...(t && { employees: t.employees, paid: t.paid, unpaid: t.employees - t.paid }),
        ...(t && !few && { gross: round(t.gross), deductions: round(t.deductions), net: round(t.net) }),
        ...(few && { note: "Totals are hidden because payroll is saved for one person only." }),
      },
    });
  }),
);

// Adding an employee: same roles as POST /api/employees, and only when the person allowed it on the Connect page.
const mayAdd = [
  only(...HR),
  (req, res, next) => {
    if (!req.nestoWrite)
      fail(res, 403, "Nesto may only read NestHR. In Nesto open Settings, disconnect NestHR and connect it again to allow adding employees.");
    next();
  },
];
const departmentsOf = (user) =>
  Department.find({ company: user.company, status: { $ne: "inactive" } }).select("name").sort({ name: 1 }).lean();

// Asked before the first question, so nobody types details that would be refused at the end.
router.get(
  "/employee-form",
  ...mayAdd,
  asyncHandler(async (req, res) => {
    const departments = await departmentsOf(req.user);
    res.json({ success: true, data: { departments: departments.map((d) => d.name) } });
  }),
);

const EMPLOYEE_FIELDS = ["firstName", "lastName", "email", "phone", "designation", "joinDate", "salary", "employmentType"];
router.post(
  "/employees",
  ...mayAdd,
  asyncHandler(async (req, res, next) => {
    const given = req.body || {};
    // Only these fields: no role, password, bank or ID numbers. New people always get the "employee" role.
    const body = {};
    for (const k of EMPLOYEE_FIELDS) {
      if (given[k] === undefined || given[k] === "") continue;
      if (!["string", "number"].includes(typeof given[k])) fail(res, 400, `${k} is not valid.`);
      body[k] = given[k];
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(body.joinDate) || isNaN(new Date(body.joinDate)))
      fail(res, 400, "Joining date must be YYYY-MM-DD.");
    if (given.department) {
      const name = text(given.department).toLowerCase();
      const found = (await departmentsOf(req.user)).find((d) => d.name.trim().toLowerCase() === name);
      if (!found) fail(res, 400, "This department is not in NestHR.");
      body.department = String(found._id);
    }
    req.body = body;
    // Nesto needs only the new employee ID, not the whole record.
    const send = res.json.bind(res);
    res.json = (out) => send(out?.success ? { success: true, data: { employeeId: out.data.employeeId } } : out);
    next();
  }),
  createEmployee, // the same checks, plan limit, login and audit log as the NestHR form
);

module.exports = router;
