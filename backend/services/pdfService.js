const { PDFDocument, rgb, StandardFonts } = require("pdf-lib");
const fs = require("fs");
const path = require("path");
const https = require("https");
const http = require("http");
const { FIELDS, BG_FILE, defaultTemplate, defaultLetterTemplate } = require("../utils/payslipTemplate");

const CHEQUE_PATH = path.join(
  __dirname,
  "../../frontend/assets/payrollcheque.pdf",
);

function toIndianWords(n) {
  const ones = [
    "",
    "One",
    "Two",
    "Three",
    "Four",
    "Five",
    "Six",
    "Seven",
    "Eight",
    "Nine",
    "Ten",
    "Eleven",
    "Twelve",
    "Thirteen",
    "Fourteen",
    "Fifteen",
    "Sixteen",
    "Seventeen",
    "Eighteen",
    "Nineteen",
  ];
  const tens = [
    "",
    "",
    "Twenty",
    "Thirty",
    "Forty",
    "Fifty",
    "Sixty",
    "Seventy",
    "Eighty",
    "Ninety",
  ];
  if (!n || n === 0) return "Zero";
  const two = (x) =>
    x < 20
      ? ones[x]
      : tens[Math.floor(x / 10)] + (x % 10 ? " " + ones[x % 10] : "");
  let r = "",
    x = Math.round(n);
  const cr = Math.floor(x / 10000000);
  x %= 10000000;
  const lk = Math.floor(x / 100000);
  x %= 100000;
  const th = Math.floor(x / 1000);
  x %= 1000;
  const hu = Math.floor(x / 100);
  x %= 100;
  if (cr) r += two(cr) + " Crore ";
  if (lk) r += two(lk) + " Lakh ";
  if (th) r += two(th) + " Thousand ";
  if (hu) r += ones[hu] + " Hundred ";
  if (x) r += two(x);
  return "Rupees " + r.trim() + " Only";
}

function fetchBuffer(url) {
  return new Promise((resolve, reject) => {
    const client = url.startsWith("https") ? https : http;
    client
      .get(url, (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => resolve(Buffer.concat(chunks)));
        res.on("error", reject);
      })
      .on("error", reject);
  });
}

const BG_DIR = path.join(__dirname, "../uploads/payslip-templates");
const A4 = [595.28, 841.89];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

// The built-in PDF fonts only cover Latin-1; anything else (₹, Devanagari…) would make pdf-lib throw.
// ponytail: unsupported characters print as "?"; embed a Unicode TTF with fontkit if clients need Hindi.
const BAD_CHARS = /[^\x20-\x7e\xa0-\xff–—‘’“”•]/g;
const canPrint = (v) => !/[^\s₹\x20-\x7e\xa0-\xff–—‘’“”•]/.test(String(v ?? ""));
const latin = (v) =>
  String(v ?? "")
    .replace(/₹/g, "Rs.")
    .replace(/[\r\n\t]+/g, " ")
    .replace(BAD_CHARS, "?");

function payslipValues(payroll, employee, setting) {
  // IST, so the date isn't a day behind for India
  const now = new Date(Date.now() + 5.5 * 3600000);
  const dd = String(now.getUTCDate()).padStart(2, "0");
  const mm = String(now.getUTCMonth() + 1).padStart(2, "0");
  const yyyy = String(now.getUTCFullYear());
  const month = String(payroll.month).padStart(2, "0");
  const lastDay = new Date(payroll.year, payroll.month, 0).getDate();
  const money = (n) => Math.round(n || 0).toLocaleString("en-IN");
  const values = {
    companyName: setting.companyName || "",
    companyAddress: setting.companyAddress || "",
    employeeName: `${employee.firstName || ""} ${employee.lastName || ""}`.trim(),
    employeeId: employee.employeeId || "—",
    designation: employee.designation || "—",
    department: employee.department?.name || "—",
    bankName: employee.bankName || "—",
    bankAccount: employee.bankAccount || "—",
    panNumber: employee.panNumber || "—",
    uanNumber: employee.uanNumber || "—",
    monthYear: `${MONTHS[payroll.month - 1] || ""} ${payroll.year}`,
    fromDate: `01/${month}/${payroll.year}`,
    toDate: `${lastDay}/${month}/${payroll.year}`,
    date: `${dd}/${mm}/${yyyy}`,
    dateDigits: dd + mm + yyyy,
    netWords: toIndianWords(Math.round(payroll.netSalary || 0)),
    paymentMode: (payroll.paymentMode || "—").replace("_", " "),
  };
  for (const k of Object.keys(FIELDS)) {
    if (k in values) continue;
    values[k] = k.endsWith("Days") ? String(payroll[k] || 0) : money(payroll[k]);
  }
  return values;
}

async function readLogo(logo) {
  if (!logo) return null;
  if (/^https?:\/\//.test(logo)) return fetchBuffer(logo);
  if (logo.startsWith("data:")) return Buffer.from(logo.split(",")[1], "base64");
  if (logo.startsWith("/uploads/")) {
    const file = path.join(__dirname, "..", logo);
    if (fs.existsSync(file)) return fs.readFileSync(file);
  }
  return null;
}

const embed = (doc, bytes) => (bytes[0] === 0x89 ? doc.embedPng(bytes) : doc.embedJpg(bytes));

async function backgroundDoc(bg) {
  const file = bg === "cheque" ? CHEQUE_PATH : BG_FILE.test(bg) ? path.join(BG_DIR, bg) : "";
  if (file && fs.existsSync(file)) {
    const bytes = fs.readFileSync(file);
    if (file.endsWith(".pdf")) {
      const src = await PDFDocument.load(bytes);
      const doc = await PDFDocument.create();
      const [page] = await doc.copyPages(src, [0]); // a payslip is one page
      doc.addPage(page);
      return doc;
    }
    const doc = await PDFDocument.create();
    const img = await embed(doc, bytes);
    const k = Math.min(1, 842 / Math.max(img.width, img.height)); // no bigger than A4's long side
    const size = [img.width * k, img.height * k];
    doc.addPage(size).drawImage(img, { x: 0, y: 0, width: size[0], height: size[1] });
    return doc;
  }
  if (bg !== "blank") console.warn("[pdfService] payslip background missing:", bg);
  const doc = await PDFDocument.create();
  doc.addPage(bg === "cheque" ? [576, 263.25] : A4);
  return doc;
}

function wrap(text, font, size, width) {
  const lines = [];
  let line = "";
  for (const word of text.split(" ")) {
    const test = line ? `${line} ${word}` : word;
    if (width && line && font.widthOfTextAtSize(test, size) > width) {
      lines.push(line);
      line = word;
    } else line = test;
  }
  lines.push(line);
  return lines;
}

const BODY_LEADING = 1.45;

/**
 * values: field name -> string; values.body is the letter text of a "body" element. A letter longer than its box
 * continues on another page with the same design.
 */
async function renderPayslip(template, values, logo) {
  const pdfDoc = await backgroundDoc(template.bg);
  const page = pdfDoc.getPages()[0];
  const box = page.getMediaBox(); // the cheque's MediaBox has a non-zero origin
  const top = box.y + box.height;
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  let rest = null; // letter text still to print
  const draw = async (page) => {
    for (const el of template.elements) {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(el.color.slice(i, i + 2), 16) / 255);
      const color = rgb(r, g, b);
      const x = box.x + el.x;
      if (el.kind === "line") {
        page.drawLine({ start: { x, y: top - el.y }, end: { x: x + (el.w || 100), y: top - el.y }, thickness: 0.8, color });
        continue;
      }
      if (el.kind === "logo") {
        try {
          const bytes = await readLogo(logo);
          if (!bytes) continue;
          const img = await embed(pdfDoc, bytes);
          const width = el.w || 60;
          const height = (img.height / img.width) * width;
          page.drawImage(img, { x, y: top - el.y - height, width, height });
        } catch (err) {
          console.warn("[pdfService] Logo embed failed:", err.message);
        }
        continue;
      }
      const f = el.bold ? boldFont : font;
      if (el.kind === "body") {
        const step = el.size * BODY_LEADING;
        if (!rest)
          rest = String(values.body ?? "")
            .split(/\r?\n/)
            .flatMap((p) => wrap(latin(p), f, el.size, el.w || box.width - 2 * el.x));
        const height = el.h || box.height - el.y - 50;
        const fits = Math.max(1, Math.floor(height / step));
        rest.splice(0, fits).forEach((l, i) =>
          page.drawText(l, { x, y: top - el.y - i * step, size: el.size, font: f, color }),
        );
        while (rest.length && !rest[0].trim()) rest.shift(); // no page that starts (or only has) blank lines
        continue;
      }
      const text = latin(el.kind === "text" ? el.text : (el.text || "") + (values[el.field] ?? ""));
      const put = (str, dx, y) => page.drawText(str, { x: dx, y: top - y, size: el.size, font: f, color });
      if (el.spacing) {
        [...text].forEach((c, i) => put(c, x + i * el.spacing, el.y));
        continue;
      }
      wrap(text, f, el.size, el.w).forEach((l, i) => {
        const width = f.widthOfTextAtSize(l, el.size);
        const dx = el.align === "right" ? x - width : el.align === "center" ? x - width / 2 : x;
        put(l, dx, el.y + i * el.size * 1.27);
      });
    }
  };
  await draw(page);
  while (rest?.length) {
    const [next] = await pdfDoc.copyPages(await backgroundDoc(template.bg), [0]);
    pdfDoc.addPage(next);
    await draw(next);
  }
  return pdfDoc.save();
}

/** `setting` is the company's Setting document (lean). */
async function generatePayslipPdf(payroll, employee, setting = {}) {
  const template = setting.payslipTemplate || defaultTemplate(setting);
  return renderPayslip(template, payslipValues(payroll, employee, setting), setting.logoUrl);
}

/** A letter (offer, appointment…) on the company's letter design. `values`: letterValues() + title + body. */
const generateLetterPdf = (values, setting) =>
  renderPayslip(setting?.letterTemplate || defaultLetterTemplate(), values, setting?.logoUrl);

module.exports = { canPrint, generateLetterPdf, generatePayslipPdf, renderPayslip, payslipValues, BG_DIR };
