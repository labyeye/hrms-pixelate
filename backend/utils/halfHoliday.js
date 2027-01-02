// Half-day holidays. The day stays a working day: people punch in for the other half and the free half is paid.
// Everything a person can lose that day (absent, half day, unpaid leave) therefore counts half.
const Holiday = require("../models/Holiday");

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const toMin = (hhmm) => {
  const [h, m] = String(hhmm).split(":").map(Number);
  return h * 60 + (m || 0);
};
// Holidays are stored at UTC midnight of their day; punches and attendance rows are read as IST days.
const dayKey = (d) => new Date(new Date(d).getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);

// Does this holiday apply to this employee? (emp needs _id and department)
const appliesTo = (h, emp) => {
  if (!h.scope || h.scope === "all") return true;
  if (!emp) return false;
  if (h.scope === "departments") {
    const dept = emp.department?._id || emp.department;
    return !!dept && (h.departments || []).some((d) => String(d) === String(dept));
  }
  return (h.employees || []).some((e) => String(e) === String(emp._id));
};

// (emp, date) => the half-day holiday of that employee on that day, or null. One query for the whole period.
async function halfHolidayLookup(companyId, from, to = from) {
  const list = await Holiday.find({
    company: companyId,
    halfDay: { $in: ["first_half", "second_half"] },
    isActive: true,
    date: { $gte: new Date(dayKey(from)), $lte: new Date(dayKey(to)) },
  }).lean();
  return (emp, date) => {
    if (!list.length) return null;
    const key = dayKey(date);
    return list.find((h) => h.date.toISOString().slice(0, 10) === key && appliesTo(h, emp)) || null;
  };
}

// Working minutes of the day after the free half is taken out. Input and output count from midnight; a night shift ends
// after 1440. HR's own time is used when it falls inside the shift, else the middle of the shift.
function workWindow(start, end, holiday) {
  const last = end <= start ? end + 1440 : end;
  if (!holiday) return { start, end: last };
  let cut = holiday.halfDayTime ? toMin(holiday.halfDayTime) : NaN;
  if (cut <= start) cut += 1440;
  if (!(cut > start && cut < last)) cut = Math.round((start + last) / 2);
  return holiday.halfDay === "first_half" ? { start: cut, end: last } : { start, end: cut };
}

const halfLabel = (h) =>
  h.halfDay === "first_half"
    ? `first half off${h.halfDayTime ? `, work starts at ${h.halfDayTime}` : ""}`
    : `second half off${h.halfDayTime ? `, work ends at ${h.halfDayTime}` : ""}`;

module.exports = { appliesTo, halfHolidayLookup, workWindow, toMin, halfLabel };
