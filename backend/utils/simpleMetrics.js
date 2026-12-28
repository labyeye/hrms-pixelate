// The simple Live Metrics view of the CRM dashboard: who is online, which pages are opened per day, how many pages
// each person opened per day, and which features are really used.
//   GET /api/crm/simple?days=7|28&tenantId=<company id>&userId=<user id>
//   GET /api/crm/simple/live
// Pages come from UsageEvent (see telemetry.js). Features are counted from the records they create, so they are
// right even for people whose app does not report pages.
const mongoose = require("mongoose");
const express = require("express");

const MIN = 60000;
const DAY = 86400000;
const IST = 5.5 * 3600000;
const LIVE = 10 * MIN; // auth.js refreshes a session at most every 5 minutes, so a shorter window would miss people

const istDay = (t) => new Date(+t + IST).toISOString().slice(0, 10);

// The last `n` IST days including today, and the same stretch of time just before it. Today is not over, so the
// earlier stretch stops at the same time of day: otherwise every morning would look like a drop.
const periodOf = (n, now = Date.now()) => {
  const from = Math.floor((now + IST) / DAY) * DAY - IST - (n - 1) * DAY;
  return { from, prevFrom: from - n * DAY, prevTo: now - n * DAY, days: Array.from({ length: n }, (_, i) => istDay(from + i * DAY)) };
};
const within = (field, p) => ({ $or: [{ [field]: { $gte: new Date(p.from) } }, { [field]: { $gte: new Date(p.prevFrom), $lt: new Date(p.prevTo) } }] });
const dayExpr = (field) => ({ $dateToString: { format: "%Y-%m-%d", date: `$${field}`, timezone: "+05:30" } });

// "/employees/:id" (web) and "Employees" (app) are the same page to a reader.
const NAMES = { "": "Dashboard", home: "Dashboard", "my profile": "My Dashboard", "more home": "More menu", more: "More menu", tax: "Tax & Form 16", biometric: "Biometric Devices", loans: "Loans & Advances", "nfc manager": "NFC Manager" };
const HIDDEN = new Set(["main tabs", "login", "register", "forgot password", "reset password", "welcome", "intro onboarding"]); // not a page someone chose to use
const pageName = (path) => {
  const words = String(path || "").replace(/^\//, "").split("/")[0].replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[-_]/g, " ").trim().toLowerCase();
  if (HIDDEN.has(words)) return null;
  return NAMES[words] || words.replace(/\b[a-z]/g, (c) => c.toUpperCase());
};

const get = (map, key, make) => {
  if (!map.has(key)) map.set(key, make());
  return map.get(key);
};

// rows: { d: "YYYY-MM-DD", who, c: company id, n }. Rows older than days[0] are the previous stretch.
const summarise = (rows, days) => {
  const at = new Map(days.map((d, i) => [d, i]));
  const daily = days.map(() => 0);
  const people = new Set(), companies = new Set();
  let count = 0, prev = 0;
  for (const r of rows) {
    const i = at.get(r.d);
    if (i === undefined) {
      if (r.d < days[0]) prev += r.n;
      continue;
    }
    daily[i] += r.n;
    count += r.n;
    if (r.who) people.add(String(r.who));
    if (r.c) companies.add(String(r.c));
  }
  return { count, prev, people: people.size, companies: companies.size, daily };
};

// rows: { d, u: user id, p: path, n, last, name, role, tenantId, company }; first: Map user id -> first time ever seen
const usage = (rows, first, days) => {
  const at = new Map(days.map((d, i) => [d, i]));
  const zeros = () => days.map(() => 0);
  const sets = () => days.map(() => new Set());
  const pages = new Map(), people = new Map(), companies = new Map();
  const users = sets(), fresh = sets(), back = sets(), firms = sets(), opens = zeros();
  const prev = { users: new Map(), companies: new Set(), opens: 0 };
  const now = new Map(); // user -> days seen
  for (const r of rows) {
    const name = pageName(r.p);
    if (!name) continue;
    const i = at.get(r.d);
    if (i === undefined) {
      if (r.d >= days[0]) continue;
      get(prev.users, r.u, () => new Set()).add(r.d);
      if (r.tenantId) prev.companies.add(r.tenantId);
      prev.opens += r.n;
      continue;
    }
    users[i].add(r.u);
    get(now, r.u, () => new Set()).add(r.d);
    (first.get(r.u) === r.d ? fresh : back)[i].add(r.u);
    opens[i] += r.n;
    if (r.tenantId) {
      firms[i].add(r.tenantId);
      companies.set(r.tenantId, r.company || r.tenantId);
    }
    const pg = get(pages, name, () => ({ users: new Set(), daily: sets(), dailyOpens: zeros(), opens: 0 }));
    pg.users.add(r.u);
    pg.daily[i].add(r.u);
    pg.dailyOpens[i] += r.n;
    pg.opens += r.n;
    const who = get(people, r.u, () => ({ pages: new Set(), daily: sets(), opens: 0, last: 0 }));
    who.pages.add(name);
    who.daily[i].add(name);
    who.opens += r.n;
    if (+r.last >= who.last) Object.assign(who, { last: +r.last, name: r.name || who.name, role: r.role || who.role, company: r.company || who.company });
  }
  const size = (s) => s.map((x) => x.size);
  const union = (s) => new Set(s.flatMap((x) => [...x])).size;
  const twice = (m) => [...m.values()].filter((d) => d.size > 1).length;
  const isNewBefore = [...prev.users.keys()].filter((u) => prev.users.get(u).has(first.get(u))).length;
  return {
    cards: {
      users: { value: now.size, prev: prev.users.size, daily: size(users) },
      fresh: { value: union(fresh), prev: isNewBefore, daily: size(fresh) },
      returning: { value: twice(now), prev: twice(prev.users), daily: size(back) },
      companies: { value: union(firms), prev: prev.companies.size, daily: size(firms) },
      opens: { value: opens.reduce((a, b) => a + b, 0), prev: prev.opens, daily: opens },
    },
    pages: [...pages].map(([name, p]) => ({ name, users: p.users.size, opens: p.opens, daily: size(p.daily), dailyOpens: p.dailyOpens })).sort((a, b) => b.users - a.users || b.opens - a.opens),
    people: [...people].map(([id, p]) => ({ id, name: p.name, role: p.role, company: p.company, pages: p.pages.size, opens: p.opens, daily: size(p.daily), last: new Date(p.last) }))
      .sort((a, b) => b.opens - a.opens).slice(0, 1000),
    companies: [...companies].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)),
  };
};

// How a day's check-in was made. Tablet / NFC punches do not set verifyMode, but they are the only
// "manual" / "auto" rows with a check-in and nobody in markedBy.
const none = (f) => ({ $eq: [{ $ifNull: [`$${f}`, null] }, null] });
const METHOD = {
  $switch: {
    branches: [
      { case: { $and: [{ $eq: ["$verifyMode", "geo_camera"] }, none("checkInLocation.distanceMeters")] }, then: "gps" },
      { case: { $eq: ["$verifyMode", "geo_camera"] }, then: "geofence" },
      { case: { $and: [{ $eq: ["$verifyMode", "face"] }, { $not: [none("checkInSelfie")] }] }, then: "kiosk" },
      { case: { $in: ["$verifyMode", ["face", "fingerprint", "card", "password"]] }, then: "machine" },
      { case: none("markedBy"), then: "tablet" },
    ],
    default: "manual",
  },
};
const ATTENDANCE = [
  ["geofence", "Geofence attendance (app)"],
  ["gps", "GPS selfie attendance, any location (app)"],
  ["machine", "Biometric device attendance"],
  ["kiosk", "Face kiosk attendance (web)"],
  ["tablet", "Tablet / NFC attendance"],
  ["manual", "Attendance marked by HR"],
];
// Everything else: one record = one use.
const RECORDS = [
  ["tracking", "Live location tracking", "LocationLog"],
  ["leave", "Leave requests", "Leave"],
  ["correction", "Attendance corrections", "AttendanceCorrectionRequest"],
  ["payroll", "Payslips made", "Payroll"],
  ["expense", "Expense claims", "Expense"],
  ["loan", "Loans & advances", "Loan"],
  ["task", "Tasks", "Task"],
  ["announcement", "Announcements", "Announcement"],
  ["document", "Employee documents", "EmployeeDocument"],
  ["offer", "Offer letters", "OfferLetter"],
  ["performance", "Performance reviews", "Performance"],
  ["asset", "Assets", "Asset"],
  ["tax", "Tax declarations", "TaxDeclaration"],
  ["support", "Support tickets", "SupportTicket"],
];

async function features(p, companyId) {
  const Attendance = require("../models/Attendance");
  const CreditLedger = require("../models/CreditLedger");
  const WhatsAppDaily = require("../models/WhatsAppDaily");
  const Employee = require("../models/Employee");
  const mine = companyId ? { company: companyId } : {};
  const staff = await Employee.find(mine).select("company").lean();
  const firm = new Map(staff.map((e) => [String(e._id), e.company]));
  const perDay = (Model, match, date, extra = {}, n = 1) =>
    Model.aggregate([
      { $match: { $and: [match, within(date, p)] } },
      { $group: { _id: { d: dayExpr(date), ...extra }, n: { $sum: n } } },
    ]).then((rs) => rs.map((r) => ({ ...r._id, n: r.n })));

  const [punches, ledger, free, ...records] = await Promise.all([
    perDay(Attendance, companyId ? { employee: { $in: staff.map((e) => e._id) } } : {}, "checkIn", { m: METHOD, who: "$employee" }),
    perDay(CreditLedger, { ...mine, type: "debit", status: { $ne: "refunded" } }, "createdAt", { c: "$company" }),
    perDay(WhatsAppDaily, mine, "day", { c: "$company" }, "$sent"),
    ...RECORDS.map(([, , model]) => perDay(require(`../models/${model}`), mine, "createdAt", { c: "$company", who: "$employee" })),
  ]);
  for (const r of punches) r.c = firm.get(String(r.who));
  const row = (key, label, rows) => ({ key, label, ...summarise(rows, p.days) });
  return [
    ...ATTENDANCE.map(([key, label]) => row(key, label, punches.filter((r) => r.m === key))),
    row("whatsapp", "WhatsApp messages", [...ledger, ...free]),
    ...RECORDS.map(([key, label], i) => row(key, label, records[i])),
  ].sort((a, b) => b.count - a.count);
}

async function build({ days, tenantId, userId }) {
  const Event = mongoose.models.UsageEvent;
  const now = Date.now();
  const p = periodOf(days, now);
  const seen = { type: "page", userId: { $ne: null }, ...(userId && { userId }), ...(tenantId && { tenantId }) };
  const [rows, firsts, feats] = await Promise.all([
    Event.aggregate([
      { $match: { ...seen, ...within("ts", p) } },
      { $group: { _id: { d: dayExpr("ts"), u: "$userId", p: "$path" }, n: { $sum: 1 }, last: { $max: "$ts" }, name: { $max: "$userName" }, role: { $max: "$role" }, tenantId: { $max: "$tenantId" }, company: { $max: "$tenantName" } } },
    ]).allowDiskUse(true),
    Event.aggregate([{ $match: seen }, { $group: { _id: "$userId", t: { $min: "$ts" } } }]),
    userId ? [] : features(p, tenantId && new mongoose.Types.ObjectId(tenantId)),
  ]);
  const since = firsts.length ? Math.min(...firsts.map((f) => +f.t)) : null;
  const report = usage(rows.map(({ _id, ...r }) => ({ ..._id, ...r })), new Map(firsts.map((f) => [f._id, istDay(f.t)])), p.days);
  // Page tracking younger than the previous stretch: a "+300%" would only measure when tracking began.
  if (since == null || since > p.prevFrom + DAY) for (const c of Object.values(report.cards)) c.prev = null;
  return { success: true, generatedAt: new Date(now), trackingSince: since && new Date(since), days: p.days, ...report, features: feats };
}

// Online = the app or website was used in the last 10 minutes. Sessions cover web and app alike.
async function live() {
  const Event = mongoose.models.UsageEvent;
  const User = require("../models/User");
  const Session = require("../models/Session");
  const since = new Date(Date.now() - LIVE);
  const [sessions, recent] = await Promise.all([
    Session.find({ lastActiveAt: { $gte: since } }).select("userId platform lastActiveAt").lean(),
    Event.aggregate([{ $match: { ts: { $gte: since }, type: "page", userId: { $ne: null } } }, { $group: { _id: { u: "$userId", pf: "$platform" }, last: { $max: "$ts" } } }]),
  ]);
  const on = new Map();
  const add = (id, pf, t) => {
    const o = get(on, String(id), () => ({ on: new Set(), last: 0 }));
    o.on.add(pf);
    o.last = Math.max(o.last, +t);
  };
  for (const s of sessions) add(s.userId, s.platform === "web" ? "Web" : "App", s.lastActiveAt);
  for (const e of recent) add(e._id.u, e._id.pf === "app" ? "App" : "Web", e.last);
  const ids = [...on.keys()].filter((id) => mongoose.isValidObjectId(id));
  const [users, at] = await Promise.all([
    User.find({ _id: { $in: ids } }).select("name role company").populate({ path: "company", select: "name" }).lean(),
    Event.aggregate([{ $match: { ts: { $gte: new Date(Date.now() - DAY) }, type: "page", userId: { $in: ids } } }, { $sort: { ts: 1 } }, { $group: { _id: "$userId", path: { $last: "$path" } } }]),
  ]);
  const page = new Map(at.map((a) => [a._id, pageName(a.path)]));
  const people = users.map((u) => {
    const id = String(u._id), o = on.get(id);
    return { id, name: u.name, role: u.role, company: u.company?.name, on: [...o.on].sort(), page: page.get(id) || null, last: new Date(o.last) };
  }).sort((a, b) => b.last - a.last);
  const using = (x) => people.filter((o) => o.on.includes(x)).length;
  return { success: true, generatedAt: new Date(), total: people.length, web: using("Web"), app: using("App"), companies: new Set(people.map((o) => o.company).filter(Boolean)).size, people };
}

const cache = new Map(); // key -> [promise, expiresAt]
const router = express.Router();
const send = (work) => async (req, res) => {
  try {
    res.json(await work(req));
  } catch (e) {
    res.status(500).json({ success: false, message: e.message });
  }
};
router.get("/live", send(live));
router.get("/", send(async (req) => {
  const id = (v) => (typeof v === "string" && /^[a-f0-9]{24}$/i.test(v) ? v : undefined);
  const opts = { days: req.query.days === "28" ? 28 : 7, tenantId: id(req.query.tenantId), userId: id(req.query.userId) };
  const key = JSON.stringify(opts);
  let hit = cache.get(key);
  if (!hit || hit[1] < Date.now()) {
    if (cache.size > 50) cache.clear();
    hit = [build(opts), Date.now() + MIN];
    cache.set(key, hit);
    hit[0].catch(() => cache.delete(key));
  }
  return hit[0];
}));

module.exports = { router, build, live, usage, summarise, periodOf, pageName };
