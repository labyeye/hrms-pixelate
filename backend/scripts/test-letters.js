// Offer / appointment letter design + PDF.  node scripts/test-letters.js [out.pdf]
const assert = require("assert");
const fs = require("fs");
const { PDFDocument } = require("pdf-lib");
const t = require("../utils/payslipTemplate");
const { DEFAULT_TEMPLATES } = require("../models/OfferLetter");
const { letterValues, fillTemplate } = require("../utils/letterTemplate");
const { canPrint, generateLetterPdf } = require("../services/pdfService");

const pages = async (pdf) => (await PDFDocument.load(pdf)).getPageCount();

(async () => {
  // design rules
  const base = t.defaultLetterTemplate();
  assert.strictEqual(base.elements.filter((e) => e.kind === "body").length, 1);
  assert.throws(() => t.sanitizeLetterTemplate({ bg: "blank", elements: [] }), /letter text box/);
  const clean = t.sanitizeLetterTemplate({
    bg: "cheque",
    elements: [{ kind: "body" }, { kind: "field", field: "netSalary" }, { kind: "field", field: "ctc" }],
  });
  assert.strictEqual(clean.bg, "blank");
  assert.deepStrictEqual(clean.elements.map((e) => e.field), ["", "ctc"], "payslip fields are not letter fields");
  assert.strictEqual(t.sanitizePayslipTemplate({ bg: "blank", elements: [{ kind: "body" }] }).elements.length, 0, "no letter box on a payslip");

  // text
  assert.ok(canPrint("CTC ₹3,60,000\n\tok – “yes”") && !canPrint("नमस्ते"));
  const values = letterValues({
    employee: { firstName: "Rahul", lastName: "Sharma", employeeId: "EMP1", designation: "Dev", joinDate: "2027-01-05", salary: 30000 },
    company: { name: "Old name" },
    setting: { companyName: "Test Co", companyAddress: "12 Long Road, Patna" },
    department: "IT",
  });
  assert.strictEqual(values.company, "Test Co");
  const { name: title, body } = DEFAULT_TEMPLATES[0];
  const { content, missing } = fillTemplate(body, values);
  assert.deepStrictEqual(missing, []);

  // PDF: one page normally, more pages when the text is long, and no empty last page
  const one = await generateLetterPdf({ ...values, title, body: content }, {});
  assert.strictEqual(await pages(one), 1);
  const long = Array.from({ length: 90 }, (_, i) => `${i + 1}. ${"Clause text that has to wrap over more than one line. ".repeat(3)}`).join("\n");
  const many = await generateLetterPdf({ ...values, title, body: long }, {});
  assert.ok((await pages(many)) >= 4);
  assert.strictEqual(await pages(await generateLetterPdf({ ...values, title, body: `Hi${"\n".repeat(200)}` }, {})), 1);

  if (process.argv[2]) fs.writeFileSync(process.argv[2], many);
  console.log("LETTERS OK");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
