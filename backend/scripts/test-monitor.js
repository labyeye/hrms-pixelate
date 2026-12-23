// Checks the pure logic behind Live Metrics. No database. Run: node scripts/test-monitor.js
const assert = require("assert");
const { makeStore } = require("../utils/apiStats");
const { withDefaults, deviceState, deviceProblems, serverProblems } = require("../services/monitorService");
const { auditFor, routeOf } = require("../middleware/monitor");
const { isPlatformAdmin } = require("../utils/realtime");
const now = 1.8e12, MIN = 60000, ago = (m) => new Date(now - m * MIN);

// timings: P95 is a bucket edge capped at the real maximum; minutes older than an hour drop out
const s = makeStore();
for (let i = 0; i < 95; i++) s.record("a", 8, { now });
for (let i = 0; i < 5; i++) s.record("a", 900, { now, status: 500 });
let r = s.summary(60, now);
assert.deepStrictEqual([r.all.calls, r.all.p95, r.all.p99, r.all.c5, r.status[500]], [100, 10, 900, 5, 5]);
s.record("b", 1, { now: now + 61 * MIN });
r = s.summary(60, now + 61 * MIN);
assert.strictEqual(r.all.calls, 1);
assert.strictEqual(makeStore().summary(60, now).all.p95, null);

// thresholds: junk and out-of-range values fall back to the default
assert.deepStrictEqual(withDefaults("company", { deviceOfflineMin: 30, failedLogins: 1, deviceSyncHours: "x" }), { deviceOfflineMin: 30, deviceSyncHours: 48, failedLogins: 5 });

// a device can be online and still not be syncing
const L = withDefaults("company");
const d = (o) => ({ _id: "1", name: "Gate", serialNumber: "S", ...o });
assert.deepStrictEqual(deviceState(d({}), L, now), { connection: "never", sync: "none" });
assert.deepStrictEqual(deviceState(d({ lastSeenAt: ago(1), lastPunchAt: ago(5) }), L, now), { connection: "online", sync: "ok" });
assert.deepStrictEqual(deviceState(d({ lastSeenAt: ago(1), lastPunchAt: ago(49 * 60) }), L, now), { connection: "online", sync: "stale" });
assert.deepStrictEqual(deviceState(d({ lastSeenAt: ago(16), lastPunchAt: ago(20) }), L, now), { connection: "offline", sync: "ok" });
assert.strictEqual(deviceState(d({ serialNumber: "", lastSeenAt: ago(9999) }), L, now).connection, "no_heartbeat");
const types = (o) => deviceProblems([d(o)], L, now).map((p) => p.type);
assert.deepStrictEqual(types({ lastSeenAt: ago(60), lastPunchAt: ago(49 * 60) }), ["device_offline"]);
assert.deepStrictEqual(types({ lastSeenAt: ago(1), lastPunchAt: ago(49 * 60) }), ["device_not_syncing"]);
assert.deepStrictEqual(types({ lastSeenAt: ago(1), syncError: { at: ago(1), message: "x" } }), ["sync_failure"]);
assert.deepStrictEqual(types({ serialNumber: "", lastSeenAt: ago(9999) }), []);

// server alerts; two errors out of three requests on a quiet server is not a rate
const P = withDefaults("platform");
const srv = (o) => ({ memory: { systemFreeMb: 50, systemTotalMb: 100 }, cpuHostPct: 10, disk: { freeGb: 50, totalGb: 100 }, ...o });
assert.deepStrictEqual(serverProblems(srv(), { calls: 3, c5: 2 }, P), []);
assert.deepStrictEqual(serverProblems(srv({ cpuHostPct: 90, disk: { freeGb: 5, totalGb: 100 }, memory: { systemFreeMb: 5, systemTotalMb: 100 } }), { calls: 100, c5: 6 }, P).map((x) => x.type), ["high_error_rate", "high_cpu", "high_ram", "disk_full"]);

// audit rows for writes no controller records itself
const act = (...a) => auditFor(...a)?.action;
assert.strictEqual(act("POST", "/api/payroll/process", 200, "hr_manager"), "payroll.processed");
assert.strictEqual(act("POST", "/api/payroll/process", 500, "hr_manager"), "payroll.process_failed");
assert.strictEqual(act("PUT", "/api/payroll/abc/paid?x=1", 200, "hr_manager"), "payroll.paid");
assert.strictEqual(act("POST", "/api/holidays", 201, "super_admin"), "holidays.created");
assert.strictEqual(act("POST", "/api/holidays", 400, "super_admin"), undefined);
assert.strictEqual(act("POST", "/api/tasks", 201, "employee"), undefined);

// endpoint names never contain ids or tokens
const rt = (originalUrl, path, user) => routeOf({ originalUrl, user, route: path && { path } });
assert.strictEqual(rt("/api/employees/64b0c0c0c0c0c0c0c0c0c0c0?x=1", "/:id"), "/api/employees/:id");
assert.strictEqual(rt("/api/monitor/alerts/64b0c0c0c0c0c0c0c0c0c0c0/resolve", "/alerts/:id/:action"), "/api/monitor/alerts/:id/:action");
assert.strictEqual(rt("/api/employees/", "/"), "/api/employees");
assert.strictEqual(rt("/api/health", "/api/health"), "/api/health");
assert.strictEqual(rt("/api/admin/64b0c0c0c0c0c0c0c0c0c0c0", null, {}), "/api/admin/:id");
assert.strictEqual(rt("/api/anything/secret", null), "unmatched");

// platform access needs both the role and the id on the list
process.env.PLATFORM_ADMIN_USER_IDS = "u1, u2";
assert.deepStrictEqual([{ _id: "u2", role: "super_admin" }, { _id: "u2", role: "hr_manager" }, { _id: "u3", role: "super_admin" }, null].map(isPlatformAdmin), [true, false, false, false]);
delete process.env.PLATFORM_ADMIN_USER_IDS;
assert.strictEqual(isPlatformAdmin({ _id: "", role: "super_admin" }), false);
console.log("test-monitor: ok");
process.exit(0);
