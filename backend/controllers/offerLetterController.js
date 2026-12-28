const asyncHandler = require("express-async-handler");
const OfferLetter = require("../models/OfferLetter");
const bodyFor = require("../utils/bodyFor");
const fs = require("fs");
const path = require("path");
const Employee = require("../models/Employee");
const Company = require("../models/Company");
const Department = require("../models/Department");
const ExitManagement = require("../models/ExitManagement");
const EmployeeDocument = require("../models/EmployeeDocument");
const { encryptFile } = require("../utils/docVault");
const {
  letterValues,
  fillTemplate,
  docTypeFor,
} = require("../utils/letterTemplate");

const DEFAULT_TEMPLATES = [
  {
    name: "Standard Offer Letter",
    forRole: "All",
    body: "Dear {{name}},\n\nWe are pleased to offer you the position of {{designation}} at {{company}}.\n\nYour starting date will be {{joiningDate}} and your CTC will be ₹{{ctc}} per annum.\n\nKindly sign and return this letter as acceptance.\n\nWarm regards,\nHR Team",
  },
  {
    name: "Appointment Letter",
    forRole: "All",
    body: "Dear {{name}},\n\nThis is to confirm your appointment as {{designation}} effective {{joiningDate}}.\n\nYour employment is subject to our standard terms and conditions.\n\nHR Team",
  },
  {
    name: "Experience Certificate",
    forRole: "All",
    body: "To Whom It May Concern,\n\nThis is to certify that {{name}} (ID: {{empId}}) has worked with us as {{designation}} from {{fromDate}} to {{toDate}}.\n\nWe wish them the best in their future endeavors.\n\nHR Team",
  },
  {
    name: "Relieving Letter",
    forRole: "All",
    body: "Dear {{name}},\n\nThis is to acknowledge that you have been relieved from your duties as {{designation}} effective {{exitDate}}.\n\nWe thank you for your contribution and wish you success.\n\nHR Team",
  },
];

const getOfferLetters = asyncHandler(async (req, res) => {
  let letters = await OfferLetter.find({ company: req.user.company }).sort({
    createdAt: -1,
  });
  if (letters.length === 0) {
    letters = await OfferLetter.insertMany(
      DEFAULT_TEMPLATES.map((t) => ({ ...t, company: req.user.company })),
    );
  }
  res.json({ success: true, data: letters });
});

const createOfferLetter = asyncHandler(async (req, res) => {
  const letter = await OfferLetter.create({
    ...bodyFor(OfferLetter, req.body),
    company: req.user.company,
  });
  res.status(201).json({ success: true, data: letter });
});

const updateOfferLetter = asyncHandler(async (req, res) => {
  const letter = await OfferLetter.findOneAndUpdate(
    { _id: req.params.id, company: req.user.company },
    bodyFor(OfferLetter, req.body),
    { new: true },
  );
  if (!letter)
    return res.status(404).json({ success: false, message: "Not found" });
  res.json({ success: true, data: letter });
});

const deleteOfferLetter = asyncHandler(async (req, res) => {
  await OfferLetter.findOneAndDelete({
    _id: req.params.id,
    company: req.user.company,
  });
  res.json({ success: true, message: "Deleted" });
});

// Fill a template for an employee (or a candidate, via `values`). With `save`, the letter is
// also stored in the employee's documents so they can open it.
const issueLetter = asyncHandler(async (req, res) => {
  const { employeeId, values, save } = req.body;
  const company = req.user.company;
  const template = await OfferLetter.findOne({ _id: req.params.id, company });
  if (!template) {
    res.status(404);
    throw new Error("Template not found");
  }

  let employee = null;
  let department = null;
  let exit = null;
  if (employeeId) {
    employee = await Employee.findOne({ _id: employeeId, company });
    if (!employee) {
      res.status(404);
      throw new Error("Employee not found");
    }
    if (employee.department)
      department = (await Department.findOne({ _id: employee.department, company }))?.name;
    exit = await ExitManagement.findOne({ employee: employee._id, company }).sort({
      createdAt: -1,
    });
  }

  const merged = letterValues({
    employee,
    company: await Company.findById(company),
    department,
    exit,
  });
  for (const [k, v] of Object.entries(values || {})) {
    if (String(v ?? "").trim()) merged[k] = v;
  }
  const { content, missing } = fillTemplate(template.body, merged);

  if (!save) return res.json({ success: true, data: { content, missing } });

  if (!employee) {
    res.status(400);
    throw new Error("Select an employee to save the letter");
  }
  if (missing.length) {
    res.status(400);
    throw new Error(`Fill these first: ${missing.join(", ")}`);
  }

  const dir = path.resolve(__dirname, "../uploads/employee-docs");
  fs.mkdirSync(dir, { recursive: true });
  const abs = path.join(
    dir,
    `${Date.now()}_${Math.random().toString(36).slice(2)}.txt`,
  );
  fs.writeFileSync(abs, content, "utf8");
  encryptFile(abs); // confidential: never stored in plaintext

  const doc = await EmployeeDocument.create({
    company,
    employee: employee._id,
    uploadedBy: req.user._id,
    name: `${template.name} - ${merged.name}`.slice(0, 200),
    docType: docTypeFor(template.name),
    mimeType: "text/plain",
    sizeBytes: Buffer.byteLength(content, "utf8"),
    filePath: path.relative(path.resolve(__dirname, "../"), abs).replace(/\\/g, "/"),
    generated: true,
  });
  await OfferLetter.updateOne({ _id: template._id }, { $inc: { uses: 1 } });
  if (exit && /experience/i.test(template.name)) {
    exit.experienceLetterIssued = true;
    exit.experienceLetterDate = new Date();
    await exit.save();
  }

  res.json({ success: true, data: { content, missing, documentId: doc._id } });
});

module.exports = {
  issueLetter,
  getOfferLetters,
  createOfferLetter,
  updateOfferLetter,
  deleteOfferLetter,
};
