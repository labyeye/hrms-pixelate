// Payslip design: validation + real PDF rendering.  node scripts/test-payslip.js [out.pdf]
const assert = require("assert");
const fs = require("fs");
const t = require("../utils/payslipTemplate");
const { generatePayslipPdf } = require("../services/pdfService");

(async () => {
  const clean = t.sanitizePayslipTemplate({
    bg: "../../.env",
    elements: [{ kind: "field", field: "constructor" }, { kind: "evil" }, { kind: "text", x: -5, size: 999, color: "red" }],
  });
  assert.strictEqual(clean.bg, "blank");
  assert.strictEqual(clean.elements.length, 1);
  assert.deepStrictEqual([clean.elements[0].x, clean.elements[0].size, clean.elements[0].color], [0, 72, "#000000"]);
  assert.strictEqual(t.sanitizePayslipTemplate(null), null);

  const payroll = { month: 4, year: 2026, netSalary: 32437, basicSalary: 20000 };
  const emp = { firstName: "Rahul", lastName: "शर्मा", employeeId: "EMP1", designation: "Dev" };
  const setting = { companyName: "Test Co ₹", companyAddress: "12 Long Road, Some Area, Patna, Bihar 800001" };
  const pdf = await generatePayslipPdf(payroll, emp, setting); // default cheque, non-Latin text must not throw
  assert.ok(pdf.length > 20000, "cheque background is in the PDF");
  const own = await generatePayslipPdf(payroll, emp, {
    ...setting,
    payslipTemplate: t.sanitizePayslipTemplate({ bg: "blank", elements: [{ kind: "field", field: "netSalary", x: 300, y: 100, align: "right" }, { kind: "line", x: 20, y: 120, w: 500 }] }),
  });
  assert.ok(own.length > 500);
  if (process.argv[2]) fs.writeFileSync(process.argv[2], pdf);
  console.log("PAYSLIP OK");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
