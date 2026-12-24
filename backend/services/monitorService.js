// Alerts + device health for the Live Metrics page.
const fs = require("fs");
const mongoose = require("mongoose");
const MonitorAlert = require("../models/MonitorAlert");
const MonitorConfig = require("../models/MonitorConfig");
const BiometricDevice = require("../models/BiometricDevice");
const AuditLog = require("../models/AuditLog");
const { api } = require("../utils/apiStats");
const realtime = require("../utils/realtime");

const MIN = 60000;
// [default, min, max]
const LIMITS = {
  company: { deviceOfflineMin: [15, 2, 1440], deviceSyncHours: [48, 1, 720], failedLogins: [5, 3, 100] },
  platform: { errorRatePct: [5, 1, 100], cpuPct: [85, 10, 100], ramPct: [90, 10, 100], diskPct: [90, 10, 100] },
};
const withDefaults = (kind, saved = {}) =>
  Object.fromEntries(Object.entries(LIMITS[kind]).map(([k, [def, min, max]]) => {
    const v = Number(saved?.[k]);
    return [k, Number.isFinite(v) && v >= min && v <= max ? v : def];
  }));
const getThresholds = async (company) => {
  const c = await MonitorConfig.findOne({ scope: company ? String(company) : "platform" }).lean();
  return withDefaults(company ? "company" : "platform", c?.thresholds);
};

// Being reachable and delivering punches are two different things, so they are reported separately.
//   connection: online | offline | never | no_heartbeat (tablets only talk to us when somebody punches)
//   sync:       ok | stale | error | none
function deviceState(d, limits, now = Date.now()) {
  const heartbeat = !!d.serialNumber;
  const seen = d.lastSeenAt ? now - new Date(d.lastSeenAt) : null;
  const connection = seen == null ? "never" : !heartbeat ? "no_heartbeat" : seen <= limits.deviceOfflineMin * MIN ? "online" : "offline";
  const punch = d.lastPunchAt ? now - new Date(d.lastPunchAt) : null;
  const sync = d.syncError?.at ? "error" : punch == null ? "none" : punch <= limits.deviceSyncHours * 60 * MIN ? "ok" : "stale";
  return { connection, sync };
}

const alertView = (a) => ({ ...a, id: String(a._id) });
// One-off events (a failed payroll run, a rejected WhatsApp message): the open alert is updated, never duplicated.
async function raise(company, { key, type, severity = "warning", title, detail }) {
  try {
    const now = new Date();
    const r = await MonitorAlert.findOneAndUpdate(
      { company: company || null, key, open: true },
      { $set: { severity, title, detail, lastAt: now }, $inc: { count: 1 }, $setOnInsert: { type, status: "open", createdAt: now } },
      { upsert: true, new: true, includeResultMetadata: true, setDefaultsOnInsert: false },
    );
    if (!r.lastErrorObject?.updatedExisting) realtime.alertRaised(company, r.value);
    realtime.changed(company, "alerts");
  } catch (e) {
    if (e.code !== 11000) console.error("[monitor] alert not saved:", e.message); // 11000 = another request just opened it
  }
}

// Conditions that are either true or false right now. `wanted` = every problem of these `types` at this moment.
// Writes only when something starts or stops.
async function syncConditions(company, types, wanted) {
  const existing = await MonitorAlert.find({ company: company || null, type: { $in: types }, $or: [{ open: true }, { held: true }] }).lean();
  const want = new Map(wanted.map((w) => [w.key, w]));
  const gone = existing.filter((a) => !want.has(a.key));
  if (gone.length) {
    await MonitorAlert.updateMany({ _id: { $in: gone.map((a) => a._id) }, open: true }, { $set: { open: false, status: "resolved", resolvedBy: "auto", resolvedAt: new Date() } });
    await MonitorAlert.updateMany({ _id: { $in: gone.map((a) => a._id) } }, { $set: { held: false } });
    realtime.changed(company, "alerts", "devices");
  }
  const known = new Set(existing.map((a) => a.key));
  const fresh = wanted.filter((w) => !known.has(w.key));
  for (const w of fresh) await raise(company, w);
  if (fresh.length) realtime.changed(company, "devices");
}

const DEVICE_TYPES = ["device_offline", "device_not_syncing", "sync_failure"];
function deviceProblems(devices, limits, now = Date.now()) {
  const out = [];
  for (const d of devices) {
    const s = deviceState(d, limits, now);
    const id = String(d._id);
    if (s.connection === "offline")
      out.push({ key: `device_offline:${id}`, type: "device_offline", severity: "critical", title: `${d.name} is offline`, detail: `No contact for more than ${limits.deviceOfflineMin} minutes` });
    if (s.sync === "error")
      out.push({ key: `sync_failure:${id}`, type: "sync_failure", severity: "critical", title: `${d.name}: attendance sync failed`, detail: d.syncError.message });
    // Only when it is reachable: an offline device obviously sends nothing, one alert is enough.
    else if (s.connection === "online" && s.sync === "stale")
      out.push({ key: `device_not_syncing:${id}`, type: "device_not_syncing", severity: "warning", title: `${d.name} is online but sends no punches`, detail: `No attendance data for more than ${limits.deviceSyncHours} hours` });
  }
  return out;
}

async function checkCompanies() {
  const devices = await BiometricDevice.find({ isActive: true }).select("company name serialNumber lastSeenAt lastPunchAt syncError").lean();
  const since = new Date(Date.now() - 15 * MIN);
  const [configs, fails, openFor] = await Promise.all([
    MonitorConfig.find({ scope: { $ne: "platform" } }).lean(),
    AuditLog.aggregate([
      { $match: { createdAt: { $gte: since }, action: "auth.login_failed", company: { $ne: null } } },
      { $group: { _id: { company: "$company", user: "$user" }, n: { $sum: 1 }, email: { $first: "$userEmail" }, ips: { $addToSet: "$ip" } } },
    ]),
    MonitorAlert.distinct("company", { company: { $ne: null }, type: { $in: [...DEVICE_TYPES, "suspicious_login"] }, $or: [{ open: true }, { held: true }] }),
  ]);
  const saved = new Map(configs.map((c) => [c.scope, c.thresholds]));
  const by = new Map();
  const row = (c) => by.get(String(c)) || by.set(String(c), { devices: [], fails: [] }).get(String(c));
  devices.forEach((d) => row(d.company).devices.push(d));
  fails.forEach((f) => row(f._id.company).fails.push(f));
  openFor.forEach((c) => row(c)); // so alerts clear after the last device or failure is gone
  for (const [company, v] of by) {
    const limits = withDefaults("company", saved.get(company));
    const logins = v.fails.filter((f) => f.n >= limits.failedLogins).map((f) => ({
      key: `suspicious_login:${f._id.user}`, type: "suspicious_login", severity: "critical", title: `Repeated failed sign-ins: ${f.email}`,
      detail: `${f.n} wrong passwords in 15 minutes from ${f.ips.length} address${f.ips.length === 1 ? "" : "es"}`,
    }));
    await syncConditions(company, [...DEVICE_TYPES, "suspicious_login"], [...deviceProblems(v.devices, limits), ...logins]);
  }
}

const SERVER_TYPES = ["high_error_rate", "high_cpu", "high_ram", "disk_full"];
function serverProblems(s, last5, limits) {
  const out = [];
  const ram = (1 - s.memory.systemFreeMb / s.memory.systemTotalMb) * 100;
  const cpu = s.cpuHostPct ?? s.cpuProcessPct;
  const disk = s.disk ? (1 - s.disk.freeGb / s.disk.totalGb) * 100 : 0;
  const errors = last5.calls ? (last5.c5 / last5.calls) * 100 : 0;
  // A couple of errors on a quiet server is not a rate.
  if (last5.calls >= 20 && errors >= limits.errorRatePct) out.push({ key: "high_error_rate", type: "high_error_rate", severity: "critical", title: "High API error rate", detail: `${errors.toFixed(1)}% of requests failed (5xx) in the last 5 minutes` });
  if (cpu >= limits.cpuPct) out.push({ key: "high_cpu", type: "high_cpu", title: "High CPU usage", detail: `${cpu.toFixed(0)}%` });
  if (ram >= limits.ramPct) out.push({ key: "high_ram", type: "high_ram", title: "High memory usage", detail: `${ram.toFixed(0)}% of system memory in use` });
  if (disk >= limits.diskPct) out.push({ key: "disk_full", type: "disk_full", severity: "critical", title: "Disk almost full", detail: `${disk.toFixed(0)}% used, ${s.disk.freeGb} GB left` });
  return out;
}

const wa = { sent: 0, failed: 0, lastOkAt: null, lastError: null, lastErrorAt: null };
const waOpen = new Set();
function whatsappResult(company, error) {
  if (!error) {
    wa.sent++;
    wa.lastOkAt = new Date();
    if (waOpen.delete(String(company))) syncConditions(company, ["whatsapp_failure"], []).catch(() => {});
    return;
  }
  wa.failed++;
  wa.lastErrorAt = new Date();
  // Meta's reply can echo the phone number: keep only its code and wording.
  wa.lastError = String(error.message || error).replace(/\+?\d{8,}/g, "#").slice(0, 200);
  if (company) {
    waOpen.add(String(company));
    raise(company, { key: "whatsapp_failure", type: "whatsapp_failure", title: "WhatsApp notifications are failing", detail: wa.lastError });
  }
}

async function beat() {
  await MonitorConfig.updateOne({ scope: "platform" }, { $set: { lastBeat: new Date() } }, { upsert: true });
}
async function tick() {
  if (mongoose.connection.readyState !== 1) return;
  const { serverStats } = require("../utils/telemetry");
  await beat();
  await checkCompanies();
  await syncConditions(null, SERVER_TYPES, serverProblems(await serverStats(), api.summary(5).all, await getThresholds(null)));
}

function start() {
  let downSince = null;
  const mins = (ms) => `${Math.max(1, Math.round(ms / MIN))} min`;
  mongoose.connection.on("disconnected", () => (downSince ??= Date.now()));
  mongoose.connection.on("connected", () => {
    if (!downSince) return;
    const ms = Date.now() - downSince;
    downSince = null;
    // Nothing can be stored while the database is away, so the alert is written as soon as it is back.
    raise(null, { key: `database_down:${Date.now()}`, type: "database_down", severity: "critical", title: "Database was disconnected", detail: `For about ${mins(ms)}` });
  });
  mongoose.connection.once("open", async () => {
    try {
      // Remember which alerts were open before the restart, so the next delivered message can close them.
      for (const c of await MonitorAlert.distinct("company", { type: "whatsapp_failure", open: true })) waOpen.add(String(c));
      const last = (await MonitorConfig.findOne({ scope: "platform" }).lean())?.lastBeat;
      const gap = last ? Date.now() - last : 0;
      if (gap > 3 * MIN) await raise(null, { key: `backend_down:${+last}`, type: "backend_down", severity: "critical", title: "Backend was down", detail: `No heartbeat for about ${mins(gap)}` });
    } catch (e) {
      console.error("[monitor] startup check:", e.message);
    }
  });
  let busy = false;
  setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      await tick();
    } catch (e) {
      console.error("[monitor]", e.message);
    }
    busy = false;
  }, MIN).unref();
}

// Linux only; null elsewhere.
function networkBytes() {
  try {
    const rows = fs.readFileSync("/proc/net/dev", "utf8").split("\n").slice(2).map((l) => l.trim().split(/[:\s]+/)).filter((c) => c.length > 9 && c[0] !== "lo");
    return { rx: rows.reduce((s, c) => s + Number(c[1]), 0), tx: rows.reduce((s, c) => s + Number(c[9]), 0) };
  } catch {
    return null;
  }
}

module.exports = { LIMITS, withDefaults, getThresholds, deviceState, deviceProblems, serverProblems, raise, syncConditions, checkCompanies, tick, start, whatsappResult, wa, networkBytes, alertView };
