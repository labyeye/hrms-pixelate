// Who counts as an "employee" in the CRM: everyone in the company except super admins. That is every active
// Employee record, plus active logins (department head, HR, ...) that were added without an Employee record.
const Company = require("../models/Company");
const User = require("../models/User");
const Employee = require("../models/Employee");
const Attendance = require("../models/Attendance");

// Pure, so it can be checked without a database. Returns Map companyId -> { count, employeeIds }.
const tally = (users, employees) => {
  const superIds = new Set(users.filter((u) => u.role === "super_admin").map((u) => String(u._id)));
  const linked = new Set(employees.map((e) => String(e.user)));
  const out = new Map();
  const row = (c) => out.get(String(c)) || out.set(String(c), { count: 0, employeeIds: [] }).get(String(c));
  for (const e of employees) {
    if (e.status !== "active" || superIds.has(String(e.user))) continue;
    const r = row(e.company);
    r.count++;
    r.employeeIds.push(e._id);
  }
  for (const u of users)
    if (u.role !== "super_admin" && u.status !== "inactive" && !linked.has(String(u._id))) row(u.company).count++;
  return out;
};

const headcount = async (companyIds) => {
  const q = { company: { $in: companyIds } };
  const [users, employees] = await Promise.all([
    User.find(q).select("company role status").lean(),
    Employee.find(q).select("company user status").lean(),
  ]);
  return tally(users, employees);
};

// Per company: how many employees marked attendance (check-in or check-out) since `since`.
const attendanceActivity = async (since) => {
  const inWindow = { $gte: since, $lte: new Date() };
  const companies = await Company.find().select("name email status createdBy").lean();
  const ids = companies.map((c) => c._id);
  const [heads, marks, admins] = await Promise.all([
    headcount(ids),
    Attendance.aggregate([
      // Up to now only: a wrongly dated punch in the future must not keep a company "active" for ever.
      { $match: { $or: [{ checkIn: inWindow }, { checkOut: inWindow }] } },
      { $project: { employee: 1, at: { $filter: { input: ["$checkIn", "$checkOut"], cond: { $and: [{ $ne: ["$$this", null] }, { $lte: ["$$this", inWindow.$lte] }] } } } } },
      { $group: { _id: "$employee", last: { $max: { $max: "$at" } } } },
    ]),
    User.find({ company: { $in: ids }, role: "super_admin" }).select("company name email lastLogin").lean(),
  ]);
  const lastBy = new Map(marks.map((m) => [String(m._id), m.last]));
  return companies
    .map((c) => {
      const h = heads.get(String(c._id)) || { count: 0, employeeIds: [] };
      const times = h.employeeIds.map((i) => lastBy.get(String(i))).filter(Boolean);
      const mine = admins.filter((a) => String(a.company) === String(c._id));
      const admin = mine.find((a) => String(a._id) === String(c.createdBy)) || mine[0];
      return {
        id: c._id,
        company: c.name,
        status: c.status,
        superAdmin: admin?.name,
        email: admin?.email || c.email,
        adminLastLogin: admin?.lastLogin,
        employees: h.count,
        marked: times.length,
        lastMarked: times.length ? new Date(Math.max(...times)) : null,
      };
    })
    .sort((a, b) => b.marked - a.marked || b.employees - a.employees);
};

module.exports = { tally, headcount, attendanceActivity };
