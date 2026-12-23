// One middleware on every request: times it, tells open dashboards what changed, and audits the writes that no
// controller audits itself. It only reads the outcome after the response is sent, so it cannot slow or break a request.
const { api } = require("../utils/apiStats");
const { changed } = require("../utils/realtime");
const { logAudit } = require("../utils/auditLogger");
const terms = require("../utils/terms");

// module (first path part after /api) -> parts of the dashboard that show it
const TOPICS = {
  attendance: ["attendance"], "attendance-corrections": ["attendance"], "late-approvals": ["attendance"],
  leaves: ["leave", "attendance"], payroll: ["payroll"], employees: ["employees"], auth: ["employees", "security"],
  biometric: ["devices"], exit: ["employees"], departments: ["employees"],
};
const ADMIN_MODULES = new Set(["settings", "shifts", "salary-heads", "departments", "designations", "payroll-config", "attendance-settings", "holidays", "biometric"]);
const VERB = { POST: "created", PUT: "updated", PATCH: "updated", DELETE: "deleted" };

// What to write to the audit log for this request, or null. Pure, so it can be tested.
function auditFor(method, path, status, role) {
  const [mod, ...rest] = path.split("?")[0].replace(/^\/api\//, "").split("/");
  const ok = status < 400;
  if (mod === "payroll") {
    if (rest[0] === "process") return { action: ok ? "payroll.processed" : "payroll.process_failed", entity: "Payroll" };
    if (!ok) return null;
    if (rest[0] === "bulk-paid" || rest[1] === "paid") return { action: "payroll.paid", entity: "Payroll" };
    if (method === "PUT" && rest.length === 1) return { action: "payroll.updated", entity: "Payroll", entityId: rest[0] };
    return null;
  }
  if (!ok) return null;
  if (mod === "auth" && rest[0] === "profile" && method === "PUT") return { action: "profile.updated", entity: "User" };
  if (ADMIN_MODULES.has(mod) && ["super_admin", "hr_manager"].includes(role) && !/preview|sync|refresh/.test(rest.join("/")))
    return { action: `${mod.replace(/-/g, "_")}.${VERB[method]}`, entity: "Settings" };
  return null;
}

// "/api/employees/:id". Express has already dropped req.baseUrl when an error handler answered, so the mount path is
// taken from the URL. Refused before any route matched: the id-like parts are masked instead.
function routeOf(req) {
  const parts = req.originalUrl.split("?")[0].replace(/\/+$/, "").split("/");
  const path = req.route?.path;
  if (typeof path !== "string") return req.user ? parts.slice(0, 6).map((p) => (/\d/.test(p) || p.length > 30 ? ":id" : p)).join("/") : "unmatched";
  if (path === "/") return parts.join("/");
  const tail = path.split("/").length - 1;
  return parts.slice(0, -tail).join("/") + path;
}

const denied = new Map(); // user|route -> last logged; one audit row per user and route every 10 minutes
module.exports = (req, res, next) => {
  if (!req.originalUrl.startsWith("/api/") || /^\/api\/(telemetry|crm|socket)\b/.test(req.originalUrl)) return next();
  const t0 = process.hrtime.bigint();
  res.on("finish", () => {
    try {
      const ms = Number(process.hrtime.bigint() - t0) / 1e6;
      const route = `${req.method} ${routeOf(req)}`;
      api.record(route, ms, { status: res.statusCode });
      const u = req.user;
      if (req.monitorCompany) return changed(req.monitorCompany, "attendance", "devices", "activity");
      if (!u?.company) return;
      if (res.statusCode === 403) {
        if (req.planBlocked || !terms.accepted(u)) return; // upgrade / terms prompts are not access attempts
        const k = `${u._id}|${route}`;
        if (Date.now() - (denied.get(k) || 0) > 600000) {
          if (denied.size > 5000) denied.clear();
          denied.set(k, Date.now());
          logAudit(req, "security.forbidden", "Access", undefined, { route });
          changed(u.company, "security");
        }
        return;
      }
      if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return;
      const a = auditFor(req.method, req.originalUrl, res.statusCode, u.role);
      if (a) {
        const body = req.body || {};
        logAudit(req, a.action, a.entity, /^[a-f0-9]{24}$/i.test(a.entityId || "") ? a.entityId : undefined, {
          ...(body.month && body.year ? { month: Number(body.month), year: Number(body.year) } : {}),
          status: res.statusCode,
        });
        if (a.action === "payroll.process_failed")
          require("../services/monitorService").raise(u.company, { key: "payroll_failure", type: "payroll_failure", severity: "critical", title: "Payroll processing failed", detail: `Run started by ${u.name}` });
      }
      const mod = req.originalUrl.split("?")[0].split("/")[2];
      if (res.statusCode < 400 && (TOPICS[mod] || a)) changed(u.company, ...(TOPICS[mod] || []), "activity", ...(a ? ["security"] : []));
    } catch (e) {
      console.error("[monitor]", e.message);
    }
  });
  next();
};
module.exports.auditFor = auditFor;
module.exports.routeOf = routeOf;
