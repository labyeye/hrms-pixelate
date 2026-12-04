const assert = require("assert");
const { tally } = require("../utils/headcount");
const users = [
  { _id: "s", company: "c", role: "super_admin" },
  { _id: "d", company: "c", role: "department_head" }, // has an employee record
  { _id: "h", company: "c", role: "hr_manager" }, // login only
  { _id: "x", company: "c", role: "employee", status: "inactive" },
];
const employees = [
  { _id: "e0", company: "c", user: "s", status: "active" }, // super admin: not counted
  { _id: "e1", company: "c", user: "d", status: "active" },
  { _id: "e2", company: "c", user: "z", status: "active" },
  { _id: "e3", company: "c", user: "x", status: "inactive" },
];
const r = tally(users, employees).get("c");
assert.strictEqual(r.count, 3);
assert.deepStrictEqual(r.employeeIds, ["e1", "e2"]);
console.log("headcount ok");
