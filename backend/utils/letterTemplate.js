// Fills {{placeholders}} in a company's letter template.
const fmtDate = (d) =>
  d
    ? new Date(d).toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "long",
        year: "numeric",
        timeZone: "Asia/Kolkata",
      })
    : "";

const inr = (n) => (n ? Number(n).toLocaleString("en-IN") : "");

// Values known from our own records. `salary` is stored monthly; `ctc` is per annum.
function letterValues({ employee, company, setting, department, exit }) {
  const e = employee || {};
  const leaving = e.exitDate || exit?.lastWorkingDay;
  return {
    name: [e.firstName, e.lastName].filter(Boolean).join(" "),
    empId: e.employeeId || "",
    designation: e.designation || "",
    department: department || "",
    joiningDate: fmtDate(e.joinDate),
    fromDate: fmtDate(e.joinDate),
    exitDate: fmtDate(leaving),
    toDate: fmtDate(leaving),
    salary: inr(e.salary),
    ctc: inr((e.salary || 0) * 12),
    company: setting?.companyName || company?.name || "",
    companyAddress: setting?.companyAddress || company?.address || "",
    date: fmtDate(new Date()),
  };
}

// Placeholders with no value stay visible in the text and are listed in `missing`.
function fillTemplate(body, values) {
  const missing = new Set();
  const content = String(body || "").replace(
    /\{\{\s*(\w+)\s*\}\}/g,
    (match, key) => {
      const v = Object.prototype.hasOwnProperty.call(values, key)
        ? String(values[key] ?? "").trim()
        : "";
      if (v) return v;
      missing.add(key);
      return match;
    },
  );
  return { content, missing: [...missing] };
}

const docTypeFor = (templateName) => {
  if (/offer|appointment/i.test(templateName)) return "offer_letter";
  if (/experience|relieving/i.test(templateName)) return "experience_letter";
  return "other";
};

module.exports = { letterValues, fillTemplate, docTypeFor };
