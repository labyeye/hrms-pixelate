// Rolling 60-minute API + MongoDB timing, in memory only: monitoring must not add database writes.
// Endpoints are keyed by their route pattern ("GET /api/employees/:id"), never by the real URL, so no ids or tokens are kept.
// ponytail: per process and lost on restart; move to Redis if the API ever runs as several processes.
const MIN = 60000;
const KEEP = 60;
const SLOW_QUERY_MS = 200;
const BOUNDS = [5, 10, 25, 50, 75, 100, 150, 200, 300, 500, 750, 1000, 1500, 2000, 3000, 5000, 10000, 30000];
const startedAt = Date.now();

const cell = () => ({ n: 0, ms: 0, max: 0, c4: 0, c5: 0, fail: 0, hist: new Array(BOUNDS.length + 1).fill(0) });
const add = (c, ms, status) => {
  c.n++;
  c.ms += ms;
  if (ms > c.max) c.max = ms;
  if (status >= 500) c.c5++;
  else if (status >= 400) c.c4++;
  const i = BOUNDS.findIndex((b) => ms <= b);
  c.hist[i < 0 ? BOUNDS.length : i]++;
};
const merge = (into, c) => {
  for (const k of ["n", "ms", "c4", "c5", "fail"]) into[k] += c[k];
  into.max = Math.max(into.max, c.max);
  c.hist.forEach((v, i) => (into.hist[i] += v));
  return into;
};
// Upper edge of the bucket holding the p-th request, i.e. "p% of requests took at most this long".
const percentile = (c, p) => {
  if (!c.n) return null;
  let seen = 0;
  for (let i = 0; i < c.hist.length; i++) {
    seen += c.hist[i];
    if (seen >= c.n * p) return Math.round(Math.min(BOUNDS[i] ?? c.max, c.max));
  }
  return Math.round(c.max);
};
const view = (c) => ({
  calls: c.n, avgMs: c.n ? Math.round(c.ms / c.n) : null, p95: percentile(c, 0.95), p99: percentile(c, 0.99), maxMs: Math.round(c.max),
  c4: c.c4, c5: c.c5, failed: c.fail,
});

// minute -> { all, routes: Map, status: {} }
const makeStore = () => {
  const minutes = new Map();
  const at = (now) => {
    const m = Math.floor(now / MIN);
    let b = minutes.get(m);
    if (!b) {
      minutes.set(m, (b = { all: cell(), keys: new Map(), status: {} }));
      for (const k of minutes.keys()) if (k <= m - KEEP) minutes.delete(k);
    }
    return b;
  };
  return {
    record(key, ms, { status = 200, failed = false, now = Date.now() } = {}) {
      const b = at(now);
      add(b.all, ms, status);
      if (!b.keys.has(key) && b.keys.size >= 400) key = "other";
      if (!b.keys.has(key)) b.keys.set(key, cell());
      add(b.keys.get(key), ms, status);
      if (failed) {
        b.all.fail++;
        b.keys.get(key).fail++;
      }
      b.status[status] = (b.status[status] || 0) + 1;
    },
    // Totals for the last `mins` minutes.
    summary(mins = KEEP, now = Date.now()) {
      const from = Math.floor(now / MIN) - mins;
      const all = cell();
      const keys = new Map();
      const status = {};
      for (const [m, b] of minutes) {
        if (m <= from) continue;
        merge(all, b.all);
        for (const [k, c] of b.keys) keys.set(k, merge(keys.get(k) || cell(), c));
        for (const [s, n] of Object.entries(b.status)) status[s] = (status[s] || 0) + n;
      }
      return { all: view(all), rows: [...keys].map(([name, c]) => ({ name, ...view(c) })), status };
    },
  };
};

const api = makeStore();
const db = makeStore();
const slow = []; // newest first; collection + command + time only, never the filter values

const TIMED = new Set(["find", "aggregate", "count", "distinct", "insert", "update", "delete", "findAndModify", "getMore"]);
const lastDbError = { at: null, message: null };
function watchMongo(client) {
  const open = new Map();
  client.on("commandStarted", (e) => {
    if (!TIMED.has(e.commandName)) return;
    if (open.size > 5000) open.clear();
    const coll = e.commandName === "getMore" ? e.command.collection : e.command[e.commandName];
    open.set(e.requestId, String(coll));
  });
  const end = (e, failed) => {
    const coll = open.get(e.requestId);
    if (coll === undefined) return;
    open.delete(e.requestId);
    db.record(`${coll}.${e.commandName}`, e.duration, { failed });
    if (failed) Object.assign(lastDbError, { at: new Date(), message: `${coll}.${e.commandName}: ${e.failure?.codeName || e.failure?.name || "failed"}` });
    if (e.duration >= SLOW_QUERY_MS) {
      slow.unshift({ at: new Date(), collection: coll, command: e.commandName, ms: Math.round(e.duration) });
      slow.length = Math.min(slow.length, 50);
    }
  };
  client.on("commandSucceeded", (e) => end(e, false));
  client.on("commandFailed", (e) => end(e, true));
}

module.exports = { api, db, slow, lastDbError, watchMongo, makeStore, startedAt, SLOW_QUERY_MS };
