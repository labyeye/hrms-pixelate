const asyncHandler = require("express-async-handler");
const OfferLetter = require("../models/OfferLetter");
const { DEFAULT_TEMPLATES } = OfferLetter;
const Setting = require("../models/Setting");
const bodyFor = require("../utils/bodyFor");
const crypto = require("crypto");
const fs = require("fs");
const mongoose = require("mongoose");
const path = require("path");
const Employee = require("../models/Employee");
const Company = require("../models/Company");
const Department = require("../models/Department");
const ExitManagement = require("../models/ExitManagement");
const EmployeeDocument = require("../models/EmployeeDocument");
const { encryptBuffer } = require("../utils/docVault");
const { logAudit } = require("../utils/auditLogger");
const { canPrint, generateLetterPdf } = require("../services/pdfService");
const { sendLetterWhatsApp } = require("../services/whatsappService");
const { sendLetterEmail } = require("../services/notificationService");
const {
  letterValues,
  fillTemplate,
  docTypeFor,
} = require("../utils/letterTemplate");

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

// How a letter can reach the employee. Each returns nothing on success and throws with a reason HR can read.
const CHANNELS = {
  whatsapp: async ({ employee, letter, pdf, company }) => {
    if (!employee.phone) throw new Error("employee has no phone number");
    await sendLetterWhatsApp(employee.phone, { ...letter, firstName: employee.firstName }, company, pdf);
  },
  email: async ({ employee, letter, pdf }) => {
    const to = employee.personalEmail || employee.email;
    if (!to) throw new Error("employee has no email address");
    await sendLetterEmail({ to, name: employee.firstName, ...letter, pdf });
  },
};

// The server drops a request at 30s; answer before that, or HR sees an error for a letter that was saved.
const SEND_LIMIT_MS = 20000;
const inTime = (job) => {
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(
      () => reject(new Error("no reply in time, check with the employee before sending again")),
      SEND_LIMIT_MS,
    );
  });
  return Promise.race([job, late]).finally(() => clearTimeout(timer));
};

// Fill a template for an employee, or for someone not added yet (`draft`: the Add Employee form, or typed `values`).
//   pdf: true       -> the designed PDF, nothing stored
//   save: true      -> stored in the employee's documents
//   send: [channel] -> stored, then sent; `sent` in the reply says what happened per channel
const issueLetter = asyncHandler(async (req, res) => {
  const { employeeId, values, draft, pdf: wantsPdf } = req.body;
  const company = req.user.company;
  const send = Object.keys(CHANNELS).filter((c) => [].concat(req.body.send || []).includes(c));
  const save = req.body.save || send.length > 0;
  const template = await OfferLetter.findOne({ _id: req.params.id, company });
  if (!template) {
    res.status(404);
    throw new Error("Template not found");
  }

  let employee = null;
  let exit = null;
  if (employeeId) {
    employee = await Employee.findOne({ _id: employeeId, company });
    if (!employee) {
      res.status(404);
      throw new Error("Employee not found");
    }
    exit = await ExitManagement.findOne({ employee: employee._id, company }).sort({
      createdAt: -1,
    });
  }
  const person = employee || { ...draft, employeeId: draft ? "(given on joining)" : "" };
  const department =
    person.department && mongoose.isValidObjectId(person.department)
      ? (await Department.findOne({ _id: person.department, company }))?.name
      : null;

  const setting = await Setting.findOne({ company }).lean();
  const merged = letterValues({
    employee: person,
    company: await Company.findById(company),
    setting,
    department,
    exit,
  });
  for (const [k, v] of Object.entries(values || {})) {
    if (String(v ?? "").trim()) merged[k] = String(v);
  }
  const { content, missing } = fillTemplate(template.body, merged);

  if (!save && !wantsPdf) return res.json({ success: true, data: { content, missing } });

  if (save && !employee) {
    res.status(400);
    throw new Error("Select an employee to save the letter");
  }
  if (missing.length) {
    res.status(400);
    throw new Error(`Fill these first: ${missing.join(", ")}`);
  }

  // Hindi and other scripts can't go in the PDF: keep those as text (as before) instead of storing "????".
  const printable = canPrint(content);
  if (!printable && (send.length || wantsPdf)) {
    res.status(422);
    throw new Error("The PDF supports English letters only. Use Print for this letter.");
  }
  const file = printable
    ? Buffer.from(await generateLetterPdf({ ...merged, title: template.name, body: content }, setting))
    : Buffer.from(content, "utf8");
  if (!save) return res.type("application/pdf").send(file);

  const dir = path.resolve(__dirname, "../uploads/employee-docs");
  fs.mkdirSync(dir, { recursive: true });
  const abs = path.join(dir, `${Date.now()}_${crypto.randomUUID()}.${printable ? "pdf" : "txt"}`);
  fs.writeFileSync(abs, encryptBuffer(file)); // confidential: never stored in plaintext

  const doc = await EmployeeDocument.create({
    company,
    employee: employee._id,
    uploadedBy: req.user._id,
    name: `${template.name} - ${merged.name}`.slice(0, 200),
    docType: docTypeFor(template.name),
    mimeType: printable ? "application/pdf" : "text/plain",
    sizeBytes: file.length,
    filePath: path.relative(path.resolve(__dirname, "../"), abs).replace(/\\/g, "/"),
    generated: true,
  });
  await OfferLetter.updateOne({ _id: template._id }, { $inc: { uses: 1 } });
  if (exit && /experience/i.test(template.name)) {
    exit.experienceLetterIssued = true;
    exit.experienceLetterDate = new Date();
    await exit.save();
  }

  // The letter is saved by now, so a failed message is reported, not thrown.
  const letter = { letterName: template.name, companyName: merged.company };
  const sent = {};
  await Promise.all(
    send.map(async (c) => {
      try {
        await inTime(CHANNELS[c]({ employee, letter, pdf: file, company }));
        sent[c] = { ok: true };
      } catch (err) {
        console.error(`[Letter] ${c} failed:`, err.message);
        sent[c] = { ok: false, error: err.message };
      }
    }),
  );
  await logAudit(req, "letter_issued", "Employee", employee._id, { letter: template.name, sent });

  res.json({ success: true, data: { content, missing, documentId: doc._id, sent } });
});

module.exports = {
  issueLetter,
  getOfferLetters,
  createOfferLetter,
  updateOfferLetter,
  deleteOfferLetter,
};
