const assert = require("assert");
const { summarise, lastMonths } = require("../utils/featureUsage");
const end = Date.parse("2026-12-15T12:00:00+05:30");
const months = lastMonths(end);
assert.deepStrictEqual([months.length, months[0], months[11]], [12, "2026-01", "2026-12"]);
assert.strictEqual(lastMonths(Date.parse("2027-01-01T01:00:00+05:30"))[11], "2027-01"); // India time, not UTC
const at = (n, i = 11) => Array.from({ length: 12 }, (_, k) => (k === i ? n : 0));
const old = "2025-01-01";
const clients = ["proper", "few", "single", "parts", "idle"].map((id) => ({ id, createdAt: old }));
clients.push({ id: "new", createdAt: "2026-12-14T00:00:00+05:30" });
const counts = new Map([
  ["proper", { attendance: at(9), leave: at(1) }],
  ["few", { attendance: at(4), leave: at(1) }],
  ["single", { attendance: at(9) }],
  ["parts", { attendance: at(9), selfie: at(9) }], // selfie is still attendance
  ["new", { attendance: at(1), leave: at(1) }],
]);
const days = new Map([["proper", at(5)], ["few", at(4)], ["single", at(9)], ["parts", at(9)], ["new", at(1)]]);
const r = Object.fromEntries(summarise(clients, { months, counts, days }, end).map((c) => [c.id, c]));
assert.deepStrictEqual(Object.values(r).map((c) => c.status[11]), [3, 2, 2, 2, 1, 3]);
assert.deepStrictEqual([r.new.status[10], r.new.createdMonth, r.idle.createdMonth, r.idle.status[0]], [0, 11, -1, 1]);
console.log("feature usage ok");
