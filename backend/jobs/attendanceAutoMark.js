const cron = require("node-cron");
const Attendance = require("../models/Attendance");
const Employee = require("../models/Employee");
const Shift = require("../models/Shift");
const Leave = require("../models/Leave");
const DeductionRule = require("../models/DeductionRule");
const { holidayResolver } = require("../controllers/holidayController");
const { resolveStatus } = require("../controllers/attendanceController");

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

function nowIST() {
  return new Date(Date.now() + IST_OFFSET_MS);
}

function toISTMidnight(istDate) {
  return new Date(
    Date.UTC(
      istDate.getUTCFullYear(),
      istDate.getUTCMonth(),
      istDate.getUTCDate(),
    ),
  );
}

function shiftEndMinutes(shift) {
  const [h, m] = shift.endTime.split(":").map(Number);
  return h * 60 + m;
}

function shiftStartMinutes(shift) {
  const [h, m] = shift.startTime.split(":").map(Number);
  return h * 60 + m;
}

const NO_CHECKOUT = /( · )?No check-out - auto-marked [a-z ]+/;

// minutesNow counts from the start of targetDate, so yesterday is 1440 + the time now.
// punchesOnly: only days with a punch, never adds an absent row (used by scripts/recheck-attendance.js).
async function processDate(targetDate, minutesNow, onlyCompany, punchesOnly) {

  const employees = await Employee.find({
    ...(onlyCompany ? { company: onlyCompany } : {}),
    $and: [
      {
        $or: [
          { status: "active" },
          { status: { $exists: false } },
          { status: null },
        ],
      },
    ],
  })
    .select(
      "_id company shift isCustomShift customShift otEnabled workScheduleType customWorkDays workDaysPerWeek joinDate exitDate department",
    )
    .lean();

  if (!employees.length) return;

  const shiftIds = [
    ...new Set(employees.map((e) => e.shift?.toString()).filter(Boolean)),
  ];
  const shifts = await Shift.find({ _id: { $in: shiftIds } }).lean();
  const shiftMap = Object.fromEntries(shifts.map((s) => [s._id.toString(), s]));

  const byCompany = {};
  for (const emp of employees) {
    const cid = emp.company?.toString();
    if (!cid) continue;
    if (!byCompany[cid]) byCompany[cid] = [];
    byCompany[cid].push(emp);
  }

  for (const [companyId, companyEmps] of Object.entries(byCompany)) {
    const holidays = await holidayResolver(companyId, targetDate);
    if (
      holidays.list.length &&
      holidays.list.every((h) => !h.scope || h.scope === "all")
    )
      continue; // company-wide holiday: nothing to mark for anyone

    // Company rule for "checked in but never checked out" (default: half day, as before).
    const rule = await DeductionRule.findOne({ company: companyId })
      .select("missingCheckoutAction shiftStartHour shiftStartMinute shiftEndHour shiftEndMinute")
      .lean();
    const missingCheckoutAction = rule?.missingCheckoutAction ?? "half_day";

    // Staff without a shift follow the company's Attendance Settings, for days they punched. They are never marked absent.
    const companyShift = rule && {
      startTime: `${rule.shiftStartHour ?? 9}:${rule.shiftStartMinute ?? 0}`,
      endTime: `${rule.shiftEndHour ?? 18}:${rule.shiftEndMinute ?? 0}`,
    };

    // Two queries for the whole company instead of one or two per employee.
    const ids = companyEmps.map((e) => e._id);
    // Punches/leaves are stored at server-local (IST) midnight, this job uses UTC midnight: fetch the whole day.
    const [dayRows, leaveRows] = await Promise.all([
      Attendance.find({
        employee: { $in: ids },
        date: {
          $gte: new Date(targetDate.getTime() - 12 * 3600000),
          $lt: new Date(targetDate.getTime() + 12 * 3600000),
        },
      }),
      Leave.find({
        employee: { $in: ids },
        status: "approved",
        startDate: { $lte: targetDate },
        endDate: { $gte: targetDate },
      })
        .select("employee leaveType deductSalary")
        .lean(),
    ]);
    const attByEmp = new Map();
    // Two rows for one day are possible in old data: the one with a punch is the real one.
    const isOther = (a) => a.date.getTime() !== targetDate.getTime();
    for (const a of dayRows) {
      const seen = attByEmp.get(String(a.employee));
      if (!seen || (!seen.checkIn && (a.checkIn || isOther(a))))
        attByEmp.set(String(a.employee), a);
    }
    const leaveByEmp = new Map();
    for (const l of leaveRows)
      if (!leaveByEmp.has(String(l.employee)))
        leaveByEmp.set(String(l.employee), l);

    for (const emp of companyEmps) {
      if (holidays.forEmployee(emp)) continue; // holiday for this employee's department/list
      // Skip days outside the employee's employment period entirely.
      if (emp.joinDate) {
        const jd = toISTMidnight(
          new Date(new Date(emp.joinDate).getTime() + IST_OFFSET_MS),
        );
        if (targetDate.getTime() < jd.getTime()) continue;
      }
      if (emp.exitDate) {
        const ed = toISTMidnight(
          new Date(new Date(emp.exitDate).getTime() + IST_OFFSET_MS),
        );
        if (targetDate.getTime() > ed.getTime()) continue;
      }

      const ownShift =
        emp.isCustomShift &&
        emp.customShift?.startTime &&
        emp.customShift?.endTime
          ? emp.customShift
          : shiftMap[emp.shift?.toString()];
      const shift = ownShift || companyShift;
      if (!shift) continue;

      const startMins = shiftStartMinutes(shift);
      const endMins = shiftEndMinutes(shift);
      const overnight = endMins <= startMins ? 1440 : 0; // a night shift ends the next day
      const cutoffMins = endMins + overnight + 60; // 1 hour after shift end

      // For custom schedule employees: only process on their selected working days
      if (emp.workScheduleType === "custom") {
        const targetDayOfWeek = targetDate.getUTCDay(); // 0=Sun,1=Mon,...,6=Sat
        const workingDays = emp.customWorkDays || [];
        if (!workingDays.includes(targetDayOfWeek)) continue; // not a working day for this employee
      } else {
        // Standard schedule: skip weekends based on workDaysPerWeek
        const targetDayOfWeek = targetDate.getUTCDay();
        const days = emp.workDaysPerWeek || 6;
        // 5 days = Mon-Fri (skip Sat=6, Sun=0), 6 days = Mon-Sat (skip Sun=0), 7 = all
        if (days === 5 && (targetDayOfWeek === 0 || targetDayOfWeek === 6))
          continue;
        if (days === 6 && targetDayOfWeek === 0) continue;
      }

      // Skip if we haven't reached 1 hour past shift end yet
      if (minutesNow < cutoffMins) continue;

      const existing = attByEmp.get(String(emp._id)) || null;
      if (existing?.statusLocked || existing?.approvalPending) continue; // HR decides these days
      if ((punchesOnly || !ownShift) && !existing?.checkIn) continue;
      // A manual row without punch times (stored at IST midnight) is HR's word, not a missing check-in.
      if (existing && !existing.checkIn && isOther(existing)) continue;

      // ── Case 1: No check-in at all → check leave, then mark Absent ────────
      if (!existing || !existing.checkIn) {
        // Don't overwrite an already-correct on_leave/holiday/weekend record
        if (
          existing &&
          ["on_leave", "holiday", "weekend"].includes(existing.status)
        ) {
          continue;
        }

        // Check if employee has an approved leave covering this date
        const approvedLeave = leaveByEmp.get(String(emp._id)) || null;

        const newStatus = approvedLeave ? "on_leave" : "absent";

        if (existing) {
          if (existing.status !== newStatus) {
            existing.status = newStatus;
            existing.workHours = 0;
            if (approvedLeave)
              existing.leaveDeductSalary = approvedLeave.deductSalary !== false;
            await existing.save();
            console.log(
              `[AutoMark] Marked ${newStatus} (updated): ${emp._id} for ${targetDate.toISOString().slice(0, 10)}`,
            );
          }
        } else {
          await Attendance.create({
            employee: emp._id,
            date: targetDate,
            status: newStatus,
            workHours: 0,
            verifyMode: "auto",
            ...(approvedLeave
              ? { leaveDeductSalary: approvedLeave.deductSalary !== false }
              : {}),
          });
          console.log(
            `[AutoMark] Marked ${newStatus}: ${emp._id} for ${targetDate.toISOString().slice(0, 10)}`,
          );
        }
        continue;
      }

      // ── Case 2: Has check-in but no check-out ───────────────────────────
      if (existing.checkIn && !existing.checkOut) {
        // Overtime staff may be working late: wait until 6 AM the next day (or the normal cutoff if that is later).
        if (emp.otEnabled && minutesNow < Math.max(cutoffMins, 1440 + 360))
          continue;

        // Optional company rule: "none" = leave the record exactly as it is.
        if (missingCheckoutAction === "none") continue;

        if (
          !["on_leave", "holiday", "weekend", "absent"].includes(
            existing.status,
          ) &&
          existing.status !== missingCheckoutAction
        ) {
          existing.status = missingCheckoutAction;
          if (missingCheckoutAction === "absent") existing.workHours = 0;
          const note = `No check-out - auto-marked ${missingCheckoutAction.replace("_", " ")}`;
          if (!(existing.notes || "").includes("No check-out"))
            existing.notes = existing.notes ? `${existing.notes} · ${note}` : note;
          await existing.save();
          console.log(
            `[AutoMark] Marked ${missingCheckoutAction} (no checkout): ${emp._id} for ${targetDate.toISOString().slice(0, 10)}`,
          );
        }
        continue;
      }

      // ── Case 3: Has both check-in and check-out ─────────────────────────
      // Auto-calculate OT hours if employee has OT enabled
      if (existing.checkIn && existing.checkOut) {
        let changed = false;

        // The check-out came after this job had already marked the day: undo that.
        if (NO_CHECKOUT.test(existing.notes || "")) {
          existing.notes = existing.notes.replace(NO_CHECKOUT, "");
          existing.status = await resolveStatus(emp._id, existing.checkIn, "present", companyId);
          changed = true;
        }

        // Auto-calculate OT hours: checkout time beyond shift end
        if (emp.otEnabled && shift.endTime && !isOther(existing)) {
          const endMins = shiftEndMinutes(shift);
          const coIST = new Date(existing.checkOut.getTime() + IST_OFFSET_MS);
          const coMins = coIST.getUTCHours() * 60 + coIST.getUTCMinutes();
          if (coMins > endMins) {
            const autoOT = parseFloat(((coMins - endMins) / 60).toFixed(2));
            // Only update if meaningfully different from stored value
            if (Math.abs((existing.overtime || 0) - autoOT) >= 0.01) {
              existing.overtime = autoOT;
              changed = true;
            }
          }
        }

        if (changed) await existing.save();
      }
    }
  }
}

async function runAutoMark(onlyCompany) {
  console.log("[AutoMark] Running attendance auto-mark job...");

  const istNow = nowIST();
  const istMinutes = istNow.getUTCHours() * 60 + istNow.getUTCMinutes();

  // Always process yesterday (day is fully over, no time restriction)
  const yesterdayIST = new Date(istNow);
  yesterdayIST.setUTCDate(yesterdayIST.getUTCDate() - 1);
  const yesterdayDate = toISTMidnight(yesterdayIST);

  const todayDate = toISTMidnight(istNow);

  console.log(
    `[AutoMark] Processing yesterday: ${yesterdayDate.toISOString().slice(0, 10)}`,
  );
  await processDate(yesterdayDate, 1440 + istMinutes, onlyCompany);

  console.log(
    `[AutoMark] Processing today: ${todayDate.toISOString().slice(0, 10)}`,
  );
  await processDate(todayDate, istMinutes, onlyCompany);

  console.log("[AutoMark] Done.");
}

function startAttendanceAutoMarkJob() {
  // Run every hour — if server restarts, next tick catches missed days
  cron.schedule("0 * * * *", () => runAutoMark(), { timezone: "UTC" });
  console.log(
    "[AutoMark] Scheduled attendance auto-mark job (runs every hour)",
  );

  // Run once on startup to catch anything missed while server was down
  runAutoMark().catch((err) =>
    console.error("[AutoMark] Startup run failed:", err),
  );
}

module.exports = { startAttendanceAutoMarkJob, runAutoMark, processDate };
