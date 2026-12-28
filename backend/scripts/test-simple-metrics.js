// node scripts/test-simple-metrics.js                      pure checks, no database
// node scripts/test-simple-metrics.js <local mongodb url>  also runs the real queries on an EMPTY throwaway database
const assert = require("assert");
const mongoose = require("mongoose");
const m = require("../utils/simpleMetrics");

const DAY = 86400000;
const now = Date.parse("2026-12-24T04:30:00Z"); // 10:00 IST

const p = m.periodOf(7, now);
assert.deepStrictEqual([p.days[0], p.days[6]], ["2026-12-18", "2026-12-24"]);
assert.strictEqual(new Date(p.from).toISOString(), "2026-12-17T18:30:00.000Z"); // midnight IST
assert.strictEqual(new Date(p.prevTo).toISOString(), "2026-12-17T04:30:00.000Z"); // same time of day, a week ago
assert.strictEqual(m.periodOf(7, Date.parse("2026-12-23T19:00:00Z")).days[6], "2026-12-24"); // 00:30 IST is already the next day

assert.deepStrictEqual(["/", "Home", "/employees/:id", "Employees", "/live-tracking", "LiveTracking", "MainTabs", "/login"].map(m.pageName),
  ["Dashboard", "Dashboard", "Employees", "Employees", "Live Tracking", "Live Tracking", null, null]);

const row = (d, u, path, n) => ({ d, u, p: path, n, last: new Date(d), tenantId: "c1", company: "Acme", name: u });
const r = m.usage([
  row("2026-12-12", "a", "/", 5), // previous week
  row("2026-12-23", "a", "/", 1), row("2026-12-23", "a", "Home", 2), row("2026-12-24", "a", "/leave", 1),
  row("2026-12-24", "b", "/leave", 3),
], new Map([["a", "2026-12-12"], ["b", "2026-12-24"]]), p.days);
const page = (n) => r.pages.find((x) => x.name === n);
assert.deepStrictEqual([page("Leave").users, page("Leave").opens, page("Leave").daily[6]], [2, 4, 2]);
assert.deepStrictEqual([page("Dashboard").users, page("Dashboard").daily[5]], [1, 1]); // web + app merged, one person
assert.deepStrictEqual([r.cards.users.value, r.cards.users.prev, r.cards.fresh.value, r.cards.fresh.prev, r.cards.returning.value], [2, 1, 1, 1, 1]);
assert.deepStrictEqual(r.people.find((x) => x.id === "a").daily.slice(5), [1, 1]);

const s = m.summarise([{ d: "2026-12-12", n: 4, who: "x", c: "1" }, { d: "2026-12-24", n: 2, who: "y", c: "1" }], p.days);
assert.deepStrictEqual([s.count, s.prev, s.people, s.daily[6]], [2, 4, 1, 2]);
console.log("simple metrics ok");

async function withDb(url) {
  assert(/^mongodb:\/\/(127\.0\.0\.1|localhost)[:/]/.test(url), "local database only");
  await mongoose.connect(url, { autoIndex: false }); // the bare documents below would trip unique indexes
  require("../utils/telemetry")("X");
  const [Event, Company, User, Employee, Attendance, Session, Ledger, Daily] = ["UsageEvent", "Company", "User", "Employee", "Attendance", "Session", "CreditLedger", "WhatsAppDaily"]
    .map((n) => mongoose.models[n] || require(`../models/${n}`));
  assert.strictEqual(await User.estimatedDocumentCount(), 0, "database is not empty");
  const oid = () => new mongoose.Types.ObjectId();
  const raw = (M, docs) => M.collection.insertMany(docs); // skips validation: only the fields the queries read
  const [c1, c2, u1, u2] = [oid(), oid(), oid(), oid()];
  const e = Array.from({ length: 7 }, oid);
  const t = new Date();
  await raw(Company, [{ _id: c1, name: "Acme" }, { _id: c2, name: "Beta" }]);
  await raw(User, [{ _id: u1, name: "Asha", role: "employee", company: c1 }, { _id: u2, name: "Ravi", role: "employee", company: c2 }]);
  await raw(Employee, e.map((_id, i) => ({ _id, company: i < 6 ? c1 : c2 })));
  const hr = oid();
  await raw(Attendance, [
    { verifyMode: "geo_camera", checkInLocation: { distanceMeters: 12 }, markedBy: hr, checkInSelfie: "x" },
    { verifyMode: "geo_camera", checkInLocation: { distanceMeters: null }, markedBy: hr, checkInSelfie: "x" },
    { verifyMode: "fingerprint" },
    { verifyMode: "face", checkInSelfie: "x", markedBy: hr },
    { verifyMode: "manual", markedBy: null },
    { verifyMode: "manual", markedBy: hr },
    { verifyMode: "face" },
  ].map((a, i) => ({ ...a, employee: e[i], checkIn: t, date: t })));
  await raw(Attendance, [{ employee: e[0], verifyMode: "auto", status: "absent", date: new Date(+t - DAY) }]); // never checked in
  await raw(Session, [{ userId: u1, platform: "android", lastActiveAt: t }, { userId: u2, platform: "web", lastActiveAt: new Date(+t - 20 * 60000) }]);
  await raw(Ledger, [{ company: c1, type: "debit", status: "sent", createdAt: t }, { company: c1, type: "debit", status: "refunded", createdAt: t }]);
  await Daily.count(c2);
  await Daily.count(c2);
  await raw(Event, [
    { ts: t, type: "page", platform: "app", path: "Attendance", userId: String(u1), tenantId: String(c1), tenantName: "Acme", userName: "Asha" },
    { ts: new Date(+t - 2 * DAY), type: "page", platform: "web", path: "/leave", userId: String(u2), tenantId: String(c2), tenantName: "Beta", userName: "Ravi" },
  ]);
  const all = await m.build({ days: 7 });
  const n = Object.fromEntries(all.features.map((f) => [f.key, f.count]));
  assert.deepStrictEqual([n.geofence, n.gps, n.machine, n.kiosk, n.tablet, n.manual, n.whatsapp, n.leave], [1, 1, 2, 1, 1, 1, 3, 0]);
  assert.deepStrictEqual([all.cards.users.value, all.cards.users.prev, all.companies.length], [2, null, 2]);
  const one = await m.build({ days: 28, tenantId: String(c2) });
  assert.deepStrictEqual([one.people.map((x) => x.name), one.features.find((f) => f.key === "machine").count, one.features.find((f) => f.key === "whatsapp").count], [["Ravi"], 1, 2]);
  const l = await m.live();
  assert.deepStrictEqual([l.total, l.app, l.people[0].name, l.people[0].page, l.people[0].company, l.people[0].on], [1, 1, "Asha", "Attendance", "Acme", ["App", "App"].slice(0, 1)]);
  console.log("simple metrics queries ok");
  await mongoose.disconnect();
}
if (process.argv[2]) withDb(process.argv[2]).catch((err) => { console.error(err); process.exit(1); });
