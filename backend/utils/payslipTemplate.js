// Payslip design stored on Setting.payslipTemplate. All positions are PDF points measured from the TOP-LEFT of the
// page; for text, y is the baseline. A null template means "the built-in cheque" (DEFAULT below).

const FIELDS = {
  companyName: "Company name",
  companyAddress: "Company address",
  employeeName: "Employee name",
  employeeId: "Employee ID",
  designation: "Designation",
  department: "Department",
  bankName: "Bank name",
  bankAccount: "Bank account no.",
  panNumber: "PAN",
  uanNumber: "UAN",
  monthYear: "Salary month",
  fromDate: "Period from",
  toDate: "Period to",
  date: "Issue date (DD/MM/YYYY)",
  dateDigits: "Issue date digits (DDMMYYYY)",
  netSalary: "Net salary",
  netWords: "Net salary in words",
  basicSalary: "Basic salary",
  earnedBasic: "Earned basic",
  hra: "HRA",
  da: "DA",
  ta: "TA",
  medicalAllowance: "Medical allowance",
  otherAllowances: "Other allowances",
  bonusAmount: "Bonus",
  otPay: "Overtime pay",
  grossSalary: "Gross salary",
  pf: "PF",
  esi: "ESI",
  tds: "TDS",
  loanDeduction: "Loan EMI",
  absentDeduction: "Absent deduction",
  lateDeductionAmount: "Late deduction",
  halfDayDeduction: "Half-day deduction",
  penaltyAmount: "Penalty",
  otherDeductions: "Other deductions",
  totalDeductions: "Total deductions",
  workingDays: "Working days",
  presentDays: "Present days",
  leaveDays: "Leave days",
  absentDays: "Absent days",
  paymentMode: "Payment mode",
};

// Letter design (Setting.letterTemplate): keys are the ones letterTemplate.letterValues() returns, plus the title.
const LETTER_FIELDS = {
  title: "Letter name",
  date: "Issue date",
  name: "Employee name",
  empId: "Employee ID",
  designation: "Designation",
  department: "Department",
  joiningDate: "Joining date",
  exitDate: "Last working day",
  salary: "Monthly salary",
  ctc: "CTC per year",
  company: "Company name",
  companyAddress: "Company address",
};

const KINDS = ["field", "text", "logo", "line", "body"]; // body: the letter text, letters only
const BG_FILE = /^ps_[a-f0-9]+_[A-Za-z0-9-]+\.(pdf|png|jpg)$/;
const HEX = /^#[0-9a-fA-F]{6}$/;
const MAX_ELEMENTS = 120;

const num = (v, min, max, def) => {
  const n = Number(v);
  return v !== null && v !== "" && Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
};

const field = (name, x, y, over = {}) => ({ kind: "field", field: name, x, y, ...over });

/** The positions the cheque payslip has always used. */
function defaultTemplate(setting = {}) {
  return sanitizePayslipTemplate({
    bg: "cheque",
    elements: [
      field("companyName", 75, 30, { size: 13, bold: true }),
      field("companyAddress", 75, 48, { w: 300 }),
      field("dateDigits", 430, 36, { spacing: 15.5 }),
      field("employeeName", 100, 120),
      field("employeeId", 320, 120),
      field("designation", 435, 120),
      field("netWords", 115, 145),
      field("netSalary", 440, 150, { size: 13, bold: true }),
      field("fromDate", 250, 174),
      field("toDate", 340, 174),
      { kind: "logo", x: setting.chequeLogoX ?? 10, y: setting.chequeLogoY ?? 20, w: setting.chequeLogoW ?? 60 },
    ],
  });
}

/** A plain letterhead: company name + address, logo on the right, date, title, then the letter text. */
function defaultLetterTemplate() {
  return sanitizeLetterTemplate({
    bg: "blank",
    elements: [
      field("company", 50, 60, { size: 17, bold: true, color: "#024BAB" }),
      field("companyAddress", 50, 78, { size: 9, w: 380, color: "#555555" }),
      { kind: "logo", x: 485, y: 35, w: 60 },
      { kind: "line", x: 50, y: 112, w: 495, color: "#024BAB" },
      field("date", 545, 138, { align: "right", text: "Date: " }),
      field("title", 297, 172, { align: "center", bold: true, size: 14 }),
      { kind: "body", x: 50, y: 208, w: 495, h: 574 },
    ],
  });
}

function sanitizeLetterTemplate(t) {
  const clean = sanitizePayslipTemplate(t, LETTER_FIELDS);
  if (!clean) return null;
  if (clean.elements.filter((e) => e.kind === "body").length !== 1)
    throw new Error("The design needs one letter text box");
  if (clean.bg === "cheque") clean.bg = "blank";
  return clean;
}

/** Returns the cleaned template, or null to go back to the default. Throws on an unusable payload. */
function sanitizePayslipTemplate(t, fields = FIELDS) {
  if (t === null || t === undefined) return null;
  if (typeof t !== "object" || !Array.isArray(t.elements)) throw new Error("Invalid design");
  if (t.elements.length > MAX_ELEMENTS) throw new Error(`A design can have at most ${MAX_ELEMENTS} items`);
  const bg = t.bg === "cheque" || t.bg === "blank" || BG_FILE.test(String(t.bg)) ? String(t.bg) : "blank";
  const elements = t.elements
    .filter((e) => e && KINDS.includes(e.kind) && (e.kind !== "field" || Object.hasOwn(fields, e.field)))
    .filter((e) => e.kind !== "body" || fields === LETTER_FIELDS)
    .map((e) => ({
      kind: e.kind,
      field: e.kind === "field" ? e.field : "",
      text: String(e.text ?? "").slice(0, 300),
      x: num(e.x, 0, 2000, 0),
      y: num(e.y, 0, 2000, 0),
      w: num(e.w, 0, 2000, 0), // text: wrap width (0 = one line); logo / line: width
      h: num(e.h, 0, 2000, 0), // body: height before the text moves to the next page (0 = to the page end)
      size: num(e.size, 5, 72, 11),
      bold: !!e.bold,
      color: HEX.test(String(e.color)) ? String(e.color) : "#000000",
      align: ["left", "center", "right"].includes(e.align) ? e.align : "left", // around x
      spacing: num(e.spacing, 0, 100, 0), // > 0: one character per box, this far apart
    }));
  return { bg, elements };
}

module.exports = {
  FIELDS,
  LETTER_FIELDS,
  BG_FILE,
  defaultTemplate,
  defaultLetterTemplate,
  sanitizePayslipTemplate,
  sanitizeLetterTemplate,
};
