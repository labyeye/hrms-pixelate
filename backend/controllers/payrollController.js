const asyncHandler = require("express-async-handler");
const { pfBreakdown, pfOnWage } = require("../utils/pf");
const Payroll = require("../models/Payroll");
const Employee = require("../models/Employee");
const Attendance = require("../models/Attendance");
const DeductionRule = require("../models/DeductionRule");
const Transaction = require("../models/Transaction");
const Loan = require("../models/Loan");
const { safePagination } = require("../middleware/validate");
const { sendSalaryPaid } = require("../services/whatsappService");
const { generatePayslipPdf } = require("../services/pdfService");
const Setting = require("../models/Setting");
const { getEffectiveShift } = require("../utils/shiftUtils");
const { halfHolidayLookup, workWindow } = require("../utils/halfHoliday");

const PAYROLL_STATUS = ["processed", "paid", "cancelled"];

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000; // UTC+5:30

const getPayrolls = asyncHandler(async (req, res) => {
  const { page, limit, skip } = safePagination(req.query, 50, 5000);
  const { month, year, employeeId, status } = req.query;

  const filter = { company: req.user.company };
  if (month) {
    const m = parseInt(month);
    if (!isNaN(m)) filter.month = m;
  }
  if (year) {
    const y = parseInt(year);
    if (!isNaN(y)) filter.year = y;
  }
  if (status && PAYROLL_STATUS.includes(status)) filter.status = status;

  if (employeeId) {
    const emp = await Employee.findOne({
      _id: employeeId,
      company: req.user.company,
    });
    if (!emp) return res.json({ success: true, data: [], total: 0 });
    filter.employee = employeeId;
  }

  const total = await Payroll.countDocuments(filter);
  const payrolls = await Payroll.find(filter)
    .populate({
      path: "employee",
      select: "firstName lastName employeeId designation phone avatar",
      populate: { path: "department", select: "name" },
    })
    .sort({ year: -1, month: -1 })
    .skip(skip)
    .limit(limit);

  res.json({
    success: true,
    data: payrolls,
    total,
    page,
    pages: Math.ceil(total / limit),
  });
});

function getWorkingDays(startDate, endDate, workDaysPerWeek) {
  const days = workDaysPerWeek ?? 6;
  let count = 0;
  const cur = new Date(startDate);
  cur.setHours(0, 0, 0, 0);
  const end = new Date(endDate);
  end.setHours(0, 0, 0, 0);
  while (cur <= end) {
    const dow = cur.getDay();
    if (days >= 7) count++;
    else if (days >= 6 && dow >= 1 && dow <= 6) count++;
    else if (dow >= 1 && dow <= 5) count++;
    cur.setDate(cur.getDate() + 1);
  }
  return count || 1;
}

// Returns the attendance date range used to calculate payroll for month/year.
// Default is the calendar month; if the company has a custom salary cycle
// configured, the period instead runs from salaryCycleStartDay of the
// previous month through salaryCycleEndDay of the target month.
function getPayPeriod(y, m, settings) {
  if (
    settings?.salaryMode === "custom" &&
    settings.salaryCycleStartDay &&
    settings.salaryCycleEndDay
  ) {
    const startDay = Math.min(31, Math.max(1, settings.salaryCycleStartDay));
    const endDay = Math.min(31, Math.max(1, settings.salaryCycleEndDay));
    return {
      startDate: new Date(y, m - 2, startDay),
      endDate: new Date(y, m - 1, endDay, 23, 59, 59),
    };
  }
  return {
    startDate: new Date(y, m - 1, 1),
    endDate: new Date(y, m, 0, 23, 59, 59),
  };
}

function parseTime(timeStr) {
  const [h, m] = (timeStr || "00:00").split(":").map(Number);
  return { hour: h || 0, minute: m || 0 };
}

const processPayroll = asyncHandler(async (req, res) => {
  const { month, year, employeeIds, employees: empIds, force } = req.body;
  const m = parseInt(month),
    y = parseInt(year);
  if (isNaN(m) || m < 1 || m > 12 || isNaN(y) || y < 2000 || y > 2100) {
    res.status(400);
    throw new Error("Valid month (1-12) and year are required");
  }

  const empFilter = { company: req.user.company, status: "active" };
  const idList = employeeIds || empIds;
  if (Array.isArray(idList) && idList.length > 0) {
    empFilter._id = { $in: idList };
  }
  const employees = await Employee.find(empFilter).populate("shift");

  const deductionRule = await DeductionRule.findOne({
    company: req.user.company,
  });
  const settings = await Setting.findOne({ company: req.user.company });

  const { startDate, endDate } = getPayPeriod(y, m, settings);

  // force=true (Regenerate): undo what the previous run consumed, delete it, then
  // recompute from attendance up to today. Paid payrolls are never touched.
  const legacyLoanBlocked = [];
  if (force) {
    const empIds = employees.map((e) => e._id);
    let old = await Payroll.find({
      company: req.user.company,
      month: m,
      year: y,
      employee: { $in: empIds },
      status: { $ne: "paid" },
    });
    // Old payrolls that took a loan EMI but did not record which loan can't be
    // reversed safely (regenerating would deduct the EMI twice) - leave them alone.
    legacyLoanBlocked.push(
      ...old.filter(
        (po) => po.loanDeduction > 0 && !(po.loanApplications || []).length,
      ),
    );
    old = old.filter((po) => !legacyLoanBlocked.includes(po));
    for (const po of old) {
      // 1. Give back loan EMIs taken by that run.
      for (const la of po.loanApplications || []) {
        if (!la.loan || !(la.amount > 0)) continue;
        const loan = await Loan.findById(la.loan);
        if (!loan) continue;
        loan.remainingBalance += la.amount;
        if (la.cleared && loan.status === "cleared") {
          loan.status = "active";
          loan.clearedOn = undefined;
        }
        await loan.save();
        await Employee.findByIdAndUpdate(po.employee, {
          $inc: { loanBalance: la.amount },
        });
      }
      // 2. Re-open the bonuses/penalties/OT it marked applied.
      if (po.appliedTransactions?.length) {
        await Transaction.updateMany(
          { _id: { $in: po.appliedTransactions }, status: "applied" },
          { status: "pending" },
        );
      } else {
        // Payroll created before tracking existed: reopen that period's applied items.
        await Transaction.updateMany(
          {
            employee: po.employee,
            company: req.user.company,
            status: "applied",
            date: { $gte: po.payPeriodStart, $lte: po.payPeriodEnd },
          },
          { status: "pending" },
        );
      }
    }
    await Payroll.deleteMany({ _id: { $in: old.map((o) => o._id) } });
  }

  const payrolls = [];
  const skipped = []; // reported back so HR sees who got no payroll and why
  for (const po of legacyLoanBlocked) {
    const e = employees.find((x) => String(x._id) === String(po.employee));
    skipped.push({
      employee: po.employee,
      name: e ? `${e.firstName} ${e.lastName}` : "",
      reason:
        "Not regenerated: this payroll has a loan EMI from before regeneration tracking. Adjust manually (edit the payroll).",
    });
  }

  // One query per collection for the whole run (was 4 sequential queries per employee).
  const empIdList = employees.map((e) => e._id);
  const [existingRows, attRows, txRows, loanRows] = await Promise.all([
    Payroll.find({ employee: { $in: empIdList }, month: m, year: y })
      .select("employee status")
      .lean(),
    Attendance.find({
      employee: { $in: empIdList },
      date: { $gte: startDate, $lte: endDate },
    }),
    Transaction.find({
      employee: { $in: empIdList },
      company: req.user.company,
      status: "pending",
      date: { $gte: startDate, $lte: endDate },
    }),
    Loan.find({
      employee: { $in: empIdList },
      company: req.user.company,
      status: "active",
    }),
  ]);
  const groupByEmployee = (rows) => {
    const map = new Map();
    for (const r of rows) {
      const k = String(r.employee);
      if (!map.has(k)) map.set(k, []);
      map.get(k).push(r);
    }
    return map;
  };
  const alreadyProcessed = new Set(existingRows.map((r) => String(r.employee)));
  const existingStatus = new Map(existingRows.map((r) => [String(r.employee), r.status]));
  const legacyIds = new Set(legacyLoanBlocked.map((po) => String(po.employee)));
  const attByEmp = groupByEmployee(attRows);
  const txByEmp = groupByEmployee(txRows);
  const loansByEmp = groupByEmployee(loanRows);
  const halfHolidayOf = await halfHolidayLookup(req.user.company, startDate, endDate);

  for (const emp of employees) {
    if (alreadyProcessed.has(String(emp._id))) {
      // Say why nobody was recalculated, instead of silently keeping the old payroll.
      if (!legacyIds.has(String(emp._id))) {
        skipped.push({
          employee: emp._id,
          name: `${emp.firstName} ${emp.lastName}`,
          reason:
            existingStatus.get(String(emp._id)) === "paid"
              ? "Already marked paid, so it was not recalculated. Paid payrolls are never changed."
              : "Payroll already exists for this month. Use Regenerate to recalculate it from the latest attendance.",
        });
      }
      continue;
    }

    const attendances = attByEmp.get(String(emp._id)) || [];

    if (attendances.length === 0) {
      skipped.push({
        employee: emp._id,
        name: `${emp.firstName} ${emp.lastName}`,
        reason: "No attendance records in the pay period",
      });
      continue;
    }

    const workDaysPerWeek = emp.workDaysPerWeek ?? 6;
    const workingDays = getWorkingDays(startDate, endDate, workDaysPerWeek);
    const pfInfo = pfBreakdown(emp.salary ?? 0, emp.pfEnabled);
    const salary = pfInfo.grossSalary; // CTC minus employer PF when PF is on
    const dailyRate = workingDays > 0 ? salary / workingDays : 0;

    const empShift = getEffectiveShift(emp);
    let shiftH, shiftM, shiftEndH, shiftEndM;

    if (empShift?.startTime) {
      const s = parseTime(empShift.startTime);
      shiftH = s.hour;
      shiftM = s.minute;
    } else {
      shiftH = deductionRule?.shiftStartHour ?? 9;
      shiftM = deductionRule?.shiftStartMinute ?? 0;
    }

    if (empShift?.endTime) {
      const e = parseTime(empShift.endTime);
      shiftEndH = e.hour;
      shiftEndM = e.minute;
    } else {
      shiftEndH = deductionRule?.shiftEndHour ?? 18;
      shiftEndM = deductionRule?.shiftEndMinute ?? 0;
    }

    // Hours-based payroll: earnedSalary = totalHoursWorked × hourlyRate
    const otEnabled = emp.otEnabled === true;
    // otRate is a multiplier (e.g. 1.5 = time-and-a-half). Default 1x if not set.
    const otMultiplier = emp.otRate && emp.otRate > 0 ? emp.otRate : 1;
    const shiftTotalMins = shiftEndH * 60 + shiftEndM - (shiftH * 60 + shiftM);
    const shiftHoursPerDay = shiftTotalMins > 0 ? shiftTotalMins / 60 : 8;
    const hourlyRate = dailyRate / shiftHoursPerDay;

    let presentDays = 0,
      leaveDays = 0,
      halfDayCount = 0,
      lateCount = 0,
      lateHoursLost = 0,
      absentCount = 0,
      totalWorkHours = 0,
      attendanceOTHours = 0;

    for (const a of attendances) {
      if (a.status === "holiday" || a.status === "weekend") continue;
      // Half-day holiday: the free half is paid, so only half a day can be lost.
      const half = halfHolidayOf(emp, a.date);
      const dayPart = half ? 0.5 : 1;
      if (a.status === "on_leave") {
        leaveDays++;
        // If salary should be deducted for this leave (unpaid), count as absent
        if (a.leaveDeductSalary !== false) {
          absentCount += dayPart;
          if (half) totalWorkHours += shiftHoursPerDay / 2;
        } else {
          // Paid leave: count as present with full shift hours
          presentDays++;
          totalWorkHours += shiftHoursPerDay;
        }
        continue;
      }
      if (a.status === "absent") {
        if (half) totalWorkHours += shiftHoursPerDay / 2;
        if (!a.approvalPending) absentCount += dayPart; // pending approval is not an absence yet
        continue;
      }

      if (a.status === "half_day") {
        // Credit full shift hours; halfDayDeduction subtracts half below — shown explicitly.
        halfDayCount += dayPart;
        presentDays++;
        totalWorkHours += shiftHoursPerDay;
        if (a.overtime && a.overtime > 0) attendanceOTHours += a.overtime;
        continue;
      }

      // Reconstruct IST midnight from the attendance date regardless of whether it
      // was stored as IST midnight (18:30 UTC) or UTC midnight (00:00 UTC).
      const istDate = new Date(new Date(a.date).getTime() + IST_OFFSET_MS);
      const istMidnight =
        Date.UTC(
          istDate.getUTCFullYear(),
          istDate.getUTCMonth(),
          istDate.getUTCDate(),
        ) - IST_OFFSET_MS;
      const shiftStartUTC = new Date(
        istMidnight + (shiftH * 60 + shiftM) * 60_000,
      );
      const shiftWindow = workWindow(shiftH * 60 + shiftM, shiftEndH * 60 + shiftEndM);
      const work = workWindow(shiftH * 60 + shiftM, shiftEndH * 60 + shiftEndM, half);
      const workStartMs = istMidnight + work.start * 60_000;
      const freeAtEndMs = (shiftWindow.end - work.end) * 60_000; // paid without working
      const shiftEndUTC = new Date(
        istMidnight + (shiftEndH * 60 + shiftEndM) * 60_000,
      );

      if (a.checkIn && a.checkOut) {
        const rawIn = new Date(a.checkIn).getTime();
        const rawOut = new Date(a.checkOut).getTime();
        const shiftEndMs = shiftEndUTC.getTime();

        // Credit from shift start (not actual check-in) so late deduction
        // shows as an explicit line item rather than silently reducing earnedBasic.
        const effectiveFrom = shiftStartUTC.getTime();
        // Regular hours capped at shift end; OT tracked separately below.
        const effectiveOut = Math.min(rawOut + freeAtEndMs, shiftEndMs);
        const fullHours = Math.max(
          0,
          (effectiveOut - effectiveFrom) / 3_600_000,
        );
        totalWorkHours += fullHours;
        presentDays++;

        // Always recalculate OT fresh from actual punch times — never trust the stored
        // a.overtime field (it may be stale from a previous buggy auto-calculation).
        if (otEnabled && rawOut > shiftEndMs) {
          attendanceOTHours += (rawOut - shiftEndMs) / 3_600_000;
        }

        if ((a.status === "late" && !a.approvalPending)) {
          lateCount++;
          // Hours lost = time between shift start and actual check-in
          const hoursLate = Math.max(
            0,
            (rawIn - workStartMs) / 3_600_000,
          );
          lateHoursLost += hoursLate;
        }
      } else if (a.checkIn) {
        // Checked in but no checkout — credit full shift hours; track late hours.
        totalWorkHours += shiftHoursPerDay;
        presentDays++;
        if (a.overtime > 0) attendanceOTHours += a.overtime;

        if ((a.status === "late" && !a.approvalPending)) {
          lateCount++;
          const rawIn = new Date(a.checkIn).getTime();
          const hoursLate = Math.max(
            0,
            (rawIn - workStartMs) / 3_600_000,
          );
          lateHoursLost += hoursLate;
        }
      } else if (["present", "late"].includes(a.status)) {
        // Manual attendance without punch times — use full shift hours, no late tracking
        totalWorkHours += shiftHoursPerDay;
        presentDays++;
        if ((a.status === "late" && !a.approvalPending)) lateCount++;
        if (a.overtime > 0) attendanceOTHours += a.overtime;
      }
    }

    // Absent deduction: 1 full daily rate per explicitly absent-marked day.
    const absentDeduction = parseFloat((absentCount * dailyRate).toFixed(2));

    // earnedSalary = actual hours earned + absent days credit (inflated so absentDeduction
    // can be shown as an explicit column without changing net salary).
    const hoursEarned = Math.max(
      0,
      parseFloat((totalWorkHours * hourlyRate).toFixed(2)),
    );
    const earnedSalary = parseFloat((hoursEarned + absentDeduction).toFixed(2));

    // Half-day deduction: daily rate × 0.5 per half-day record (credited full hours above).
    const halfDayDeduction = parseFloat(
      (halfDayCount * dailyRate * 0.5).toFixed(2),
    );

    // Late deduction = hours-lost pay + optional rule fine per occurrence.
    let lateDeduction = parseFloat((lateHoursLost * hourlyRate).toFixed(2));
    if (
      deductionRule &&
      lateCount > 0 &&
      deductionRule.lateDeductionAmount > 0
    ) {
      const ruleFine =
        deductionRule.lateDeductionType === "percent"
          ? lateCount * dailyRate * (deductionRule.lateDeductionAmount / 100)
          : lateCount * deductionRule.lateDeductionAmount;
      lateDeduction += parseFloat(ruleFine.toFixed(2));
    }

    const earlyCheckoutDeduction = 0;

    const pendingTx = txByEmp.get(String(emp._id)) || [];

    let totalAllowances = 0;
    let totalBonus = 0;
    let totalPenalties = 0;
    let totalOT = 0;
    let totalOTHours = 0;
    const txIds = [];
    for (const tx of pendingTx) {
      if (tx.type === "allowance") totalAllowances += tx.amount;
      else if (tx.type === "bonus") totalBonus += tx.amount;
      else if (tx.type === "penalty") totalPenalties += tx.amount;
      else if (tx.type === "overtime") {
        totalOT += tx.amount;
        totalOTHours += tx.hours || 0;
      }
      txIds.push(tx._id);
    }

    const activeLoans = loansByEmp.get(String(emp._id)) || [];

    let loanDeduction = 0;
    const loanUpdates = [];

    const shiftHours = shiftTotalMins > 0 ? shiftTotalMins / 60 : 8;
    const otHourlyRate = (dailyRate / shiftHours) * otMultiplier;
    const attendanceOTPay = parseFloat(
      (attendanceOTHours * otHourlyRate).toFixed(2),
    );
    const grossSalary =
      earnedSalary + totalAllowances + totalBonus + totalOT + attendanceOTPay;
    const preDeductions =
      lateDeduction +
      halfDayDeduction +
      absentDeduction +
      earlyCheckoutDeduction +
      totalPenalties;
    const pfDeduction = emp.pfEnabled ? pfOnWage(earnedSalary - absentDeduction) : 0;
    let salaryAfterDeductions = Math.max(0, grossSalary - preDeductions - pfDeduction);

    for (const loan of activeLoans) {
      if (loan.remainingBalance <= 0) continue;

      const emi = Math.min(
        loan.monthlyEmi || loan.remainingBalance,
        loan.remainingBalance,
        salaryAfterDeductions,
      );
      if (emi <= 0) continue;

      loanDeduction += emi;
      salaryAfterDeductions -= emi;

      const newBalance = Math.max(0, loan.remainingBalance - emi);
      loanUpdates.push({
        id: loan._id,
        amount: emi,
        newBalance,
        cleared: newBalance === 0,
      });
    }

    const totalDeductions = preDeductions + pfDeduction + loanDeduction;
    const netSalary = Math.max(0, grossSalary - totalDeductions);

    payrolls.push({
      company: req.user.company,
      employee: emp._id,
      month: m,
      year: y,
      payPeriodStart: startDate,
      payPeriodEnd: endDate,
      basicSalary: salary,
      earnedBasic: earnedSalary,
      totalWorkHours: parseFloat(totalWorkHours.toFixed(2)),
      hourlyRate: parseFloat(hourlyRate.toFixed(4)),
      otherAllowances: totalAllowances,
      bonusAmount: totalBonus,
      otPay: attendanceOTPay + totalOT,
      grossSalary,
      pf: pfDeduction,
      employerPf: emp.pfEnabled ? pfOnWage(earnedSalary - absentDeduction) : 0,
      lateDeductionAmount: lateDeduction,
      halfDayDeduction: halfDayDeduction,
      absentDays: absentCount,
      absentDeduction: absentDeduction,
      earlyCheckoutDeduction: 0,
      penaltyAmount: totalPenalties,
      loanDeduction,
      appliedTransactions: txIds,
      loanApplications: loanUpdates.map((u) => ({
        loan: u.id,
        amount: u.amount,
        cleared: u.cleared,
      })),
      otherDeductions: preDeductions,
      totalDeductions,
      netSalary,
      workingDays,
      presentDays,
      leaveDays,
      weeklyOffDays: 0,
      overtimeHours: attendanceOTHours + totalOTHours,
      status: "processed",
      processedBy: req.user._id,
    });

    for (const u of loanUpdates) {
      await Loan.findByIdAndUpdate(u.id, {
        remainingBalance: u.newBalance,
        ...(u.cleared ? { status: "cleared", clearedOn: new Date() } : {}),
      });
    }
    if (loanUpdates.length) {
      const newTotalLoan = activeLoans.reduce((sum, l) => {
        const upd = loanUpdates.find((u) => String(u.id) === String(l._id));
        return sum + (upd ? upd.newBalance : l.remainingBalance);
      }, 0);
      await Employee.findByIdAndUpdate(emp._id, { loanBalance: newTotalLoan });
    }

    if (txIds.length) {
      await Transaction.updateMany(
        { _id: { $in: txIds } },
        { status: "applied" },
      );
    }
  }

  if (payrolls.length) {
    await Payroll.insertMany(payrolls);
  }
  res.json({
    success: true,
    message: `${payrolls.length} payroll${payrolls.length === 1 ? "" : "s"} processed${
      skipped.length ? `, ${skipped.length} skipped` : ""
    }`,
    skipped,
  });
});

const updatePayroll = asyncHandler(async (req, res) => {
  const payroll = await Payroll.findOne({
    _id: req.params.id,
    company: req.user.company,
  });
  if (!payroll) {
    res.status(404);
    throw new Error("Payroll not found");
  }

  const allowed = [
    "basicSalary",
    "hra",
    "da",
    "ta",
    "grossSalary",
    "pf",
    "esi",
    "tds",
    "totalDeductions",
    "netSalary",
    "workingDays",
    "presentDays",
    "status",
  ];
  for (const key of allowed) {
    if (req.body[key] !== undefined) payroll[key] = req.body[key];
  }

  await payroll.save();
  res.json({ success: true, data: payroll });
});

const PAYSLIP_POPULATE = {
  path: "employee",
  select:
    "firstName lastName employeeId designation phone salary department bankName bankAccount panNumber uanNumber user email",
  populate: { path: "department", select: "name" },
};

// The designed payslip PDF: HR for anyone in the company, an employee only for their own.
const downloadPayslip = asyncHandler(async (req, res) => {
  const payroll = await Payroll.findOne({
    _id: req.params.id,
    company: req.user.company,
  }).populate(PAYSLIP_POPULATE);
  const emp = payroll?.employee;
  const allowed =
    emp &&
    (["super_admin", "hr_manager"].includes(req.user.role) ||
      String(emp.user) === String(req.user._id));
  if (!allowed) {
    res.status(404);
    throw new Error("Payslip not found");
  }
  const setting = await Setting.findOne({ company: req.user.company }).lean();
  const pdf = await generatePayslipPdf(payroll.toObject(), emp, setting || {});
  res.type("application/pdf").send(Buffer.from(pdf));
});

const markPaid = asyncHandler(async (req, res) => {
  const { paymentMode } = req.body;

  const payroll = await Payroll.findOne({
    _id: req.params.id,
    company: req.user.company,
  }).populate(PAYSLIP_POPULATE);
  if (!payroll) {
    res.status(404);
    throw new Error("Payroll not found");
  }

  payroll.status = "paid";
  payroll.paidAt = new Date();
  if (paymentMode) payroll.paymentMode = paymentMode;
  await payroll.save();

  if (payroll.employee?.phone) {
    (async () => {
      try {
        const months = [
          "Jan",
          "Feb",
          "Mar",
          "Apr",
          "May",
          "Jun",
          "Jul",
          "Aug",
          "Sep",
          "Oct",
          "Nov",
          "Dec",
        ];
        const period = `${months[(payroll.month || 1) - 1]} ${payroll.year}`;
        const setting = await Setting.findOne({ company: req.user.company }).lean();
        const pdfBuffer = await generatePayslipPdf(
          payroll.toObject(),
          payroll.employee,
          setting || {},
        );
        await sendSalaryPaid(
          payroll.employee.phone,
          {
            firstName: payroll.employee.firstName,
            period,
            basicSalary: payroll.basicSalary,
            allowances: (payroll.otherAllowances || 0) + (payroll.bonusAmount || 0),
            otPay: payroll.otPay || 0,
            grossSalary: payroll.grossSalary,
            totalDeductions: payroll.totalDeductions,
            netSalary: payroll.netSalary,
            presentDays: payroll.presentDays,
            workingDays: payroll.workingDays,
            paymentMode: paymentMode || "Bank Transfer",
            paidOn: payroll.paidAt,
          },
          req.user.company,
          pdfBuffer,
        );
      } catch (err) {
        console.error("[Payroll] WA sendSalaryPaid failed:", err.message);
      }
    })();
  } else {
    console.warn(
      `[Payroll] No phone for employee ${payroll.employee?._id} — WA skipped`,
    );
  }

  res.json({ success: true, data: payroll });
});

const bulkMarkPaid = asyncHandler(async (req, res) => {
  const { month, year, paymentMode } = req.body;
  const m = parseInt(month),
    y = parseInt(year);

  const payrolls = await Payroll.find({
    company: req.user.company,
    month: m,
    year: y,
    status: "processed",
  }).populate(PAYSLIP_POPULATE);

  if (!payrolls.length) {
    return res.json({ success: true, message: "0 payrolls marked as paid" });
  }

  const paidAt = new Date();
  const months = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ];
  const period = `${months[m - 1]} ${y}`;

  await Payroll.updateMany(
    { _id: { $in: payrolls.map((p) => p._id) } },
    {
      $set: { status: "paid", paidAt, ...(paymentMode ? { paymentMode } : {}) },
    },
  );

  // Fire WA notifications with PDF (non-blocking)
  (async () => {
    try {
      const setting = await Setting.findOne({ company: req.user.company }).lean();
      for (const payroll of payrolls) {
        if (!payroll.employee?.phone) continue;
        try {
          const pdfBuffer = await generatePayslipPdf(
            payroll.toObject(),
            payroll.employee,
            setting || {},
          );
          await sendSalaryPaid(
            payroll.employee.phone,
            {
              firstName: payroll.employee.firstName,
              period,
              basicSalary: payroll.basicSalary,
              allowances: (payroll.otherAllowances || 0) + (payroll.bonusAmount || 0),
              otPay: payroll.otPay || 0,
              grossSalary: payroll.grossSalary,
              totalDeductions: payroll.totalDeductions,
              netSalary: payroll.netSalary,
              presentDays: payroll.presentDays,
              workingDays: payroll.workingDays,
              paymentMode: paymentMode || "Bank Transfer",
              paidOn: paidAt,
            },
            req.user.company,
            pdfBuffer,
          );
        } catch (err) {
          console.error(
            `[Payroll] WA bulk notify failed for ${payroll.employee._id}:`,
            err.message,
          );
        }
      }
    } catch (err) {
      console.error("[Payroll] WA bulk notify setup failed:", err.message);
    }
  })();

  res.json({
    success: true,
    message: `${payrolls.length} payrolls marked as paid`,
  });
});

const getMyPayrolls = asyncHandler(async (req, res) => {
  let emp = await Employee.findOne({
    user: req.user._id,
    company: req.user.company,
  });
  if (!emp && req.user.email && req.user.company) {
    emp = await Employee.findOne({
      email: req.user.email.toLowerCase(),
      company: req.user.company,
    });
    if (emp) {
      await Employee.findByIdAndUpdate(emp._id, { user: req.user._id });
    }
  }
  if (!emp) return res.json({ success: true, data: [] });

  const { month, year } = req.query;
  const filter = { employee: emp._id, company: req.user.company };
  if (month) filter.month = parseInt(month);
  if (year) filter.year = parseInt(year);

  const payrolls = await Payroll.find(filter).sort({ year: -1, month: -1 });
  res.json({ success: true, data: payrolls });
});

async function buildPayrollPreviews(companyId, m, y, employeeIds) {
  const empFilter = { company: companyId, status: "active" };
  if (Array.isArray(employeeIds) && employeeIds.length > 0) {
    empFilter._id = { $in: employeeIds };
  }
  const [employees, deductionRule, settings] = await Promise.all([
    Employee.find(empFilter).populate("shift"),
    DeductionRule.findOne({ company: companyId }).lean(),
    Setting.findOne({ company: companyId }).lean(),
  ]);

  const { startDate, endDate } = getPayPeriod(y, m, settings);

  // Bulk-load everything once instead of 4 queries per employee.
  const empIds = employees.map((e) => e._id);
  const [allAtt, allTx, allLoans, existing] = await Promise.all([
    Attendance.find({
      employee: { $in: empIds },
      date: { $gte: startDate, $lte: endDate },
    }).lean(),
    Transaction.find({
      employee: { $in: empIds },
      company: companyId,
      status: "pending",
      date: { $gte: startDate, $lte: endDate },
    }).lean(),
    Loan.find({
      employee: { $in: empIds },
      company: companyId,
      status: "active",
    }).lean(),
    Payroll.find({ employee: { $in: empIds }, month: m, year: y })
      .select("employee")
      .lean(),
  ]);
  const groupBy = (rows) => {
    const map = new Map();
    for (const r of rows) {
      const k = String(r.employee);
      if (!map.has(k)) map.set(k, []);
      map.get(k).push(r);
    }
    return map;
  };
  const attByEmp = groupBy(allAtt);
  const txByEmp = groupBy(allTx);
  const loansByEmp = groupBy(allLoans);
  const halfHolidayOf = await halfHolidayLookup(companyId, startDate, endDate);
  const processedSet = new Set(existing.map((r) => String(r.employee)));

  const previews = [];

  for (const emp of employees) {
    const attendances = attByEmp.get(String(emp._id)) || [];

    if (attendances.length === 0) continue;

    const workDaysPerWeek = emp.workDaysPerWeek ?? 6;
    const workingDays = getWorkingDays(startDate, endDate, workDaysPerWeek);
    const pfInfo = pfBreakdown(emp.salary ?? 0, emp.pfEnabled);
    const salary = pfInfo.grossSalary; // CTC minus employer PF when PF is on
    const dailyRate = workingDays > 0 ? salary / workingDays : 0;

    const empShift = getEffectiveShift(emp);
    let shiftH, shiftM, shiftEndH, shiftEndM;
    if (empShift?.startTime) {
      const s = parseTime(empShift.startTime);
      shiftH = s.hour;
      shiftM = s.minute;
    } else {
      shiftH = deductionRule?.shiftStartHour ?? 9;
      shiftM = deductionRule?.shiftStartMinute ?? 0;
    }
    if (empShift?.endTime) {
      const e = parseTime(empShift.endTime);
      shiftEndH = e.hour;
      shiftEndM = e.minute;
    } else {
      shiftEndH = deductionRule?.shiftEndHour ?? 18;
      shiftEndM = deductionRule?.shiftEndMinute ?? 0;
    }

    const otEnabled = emp.otEnabled === true;
    const otMultiplier = emp.otRate && emp.otRate > 0 ? emp.otRate : 1;
    const shiftTotalMins = shiftEndH * 60 + shiftEndM - (shiftH * 60 + shiftM);
    const shiftHoursPerDay = shiftTotalMins > 0 ? shiftTotalMins / 60 : 8;
    const hourlyRate = dailyRate / shiftHoursPerDay;

    let presentDays = 0,
      leaveDays = 0,
      halfDayCount = 0,
      lateCount = 0,
      lateHoursLost = 0,
      absentCount = 0,
      totalWorkHours = 0,
      attendanceOTHours = 0;

    for (const a of attendances) {
      if (a.status === "holiday" || a.status === "weekend") continue;
      // Half-day holiday: the free half is paid, so only half a day can be lost.
      const half = halfHolidayOf(emp, a.date);
      const dayPart = half ? 0.5 : 1;
      if (a.status === "on_leave") {
        leaveDays++;
        if (a.leaveDeductSalary !== false) {
          absentCount += dayPart;
          if (half) totalWorkHours += shiftHoursPerDay / 2;
        } else {
          presentDays++;
          totalWorkHours += shiftHoursPerDay;
        }
        continue;
      }
      if (a.status === "absent") {
        if (half) totalWorkHours += shiftHoursPerDay / 2;
        if (!a.approvalPending) absentCount += dayPart; // pending approval is not an absence yet
        continue;
      }
      if (a.status === "half_day") {
        halfDayCount += dayPart;
        presentDays++;
        totalWorkHours += shiftHoursPerDay;
        if (a.overtime > 0) attendanceOTHours += a.overtime;
        continue;
      }
      const istDate = new Date(new Date(a.date).getTime() + IST_OFFSET_MS);
      const istMidnight =
        Date.UTC(
          istDate.getUTCFullYear(),
          istDate.getUTCMonth(),
          istDate.getUTCDate(),
        ) - IST_OFFSET_MS;
      const shiftStartUTC = new Date(
        istMidnight + (shiftH * 60 + shiftM) * 60_000,
      );
      const shiftWindow = workWindow(shiftH * 60 + shiftM, shiftEndH * 60 + shiftEndM);
      const work = workWindow(shiftH * 60 + shiftM, shiftEndH * 60 + shiftEndM, half);
      const workStartMs = istMidnight + work.start * 60_000;
      const freeAtEndMs = (shiftWindow.end - work.end) * 60_000; // paid without working
      const shiftEndUTC = new Date(
        istMidnight + (shiftEndH * 60 + shiftEndM) * 60_000,
      );

      if (a.checkIn && a.checkOut) {
        const rawIn = new Date(a.checkIn).getTime();
        const rawOut = new Date(a.checkOut).getTime();
        const shiftEndMs = shiftEndUTC.getTime();
        const effectiveFrom = shiftStartUTC.getTime();
        const effectiveOut = Math.min(rawOut + freeAtEndMs, shiftEndMs);
        totalWorkHours += Math.max(
          0,
          (effectiveOut - effectiveFrom) / 3_600_000,
        );
        presentDays++;
        if (otEnabled && rawOut > shiftEndMs)
          attendanceOTHours += (rawOut - shiftEndMs) / 3_600_000;
        if ((a.status === "late" && !a.approvalPending)) {
          lateCount++;
          lateHoursLost += Math.max(
            0,
            (rawIn - workStartMs) / 3_600_000,
          );
        }
      } else if (a.checkIn) {
        totalWorkHours += shiftHoursPerDay;
        presentDays++;
        if (a.overtime > 0) attendanceOTHours += a.overtime;
        if ((a.status === "late" && !a.approvalPending)) {
          lateCount++;
          lateHoursLost += Math.max(
            0,
            (new Date(a.checkIn).getTime() - workStartMs) / 3_600_000,
          );
        }
      } else if (["present", "late"].includes(a.status)) {
        totalWorkHours += shiftHoursPerDay;
        presentDays++;
        if ((a.status === "late" && !a.approvalPending)) lateCount++;
        if (a.overtime > 0) attendanceOTHours += a.overtime;
      }
    }

    const absentDeduction = parseFloat((absentCount * dailyRate).toFixed(2));
    const hoursEarned = Math.max(
      0,
      parseFloat((totalWorkHours * hourlyRate).toFixed(2)),
    );
    const earnedSalary = parseFloat((hoursEarned + absentDeduction).toFixed(2));
    const halfDayDeduction = parseFloat(
      (halfDayCount * dailyRate * 0.5).toFixed(2),
    );
    let lateDeduction = parseFloat((lateHoursLost * hourlyRate).toFixed(2));
    if (
      deductionRule &&
      lateCount > 0 &&
      deductionRule.lateDeductionAmount > 0
    ) {
      const ruleFine =
        deductionRule.lateDeductionType === "percent"
          ? lateCount * dailyRate * (deductionRule.lateDeductionAmount / 100)
          : lateCount * deductionRule.lateDeductionAmount;
      lateDeduction += parseFloat(ruleFine.toFixed(2));
    }

    const pendingTx = txByEmp.get(String(emp._id)) || [];
    let totalAllowances = 0,
      totalBonus = 0,
      totalPenalties = 0,
      totalOT = 0,
      totalOTHours = 0;
    for (const tx of pendingTx) {
      if (tx.type === "allowance") totalAllowances += tx.amount;
      else if (tx.type === "bonus") totalBonus += tx.amount;
      else if (tx.type === "penalty") totalPenalties += tx.amount;
      else if (tx.type === "overtime") {
        totalOT += tx.amount;
        totalOTHours += tx.hours || 0;
      }
    }

    const activeLoans = loansByEmp.get(String(emp._id)) || [];
    let loanDeduction = 0;
    const shiftHours = shiftTotalMins > 0 ? shiftTotalMins / 60 : 8;
    const otHourlyRate = (dailyRate / shiftHours) * otMultiplier;
    const attendanceOTPay = parseFloat(
      (attendanceOTHours * otHourlyRate).toFixed(2),
    );
    const grossSalary =
      earnedSalary + totalAllowances + totalBonus + totalOT + attendanceOTPay;
    const preDeductions =
      lateDeduction + halfDayDeduction + absentDeduction + totalPenalties;
    const pfDeduction = emp.pfEnabled ? pfOnWage(earnedSalary - absentDeduction) : 0;
    let salaryAfterDeductions = Math.max(0, grossSalary - preDeductions - pfDeduction);
    for (const loan of activeLoans) {
      if (loan.remainingBalance <= 0) continue;
      const emi = Math.min(
        loan.monthlyEmi || loan.remainingBalance,
        loan.remainingBalance,
        salaryAfterDeductions,
      );
      if (emi <= 0) continue;
      loanDeduction += emi;
      salaryAfterDeductions -= emi;
    }
    const totalDeductions = preDeductions + pfDeduction + loanDeduction;
    const netSalary = Math.max(0, grossSalary - totalDeductions);
    const alreadyProcessed = processedSet.has(String(emp._id));

    const elapsedWorkingDays = getWorkingDays(
      startDate,
      new Date(Math.min(endDate.getTime(), Date.now())),
      workDaysPerWeek,
    );

    previews.push({
      employee: {
        _id: emp._id,
        firstName: emp.firstName,
        lastName: emp.lastName,
        employeeId: emp.employeeId,
        designation: emp.designation,
        avatar: emp.avatar, // shown in the dashboard performance table
      },
      month: m,
      year: y,
      payPeriodStart: startDate,
      payPeriodEnd: endDate,
      basicSalary: salary,
      earnedBasic: earnedSalary,
      totalWorkHours: parseFloat(totalWorkHours.toFixed(2)),
      hourlyRate: parseFloat(hourlyRate.toFixed(4)),
      otherAllowances: totalAllowances,
      bonusAmount: totalBonus,
      otPay: attendanceOTPay + totalOT,
      grossSalary,
      pf: pfDeduction,
      halfDayCount,
      lateCount,
      lateDeductionAmount: lateDeduction,
      halfDayDeduction,
      absentDays: absentCount,
      absentDeduction,
      penaltyAmount: totalPenalties,
      loanDeduction,
      totalDeductions,
      netSalary,
      workingDays,
      elapsedWorkingDays,
      salaryToDate: parseFloat(
        Math.min(salary, dailyRate * elapsedWorkingDays).toFixed(2),
      ),
      presentDays,
      leaveDays,
      overtimeHours: parseFloat((attendanceOTHours + totalOTHours).toFixed(2)),
      alreadyProcessed,
    });
  }

  return previews;
}

const previewPayroll = asyncHandler(async (req, res) => {
  const { month, year, employeeIds } = req.body;
  const m = parseInt(month),
    y = parseInt(year);
  if (isNaN(m) || m < 1 || m > 12 || isNaN(y) || y < 2000 || y > 2100) {
    res.status(400);
    throw new Error("Valid month (1-12) and year are required");
  }
  const previews = await buildPayrollPreviews(
    req.user.company,
    m,
    y,
    employeeIds,
  );
  res.json({ success: true, data: previews });
});

const markSlipReceived = asyncHandler(async (req, res) => {
  const { status } = req.body; // "received" | "not_received"
  console.log(
    `[Payroll] markSlipReceived → id=${req.params.id} status=${status} user=${req.user._id}`,
  );
  if (!["received", "not_received"].includes(status)) {
    res.status(400);
    throw new Error("status must be 'received' or 'not_received'");
  }
  const payroll = await Payroll.findOne({
    _id: req.params.id,
    company: req.user.company,
  });
  if (!payroll) {
    console.warn(
      `[Payroll] markSlipReceived → payroll ${req.params.id} not found`,
    );
    res.status(404);
    throw new Error("Payroll not found");
  }
  payroll.slipReceived = status;
  payroll.slipReceivedAt = new Date();
  payroll.slipReceivedBy = req.user._id;
  await payroll.save();
  console.log(
    `[Payroll] markSlipReceived ✅ → payroll=${payroll._id} slipReceived=${status}`,
  );
  res.json({ success: true, data: payroll });
});

module.exports = {
  downloadPayslip,
  buildPayrollPreviews,
  getWorkingDays,
  getPayPeriod,
  getPayrolls,
  getMyPayrolls,
  processPayroll,
  previewPayroll,
  updatePayroll,
  markPaid,
  bulkMarkPaid,
  markSlipReceived,
};
