// Which NestHR features each company really uses, per calendar month (India time), for the last 12 months.
// Counts records people create (a payslip, a leave request, a check-in), so it reaches back further than page views.
// Records the system makes by itself are left out: auto-marked absences, holidays, default letter templates.
const Attendance = require("../models/Attendance");
const Employee = require("../models/Employee");

const TZ = "Asia/Kolkata";
const MONTHS = 12;
const DEVICE_MODES = ["fingerprint", "card", "face", "password"];

// `part` marks a way of doing attendance: shown as its own feature, but not counted as a second one.
const FEATURES = [
  { key: "attendance", label: "Attendance", unit: "check-ins" },
  { key: "selfie", label: "Selfie + GPS attendance", unit: "check-ins", part: true },
  { key: "device", label: "Face / biometric attendance", unit: "check-ins", part: true },
  { key: "corrections", label: "Attendance corrections", unit: "requests", model: "AttendanceCorrectionRequest" },
  { key: "leave", label: "Leave", unit: "requests", model: "Leave" },
  { key: "payroll", label: "Payroll", unit: "payslips", model: "Payroll" },
  { key: "salary", label: "Salary revisions", unit: "revisions", model: "SalaryRevision" },
  { key: "loans", label: "Loans", unit: "loans", model: "Loan" },
  { key: "expenses", label: "Expense claims", unit: "claims", model: "Expense" },
  { key: "officeExpenses", label: "Company expenses", unit: "entries", model: "CompanyExpense" },
  { key: "tasks", label: "Tasks", unit: "tasks", model: "Task" },
  { key: "tracking", label: "Live GPS tracking", unit: "tracked days", model: "LocationLog" },
  { key: "documents", label: "Document vault", unit: "uploads", model: "EmployeeDocument", match: { generated: { $ne: true } } },
  { key: "letters", label: "HR letters", unit: "letters", model: "EmployeeDocument", match: { generated: true } },
  { key: "performance", label: "Performance reviews", unit: "reviews", model: "Performance" },
  { key: "announcements", label: "Announcements", unit: "posts", model: "Announcement" },
  { key: "assets", label: "Assets", unit: "assets", model: "Asset" },
  { key: "exits", label: "Exit management", unit: "exits", model: "ExitManagement" },
  { key: "tax", label: "Tax declarations", unit: "declarations", model: "TaxDeclaration" },
  { key: "whatsapp", label: "WhatsApp messages", unit: "messages", model: "CreditLedger", match: { type: "debit", status: "sent" } },
];

const monthOf = (t) => new Date(t).toLocaleDateString("en-CA", { timeZone: TZ }).slice(0, 7);
const lastMonths = (end) => {
  const [y, m] = monthOf(end).split("-").map(Number);
  return Array.from({ length: MONTHS }, (_, i) => new Date(Date.UTC(y, m - MONTHS + i, 1)).toISOString().slice(0, 7));
};
const startOf = (month) => Date.parse(`${month}-01T00:00:00+05:30`);

// Pure, so it can be checked without a database. usage: { months, counts: Map id -> { feature: [12] }, days: Map id -> [12] }
// status per month: 0 no account yet, 1 not used, 2 active (any feature used), 3 using properly = attendance on at
// least a third of the days so far AND at least one more feature.
const summarise = (clients, { months, counts, days, last }, end) =>
  clients.map((c) => {
    const usage = counts.get(c.id) || {};
    const attended = days.get(c.id) || Array(MONTHS).fill(0);
    const born = +new Date(c.createdAt);
    const used = months.map((_, i) => FEATURES.filter((f) => !f.part && usage[f.key]?.[i]).length);
    const status = months.map((m, i) => {
      const next = Math.min(i + 1 < months.length ? startOf(months[i + 1]) : Infinity, end);
      if (born >= next) return 0;
      if (!used[i]) return 1;
      const lived = Math.max(1, Math.ceil((next - Math.max(startOf(m), born)) / 86400000));
      return attended[i] >= Math.ceil(lived / 3) && used[i] >= 2 ? 3 : 2;
    });
    return { ...c, createdMonth: months.indexOf(monthOf(born)), usage, days: attended, used, status, lastUsed: last?.get(c.id) || null };
  });

const collect = async (end) => {
  const months = lastMonths(end);
  const at = new Map(months.map((m, i) => [m, i]));
  const range = { $gte: new Date(startOf(months[0])), $lte: new Date(end) };
  const counts = new Map();
  const last = new Map(); // company -> when anything was last recorded
  const touch = (id, t) => { if (t && !(last.get(id) >= t)) last.set(id, t); };
  const add = (id, key, month, n) => {
    if (!n || !at.has(month)) return;
    const row = counts.get(id) || counts.set(id, {}).get(id);
    (row[key] ||= Array(MONTHS).fill(0))[at.get(month)] += n;
  };

  const [employees, marks, ...records] = await Promise.all([
    Employee.find().select("company").lean(),
    Attendance.aggregate([
      { $match: { checkIn: range, verifyMode: { $ne: "auto" } } },
      { $project: { employee: 1, verifyMode: 1, checkIn: 1, day: { $dateToString: { date: "$checkIn", format: "%Y-%m-%d", timezone: TZ } } } },
      {
        $group: {
          _id: { employee: "$employee", month: { $substrBytes: ["$day", 0, 7] } },
          n: { $sum: 1 },
          last: { $max: "$checkIn" },
          selfie: { $sum: { $cond: [{ $eq: ["$verifyMode", "geo_camera"] }, 1, 0] } },
          device: { $sum: { $cond: [{ $in: ["$verifyMode", DEVICE_MODES] }, 1, 0] } },
          days: { $addToSet: "$day" },
        },
      },
    ]),
    ...FEATURES.filter((f) => f.model).map((f) =>
      require(`../models/${f.model}`)
        .aggregate([
          { $match: { ...f.match, createdAt: range } },
          { $group: { _id: { company: "$company", month: { $dateToString: { date: "$createdAt", format: "%Y-%m", timezone: TZ } } }, n: { $sum: 1 }, last: { $max: "$createdAt" } } },
        ])
        .then((rows) => ({ key: f.key, rows })),
    ),
  ]);

  const companyOf = new Map(employees.map((e) => [String(e._id), String(e.company)]));
  const daySets = new Map(); // "company|month" -> distinct days with any check-in
  for (const m of marks) {
    const id = companyOf.get(String(m._id.employee));
    if (!id) continue;
    touch(id, m.last);
    add(id, "attendance", m._id.month, m.n);
    add(id, "selfie", m._id.month, m.selfie);
    add(id, "device", m._id.month, m.device);
    const k = `${id}|${m._id.month}`;
    const set = daySets.get(k) || daySets.set(k, new Set()).get(k);
    m.days.forEach((d) => set.add(d));
  }
  for (const { key, rows } of records) for (const r of rows) {
    add(String(r._id.company), key, r._id.month, r.n);
    touch(String(r._id.company), r.last);
  }
  const days = new Map();
  for (const [k, set] of daySets) {
    const [id, month] = k.split("|");
    (days.get(id) || days.set(id, Array(MONTHS).fill(0)).get(id))[at.get(month)] = set.size;
  }
  return { months, counts, days, last };
};

// Changing a filter must not rescan a year of records: keep the result for 5 minutes.
const cache = new Map(); // "now" or end time -> [promise, expiresAt]
const usageByMonth = (end) => {
  const key = Date.now() - end < 60000 ? "now" : String(end);
  const hit = cache.get(key);
  if (hit && hit[1] > Date.now()) return hit[0];
  if (cache.size > 20) cache.clear();
  const p = collect(end);
  cache.set(key, [p, Date.now() + 300000]);
  p.catch(() => cache.delete(key));
  return p;
};

module.exports = { FEATURES, usageByMonth, summarise, lastMonths };
