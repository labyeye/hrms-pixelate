const assert = require("assert");
const { compute, planOf, place } = require("../utils/adoption");
const WEEK = 7 * 86400000;
const end = Date.UTC(2026, 11, 25);
const ago = (w) => new Date(end - w * WEEK);
const companies = [
  { id: "a", name: "A", createdAt: ago(20) },
  { id: "b", name: "B", createdAt: ago(0.5) },
];
const row = (user, company, week) => ({ user, company, week, last: ago(week + 0.5) });
const rows = [row("1", "a", 0), row("1", "a", 1), row("2", "a", 1), row("3", "b", 0), row("9", "deleted", 0)];
const r = compute({ companies, rows, end, trackedSince: ago(2.5) });
const [prev, now] = r.weeks.slice(-2);
assert.strictEqual(r.weeks.length, 12);
assert.deepStrictEqual([now.clients, now.wau, now.retention], [2, 2, 50]);
assert.deepStrictEqual([prev.clients, prev.wau, prev.retention], [1, 2, null]); // week before that is only half tracked
assert.strictEqual(r.weeks[0].wau, null);
assert.deepStrictEqual(r.customers.map((c) => [c.id, c.wau, c.prevWau, c.retention]), [["a", 1, 2, 50], ["b", 1, 0, null]]);
const one = compute({ companies, rows, end, trackedSince: ago(2.5), company: "b" });
assert.deepStrictEqual([one.weeks[11].clients, one.weeks[11].wau, one.customers.length], [1, 1, 2]);
assert.strictEqual(compute({ companies, rows: [], end }).weeks[11].wau, null);
assert.deepStrictEqual([{ amountPaid: 5, isTrial: true }, { isTrial: true }, {}, undefined].map(planOf), ["paid", "trial", "free", "free"]);
assert.strictEqual(place("  west  BENGAL "), "West Bengal");
console.log("adoption ok");
