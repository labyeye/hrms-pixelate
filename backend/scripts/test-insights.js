// node scripts/test-insights.js   (no database needed)
const assert = require("assert");
const { analyse, segmentOf } = require("../utils/usageInsights");

const MIN = 60000, DAY = 86400000;
const now = Date.parse("2026-12-24T12:00:00Z");
const ev = (user, daysAgo, min, type, path, more = {}) => ({ ts: new Date(now - daysAgo * DAY + min * MIN), platform: "web", type, path, userId: user, tenantId: "c1", tenantName: "Acme", ...more });

(async () => {
  const events = [
    ev("old", 40, 0, "page", "/x"), // seen 40 days ago only: lost, outside the window
    ev("a", 10, 0, "page", "/home"),
    ev("a", 1, 0, "page", "/home"),
    ev("a", 1, 2, "page", "/leave"), // 2 min on /home
    ev("a", 1, 3, "click", "/leave", { label: "Apply" }),
    ev("a", 1, 5, "action", undefined, { label: "POST /leaves", status: 201 }), // 3 min after opening /leave
    ev("a", 1, 6, "action", undefined, { label: "POST /leaves", status: 400 }),
    ev("a", 1, 7, "leave", "/leave"), // clock stops: /leave = 5 min
    ev("a", 1, 12, "resume", "/leave"),
    ev("a", 1, 13, "page", "/home"), // +1 min on /leave in a second visit
    ev("a", 1, 28, "page", "/leave"), // 15 min silence: idle, not counted, same session
    ev("a", 1, 90, "page", "/home"), // over 30 min: new session
    { ts: new Date(now), platform: "web", type: "page", path: "/login" }, // anonymous: ignored
  ].sort((x, y) => x.ts - y.ts);
  const r = await analyse(events, { now, windowMs: 7 * DAY });
  const screen = (p) => r.screens.find((s) => s.path === p);

  assert.strictEqual(screen("/home").totalSec, 120);
  assert.strictEqual(screen("/leave").totalSec, 360);
  assert.strictEqual(screen("/leave").views, 2);
  assert.deepStrictEqual(screen("/leave").clicks, [{ name: "Apply", count: 1 }]);
  assert.strictEqual(r.summary.sessions, 2);
  assert.strictEqual(r.summary.totalSec, 480);
  assert.strictEqual(r.summary.oneScreenPct, 50);
  assert.strictEqual(r.summary.users, 1);
  assert.strictEqual(r.summary.returningUsers, 1);
  assert.strictEqual(r.people[0].sessions, 2);
  const act = r.actions[0];
  assert.deepStrictEqual([act.count, act.failed, act.medianSec, act.screen], [2, 1, 180, "/leave"]);
  assert.strictEqual(r.retention.mau, 1);
  assert.strictEqual(r.retention.lostUsers, 1);
  assert.deepStrictEqual(r.retention.day7, { base: 2, back: 1, pct: 50 });
  const cohort = r.retention.users.find((c) => c.weeks.length === 2); // "a": first seen 10 days ago, back in week 1
  assert.deepStrictEqual(cohort.weeks.map((w) => w.n), [1, 1]);
  assert.strictEqual(cohort.weeks[1].partial, true);
  assert.strictEqual(r.companyUsage.get("c1").users, 1);
  assert.strictEqual((await analyse([], { now })).summary.sessions, 0);

  const seg = (lastSeenDays, adoptionPct = 0, employees = 10, ageDays = 100) => segmentOf({ lastSeenDays, adoptionPct, employees, ageDays });
  assert.deepStrictEqual([seg(null), seg(null, 0, 0, 3), seg(40), seg(9), seg(1, 80), seg(1, 10)], ["never used", "new", "lost", "cooling", "champion", "active"]);
  console.log("insights ok");
})().catch((e) => { console.error(e); process.exit(1); });
