const assert = require("assert");
const { segments } = require("../utils/overview");
const end = Date.parse("2026-12-25T00:00:00Z");
const ago = (d) => new Date(end - d * 86400000);
const c = (id, plan, last, used, status, employees = 5) => ({ id, name: id, plan, employees, lastUsed: last == null ? null : ago(last), used, status });
const r = segments([
  c("quiet", "paid", 20, [3, 3], [3, 3]),
  c("never", "trial", null, [0, 0], [1, 1]),
  c("up", "free", 1, [2, 3], [2, 3]),
  c("one", "paid", 1, [1, 1], [2, 2]),
  c("happy", "paid", 0, [4, 0], [3, 1]), // first days of a month: last month still counts
  c("happyBig", "paid", 0, [4, 4], [3, 3], 50),
  c("middling", "paid", 1, [2, 2], [2, 2]),
  c("gone", "paid", 60, [0, 0], [1, 1]),
], end);
const ids = Object.fromEntries(Object.entries(r.lists).map(([k, v]) => [k, v.map((x) => x.id)]));
assert.deepStrictEqual(ids, { quiet: ["gone", "quiet"], notStarted: ["never"], upgrade: ["up"], oneFeature: ["one"], happy: ["happyBig", "happy"] });
assert.deepStrictEqual([r.companies, r.companiesActive, r.employees], [8, 6, 85]);
assert.deepStrictEqual(r.plans, { paid: 6, free: 1, trial: 1 });
assert.strictEqual(segments([], end).companies, 0);
console.log("overview ok");
