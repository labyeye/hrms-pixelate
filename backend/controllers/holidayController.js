const asyncHandler = require("express-async-handler");
const Holiday = require("../models/Holiday");
const Employee = require("../models/Employee");
const Attendance = require("../models/Attendance");
const Department = require("../models/Department");
const { safePagination } = require("../middleware/validate");
const { appliesTo, halfLabel } = require("../utils/halfHoliday");

// Holiday.date is stored at UTC midnight of the chosen calendar day (same convention as the attendance auto-mark job).
const dayUTC = (d) =>
  new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
const holidayNote = (h) => `Holiday: ${h.name}`;

// Employee filter for who a holiday covers.
const scopeFilter = (h) => {
  if (h.scope === "departments") return { department: { $in: h.departments || [] } };
  if (h.scope === "employees") return { _id: { $in: h.employees || [] } };
  return {};
};

// Validates/normalises scope fields from a request body; throws 400 on bad input.
async function parseScope(body, companyId, res) {
  const scope = ["all", "departments", "employees"].includes(body.scope)
    ? body.scope
    : "all";
  const out = { scope, departments: [], employees: [] };
  if (scope === "departments") {
    const ids = Array.isArray(body.departments) ? body.departments : [];
    const found = await Department.find({ _id: { $in: ids }, company: companyId }).select("_id");
    if (!found.length) {
      res.status(400);
      throw new Error("Select at least one department");
    }
    out.departments = found.map((d) => d._id);
  } else if (scope === "employees") {
    const ids = Array.isArray(body.employees) ? body.employees : [];
    const found = await Employee.find({ _id: { $in: ids }, company: companyId }).select("_id");
    if (!found.length) {
      res.status(400);
      throw new Error("Select at least one employee");
    }
    out.employees = found.map((e) => e._id);
  }
  return out;
}

// Half-day fields from a request body; throws 400 on a bad time.
function parseHalfDay(body, res) {
  const halfDay = ["first_half", "second_half"].includes(body.halfDay) ? body.halfDay : null;
  const halfDayTime = halfDay ? String(body.halfDayTime || "") : "";
  if (halfDayTime && !/^([01]\d|2[0-3]):[0-5]\d$/.test(halfDayTime)) {
    res.status(400);
    throw new Error("Half day time must be in HH:MM format");
  }
  return { halfDay, halfDayTime };
}

// Punches made before a half-day holiday was added, changed or removed: fix their late and left-early marks.
async function recheckPunches(...holidays) {
  const { recheckDay } = require("./attendanceController"); // required here: that file needs this one
  const days = new Map();
  for (const h of holidays) {
    if (!h.halfDay) continue;
    const key = dayUTC(h.date).getTime();
    const ids = (await Employee.find({ company: h.company, ...scopeFilter(h) }).select("_id").lean()).map((e) => String(e._id));
    days.set(key, new Set([...(days.get(key) || []), ...ids]));
  }
  for (const [key, ids] of days) await recheckDay(holidays[0].company, [...ids], new Date(key));
}

// Marks every working employee of the company as "holiday" (national holidays only) on that date. Real punches (a checkIn) are never touched.
async function markHolidayAttendance(holiday) {
  if (holiday.halfDay) return 0; // people still work the other half
  if (holiday.type !== "national") return 0; // optional / restricted holidays are chosen per employee
  const date = dayUTC(holiday.date);
  const emps = await Employee.find({
    company: holiday.company,
    ...scopeFilter(holiday),
    status: { $in: ["active", "on_leave", "inactive"] },
    $and: [
      {
        $or: [
          { joinDate: { $exists: false } },
          { joinDate: null },
          { joinDate: { $lte: date } },
        ],
      },
      {
        $or: [
          { exitDate: { $exists: false } },
          { exitDate: null },
          { exitDate: { $gte: date } },
        ],
      },
    ],
  }).select("_id");
  if (!emps.length) return 0;
  const ids = emps.map((e) => e._id);
  const note = holidayNote(holiday);
  // existing blank rows (auto-marked absent / weekend) become holiday
  await Attendance.updateMany(
    {
      employee: { $in: ids },
      date,
      checkIn: { $exists: false },
      status: { $in: ["absent", "weekend", "holiday"] },
    },
    { $set: { status: "holiday", notes: note } },
  );
  // employees with no row yet get one (upsert never overwrites an existing row)
  await Attendance.bulkWrite(
    ids.map((employee) => ({
      updateOne: {
        filter: { employee, date },
        update: {
          $setOnInsert: { status: "holiday", notes: note, verifyMode: "auto" },
        },
        upsert: true,
      },
    })),
    { ordered: false },
  );
  return ids.length;
}

// Removes the auto-created holiday rows again (rows with a real punch or edited notes stay).
async function unmarkHolidayAttendance(holiday) {
  const emps = await Employee.find({
    company: holiday.company,
    ...scopeFilter(holiday),
  }).select("_id");
  await Attendance.deleteMany({
    employee: { $in: emps.map((e) => e._id) },
    date: dayUTC(holiday.date),
    status: "holiday",
    checkIn: { $exists: false },
    notes: holidayNote(holiday),
  });
}

// WhatsApp announcement to everyone the holiday covers (all / departments / employees). Sends in the background; returns how many are queued.
async function announceHoliday(holiday) {
  const Company = require("../models/Company");
  const wa = require("../services/whatsappService");
  const [company, emps] = await Promise.all([
    Company.findById(holiday.company).select("name").lean(),
    Employee.find({
      company: holiday.company,
      ...scopeFilter(holiday),
      status: "active",
      phone: { $nin: [null, ""] },
    })
      .select("firstName phone")
      .lean(),
  ]);
  const date = holiday.date.toLocaleDateString("en-IN", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  const type = holiday.type[0].toUpperCase() + holiday.type.slice(1);
  // covered employees + every admin/HR (HR gets it even if not covered); one message per phone number
  const hr = await wa.getHrRecipients(holiday.company);
  const seen = new Set();
  const targets = [
    ...emps.map((e) => ({ phone: e.phone, name: e.firstName })),
    ...hr.map((h) => ({ phone: h.phone, name: "Team" })),
  ].filter((t) => {
    const k = String(t.phone || "").replace(/\D/g, "").slice(-10);
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  (async () => {
    for (const t of targets) {
      try {
        await wa.sendHolidayAnnouncement(
          t.phone,
          [
            t.name,
            holiday.name,
            holiday.halfDay ? `${type} half-day` : type,
            holiday.halfDay ? `${date} (${halfLabel(holiday)})` : date,
            company?.name || "",
          ],
          holiday.company,
        );
      } catch (err) {
        console.error("[WhatsApp] holiday announce:", err.message);
      }
    }
  })();
  return targets.length;
}

const HOLIDAY_TYPES =["national", "optional", "restricted"];

const getHolidays = asyncHandler(async (req, res) => {
  const { limit, skip } = safePagination(req.query, 100, 400);
  const { year } = req.query;
  const filter = { company: req.user.company };

  if (year) {
    const y = parseInt(year);
    if (!isNaN(y)) {
      filter.date = {
        $gte: new Date(`${y}-01-01`),
        $lte: new Date(`${y}-12-31`),
      };
    }
  }

  const total = await Holiday.countDocuments(filter);
  const holidays = await Holiday.find(filter)
    .sort({ date: 1 })
    .skip(skip)
    .limit(limit);
  res.json({ success: true, data: holidays, total });
});

const createHoliday = asyncHandler(async (req, res) => {
  const { name, date, type, description } = req.body;

  if (
    !name ||
    typeof name !== "string" ||
    name.trim().length < 1 ||
    name.trim().length > 100
  ) {
    res.status(400);
    throw new Error("Holiday name is required (max 100 chars)");
  }
  if (!date || isNaN(new Date(date).getTime())) {
    res.status(400);
    throw new Error("Valid date is required");
  }

  const half = parseHalfDay(req.body, res);
  const scopeData = await parseScope(req.body, req.user.company, res);
  const holiday = await Holiday.create({
    company: req.user.company,
    ...scopeData,
    ...half,
    name: name.trim(),
    date: new Date(date),
    type: type && HOLIDAY_TYPES.includes(type) ? type : "national",
    description: description ? String(description).slice(0, 500) : undefined,
  });

  const marked = await markHolidayAttendance(holiday);
  await recheckPunches(holiday);
  const notified = req.body.notify ? await announceHoliday(holiday) : 0;
  res
    .status(201)
    .json({ success: true, data: holiday, attendanceMarked: marked, notified });
});

const updateHoliday = asyncHandler(async (req, res) => {
  const holiday = await Holiday.findOne({
    _id: req.params.id,
    company: req.user.company,
  });
  if (!holiday) {
    res.status(404);
    throw new Error("Holiday not found");
  }

  const { name, date, type, description, isActive } = req.body;
  const before = {
    company: holiday.company,
    name: holiday.name,
    date: holiday.date,
    scope: holiday.scope,
    departments: holiday.departments,
    employees: holiday.employees,
    halfDay: holiday.halfDay,
  };
  // Older apps do not send this field: the half day then stays as it is.
  if (req.body.halfDay !== undefined) Object.assign(holiday, parseHalfDay(req.body, res));
  if (req.body.scope !== undefined) {
    Object.assign(holiday, await parseScope(req.body, req.user.company, res));
  }
  if (name !== undefined) holiday.name = String(name).trim().slice(0, 100);
  if (date !== undefined) {
    if (isNaN(new Date(date).getTime())) {
      res.status(400);
      throw new Error("Invalid date");
    }
    holiday.date = new Date(date);
  }
  if (type !== undefined && HOLIDAY_TYPES.includes(type)) holiday.type = type;
  if (description !== undefined)
    holiday.description = String(description).slice(0, 500);
  if (isActive !== undefined) holiday.isActive = !!isActive;

  await unmarkHolidayAttendance(before); // re-applied with the new date / name / active flag
  await holiday.save();
  if (holiday.isActive) await markHolidayAttendance(holiday);
  await recheckPunches(before, holiday);
  res.json({ success: true, data: holiday });
});

const deleteHoliday = asyncHandler(async (req, res) => {
  const holiday = await Holiday.findOne({
    _id: req.params.id,
    company: req.user.company,
  });
  if (!holiday) {
    res.status(404);
    throw new Error("Holiday not found");
  }
  await unmarkHolidayAttendance(holiday);
  await holiday.deleteOne();
  await recheckPunches(holiday);
  res.json({ success: true, message: "Holiday deleted" });
});

// Active full-day holidays on a calendar day (half days are working days: see utils/halfHoliday.js), with a per-employee lookup:
//   const r = await holidayResolver(companyId, date); r.forEmployee(emp)
const holidayResolver = async (companyId, date) => {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  const next = new Date(d);
  next.setDate(next.getDate() + 1);
  const list = await Holiday.find({
    company: companyId,
    date: { $gte: d, $lt: next },
    isActive: true,
    halfDay: { $nin: ["first_half", "second_half"] },
  });
  return {
    list,
    forEmployee: (emp) => list.find((h) => appliesTo(h, emp)) || null,
  };
};

// With `emp` (needs _id + department): the holiday that applies to that employee.
// Without it: only company-wide holidays (scope "all") count.
const isHolidayDate = async (companyId, date, emp) => {
  const r = await holidayResolver(companyId, date);
  if (emp) return r.forEmployee(emp);
  return r.list.find((h) => !h.scope || h.scope === "all") || null;
};

module.exports = {
  getHolidays,
  createHoliday,
  updateHoliday,
  deleteHoliday,
  isHolidayDate,
  holidayResolver,
};
