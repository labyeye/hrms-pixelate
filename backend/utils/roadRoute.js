// Turns GPS points into a line that follows the roads (Google Roads API, key: GOOGLE_MAPS_SERVER_KEY).
// Any part Google cannot match stays as plain GPS points. Results live in memory only.
const CHUNK = 100; // Google's limit per request
const TAIL_MS = 60_000; // the newest part is matched again at most once a minute
const KEEP_MS = 60 * 60_000;
const PAUSE_MS = 5 * 60_000;
const MAX_LOGS = 500;
const cache = new Map(); // log id -> { usedAt, full: Map, tail }
const running = new Map();
let pausedUntil = 0;

async function snap(points) {
  const key = process.env.GOOGLE_MAPS_SERVER_KEY;
  if (!key || Date.now() < pausedUntil) return null;
  try {
    const path = points.map((p) => `${p[0]},${p[1]}`).join("|");
    const r = await fetch(
      `https://roads.googleapis.com/v1/snapToRoads?interpolate=true&path=${encodeURIComponent(path)}&key=${key}`,
      { signal: AbortSignal.timeout(6000) },
    );
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const out = ((await r.json()).snappedPoints || []).map((p) => [p.location.latitude, p.location.longitude]);
    return out.length > 1 ? out : points;
  } catch (err) {
    pausedUntil = Date.now() + PAUSE_MS;
    console.warn(`Google Roads unavailable (${err.message}); showing plain GPS lines for 5 minutes`);
    return null;
  }
}

async function build(id, points) {
  const now = Date.now();
  let c = cache.get(id);
  if (!c || now - c.usedAt > KEEP_MS) c = { full: new Map(), tail: null };
  c.usedAt = now;
  cache.delete(id);
  cache.set(id, c);
  if (cache.size > MAX_LOGS) cache.delete(cache.keys().next().value);

  const path = [];
  // chunks share one point so the line has no gaps
  for (let s = 0; s < points.length - 1; s += CHUNK - 1) {
    const part = points.slice(s, s + CHUNK);
    if (part.length === CHUNK) {
      const k = `${part[0]}|${part[CHUNK - 1]}`;
      let got = c.full.get(k);
      if (!got) {
        got = await snap(part);
        if (got) c.full.set(k, got);
      }
      path.push(...(got || part));
      continue;
    }
    const k = `${s}|${part[0]}`;
    const t = c.tail;
    const same = t && t.k === k && part.length >= t.count;
    if (same && (part.length === t.count || now - t.at < TAIL_MS)) {
      path.push(...t.path, ...part.slice(t.count));
      continue;
    }
    const got = await snap(part);
    if (got) c.tail = { k, at: now, count: part.length, path: got };
    path.push(...(got || part));
  }
  return path;
}

/** points: [[lat, lng], ...] in time order. Two people opening the same route share one lookup. */
function roadRoute(id, points) {
  if (points.length < 2) return Promise.resolve(points);
  if (running.has(id)) return running.get(id);
  const p = build(id, points).finally(() => running.delete(id));
  running.set(id, p);
  return p;
}

module.exports = { roadRoute };
