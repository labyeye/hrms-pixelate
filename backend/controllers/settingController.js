const asyncHandler = require("express-async-handler");
const Setting = require("../models/Setting");
const Company = require("../models/Company");
const bodyFor = require("../utils/bodyFor");
const { sanitizeIdCardTemplate } = require("../utils/idCardTemplate");
const { validateMagicBytes } = require("../middleware/upload");
const {
  FIELDS,
  LETTER_FIELDS,
  defaultTemplate,
  defaultLetterTemplate,
  sanitizePayslipTemplate,
  sanitizeLetterTemplate,
} = require("../utils/payslipTemplate");
const { letterValues, fillTemplate } = require("../utils/letterTemplate");
const { DEFAULT_TEMPLATES } = require("../models/OfferLetter");
const { renderPayslip, payslipValues } = require("../services/pdfService");

const SAMPLE_PAYROLL = {
  month: 4, year: 2026, basicSalary: 20000, earnedBasic: 20000, hra: 8000, da: 2000, ta: 1500,
  medicalAllowance: 1250, otherAllowances: 1000, bonusAmount: 500, otPay: 750, grossSalary: 35000, pf: 1800,
  esi: 263, tds: 500, totalDeductions: 2563, netSalary: 32437, workingDays: 26, presentDays: 25, leaveDays: 1,
  paymentMode: "bank_transfer",
};
const SAMPLE_EMPLOYEE = {
  firstName: "Rahul", lastName: "Sharma", employeeId: "EMP001", designation: "Software Engineer",
  department: { name: "Engineering" }, bankName: "State Bank of India", bankAccount: "123456789012",
  panNumber: "ABCDE1234F", uanNumber: "100200300400",
};

// The two PDFs a company can design. ?for=letter picks the letter, anything else the payslip.
const DESIGNS = {
  payslip: {
    key: "payslipTemplate",
    fields: FIELDS,
    base: defaultTemplate,
    clean: sanitizePayslipTemplate,
    sample: (setting) => payslipValues(SAMPLE_PAYROLL, SAMPLE_EMPLOYEE, setting),
  },
  letter: {
    key: "letterTemplate",
    fields: LETTER_FIELDS,
    base: defaultLetterTemplate,
    clean: sanitizeLetterTemplate,
    sample: (setting) => {
      const values = letterValues({
        employee: { ...SAMPLE_EMPLOYEE, salary: 30000, joinDate: new Date() },
        setting,
        department: SAMPLE_EMPLOYEE.department.name,
      });
      const { name, body } = DEFAULT_TEMPLATES[0];
      return { ...values, title: name, body: fillTemplate(body, values).content };
    },
  },
};
const designOf = (req) => (req.query.for === "letter" ? DESIGNS.letter : DESIGNS.payslip);

/** Design + field list + sample values for the payslip / letter designer. */
const getPayslipTemplate = asyncHandler(async (req, res) => {
  const d = designOf(req);
  const setting = (await Setting.findOne({ company: req.user.company }).lean()) || {};
  res.json({
    success: true,
    data: {
      template: setting[d.key] || d.base(setting),
      isDefault: !setting[d.key],
      defaultTemplate: d.base(setting),
      fields: d.fields,
      sample: d.sample(setting),
    },
  });
});

/** A real PDF of an unsaved design with sample data (an empty element list gives just the background). */
const previewPayslip = asyncHandler(async (req, res) => {
  const d = designOf(req);
  const setting = (await Setting.findOne({ company: req.user.company }).lean()) || {};
  let template;
  try {
    template = d.clean(req.body.template) || d.base(setting);
  } catch (e) {
    res.status(400);
    throw e;
  }
  assertOwnBackground(template, req.user.company, res);
  const pdf = await renderPayslip(template, d.sample(setting), setting.logoUrl);
  res.type("application/pdf").send(Buffer.from(pdf));
});

// Background files carry the company id in their name: never let one tenant point at another's file.
function assertOwnBackground(template, company, res) {
  const { bg } = template;
  if (bg !== "cheque" && bg !== "blank" && !bg.startsWith(`ps_${company}_`)) {
    res.status(400);
    throw new Error("Unknown background");
  }
}

const uploadPayslipBackground = asyncHandler(async (req, res) => {
  if (!req.file) {
    res.status(400);
    throw new Error("Upload a PDF, PNG or JPG file");
  }
  try {
    await validateMagicBytes(req.file.path);
    // refuse files the renderer can't open (encrypted / broken PDF) now, not on pay day
    await renderPayslip({ bg: req.file.filename, elements: [] }, {}, "");
  } catch (err) {
    res.status(400);
    throw new Error("This file can't be used. Try another PDF (not password protected), PNG or JPG.");
  }
  res.json({ success: true, file: req.file.filename });
});

const getSettings = asyncHandler(async (req, res) => {
  const company = req.user.company;
  let setting = await Setting.findOne({ company });

  if (!setting) {
    setting = await Setting.create({ company });
  }

  res.json({ success: true, data: setting });
});

const updateSettings = asyncHandler(async (req, res) => {
  const company = req.user.company;
  const update = bodyFor(Setting, req.body);
  // Whether employees may reset their own face is the super admin's call alone
  if ("allowEmployeeFaceReset" in update && req.user.role !== "super_admin") {
    delete update.allowEmployeeFaceReset;
  }
  if ("idCardTemplate" in update) {
    try {
      update.idCardTemplate = sanitizeIdCardTemplate(update.idCardTemplate);
    } catch (e) {
      res.status(400);
      throw e;
    }
  }
  for (const d of Object.values(DESIGNS)) {
    if (!(d.key in update)) continue;
    try {
      update[d.key] = d.clean(update[d.key]);
    } catch (e) {
      res.status(400);
      throw e;
    }
    if (update[d.key]) assertOwnBackground(update[d.key], company, res);
  }
  const setting = await Setting.findOneAndUpdate(
    { company },
    { $set: { ...update, company } },
    { new: true, upsert: true, runValidators: true },
  );

  // Invoices/PDFs read GST off the Company document, not Setting — keep it
  // in sync so a GST number entered here actually shows up on invoices.
  if (typeof req.body.companyGST === "string") {
    await Company.findByIdAndUpdate(company, {
      gstNumber: req.body.companyGST,
    });
  }

  res.json({ success: true, data: setting });
});

// An image for an ID-card design (background, logo, badge…). Returns its public URL; the design itself is saved
// through the normal settings update, which only accepts URLs from this folder.
const uploadIdCardImage = asyncHandler(async (req, res) => {
  if (!req.file) {
    res.status(400);
    throw new Error("No file uploaded");
  }
  try {
    await validateMagicBytes(req.file.path); // deletes the file and throws when it isn't a real image
  } catch (err) {
    res.status(400);
    throw err;
  }
  res.json({ success: true, url: `/uploads/id-card-images/${req.file.filename}` });
});

const uploadCompanyLogo = asyncHandler(async (req, res) => {
  if (!req.file) {
    res.status(400);
    throw new Error("No file uploaded");
  }
  try {
    await validateMagicBytes(req.file.path); // deletes the file and throws when it isn't a real image
  } catch (err) {
    res.status(400);
    throw err;
  }
  const logoUrl = `/uploads/company-logos/${req.file.filename}`;
  const setting = await Setting.findOneAndUpdate(
    { company: req.user.company },
    { $set: { logoUrl, company: req.user.company } },
    { new: true, upsert: true },
  );
  res.json({ success: true, logoUrl, data: setting });
});

module.exports = {
  getSettings,
  updateSettings,
  uploadCompanyLogo,
  uploadIdCardImage,
  getPayslipTemplate,
  previewPayslip,
  uploadPayslipBackground,
};
