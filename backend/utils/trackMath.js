// Pure GPS maths for live tracking: cleaning, stop detection, distance. Tested by scripts/testTrackMath.js
const MAX_ACCURACY_M = 50; // worse fixes are not drawn or counted
const MAX_SPEED_KMH = 150; // faster jumps are GPS spikes
const STOP_RADIUS_KM = 0.025;
const STOP_MIN_MS = 3 * 60_000;
const MAX_GAP_MS = 10 * 60_000; // silence longer than this is not counted as standing still
const MIN_STEP_KM = 0.015; // smaller moves are wobble

function getDistanceKm(lat1, lon1, lat2, lon2) {
  const r = Math.PI / 180;
  const a =
    Math.sin(((lat2 - lat1) * r) / 2) ** 2 +
    Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(((lon2 - lon1) * r) / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

const time = (p) => +new Date(p.recordedAt);
const between = (a, b) => getDistanceKm(a.latitude, a.longitude, b.latitude, b.longitude);

/** Time-ordered points without weak fixes and impossible jumps. */
function cleanPoints(pings) {
  const out = [];
  const sorted = pings
    .filter((p) => p.latitude != null && p.longitude != null && p.recordedAt && !(p.accuracy > MAX_ACCURACY_M))
    .sort((a, b) => time(a) - time(b));
  for (const p of sorted) {
    const prev = out[out.length - 1];
    if (prev) {
      const km = between(prev, p);
      if (km > 0.1 && km / (Math.max(1000, time(p) - time(prev)) / 3_600_000) > MAX_SPEED_KMH) continue;
    }
    out.push(p);
  }
  return out;
}

/**
 * Splits a shift into stops and trips.
 * Returns { events, path: [[lat,lng]], km, travelMinutes, idleMinutes, points }
 */
function analyse(pings) {
  const pts = cleanPoints(pings);
  const events = [];
  const path = [];
  let last = null; // last vertex of the path
  let trip = null;
  let km = 0;
  const vertex = (lat, lng, at, minStep) => {
    if (!last) {
      last = { lat, lng, at };
      path.push([lat, lng]);
      return;
    }
    const d = getDistanceKm(last.lat, last.lng, lat, lng);
    if (d < minStep) {
      last.at = at; // still at the same spot: a later trip starts from now
      return;
    }
    if (!trip) trip = { type: "move", from: last.at, to: at, km: 0 };
    trip.km += d;
    trip.to = at;
    km += d;
    last = { lat, lng, at };
    path.push([lat, lng]);
  };
  const closeTrip = () => {
    if (trip && trip.km >= 0.03) events.push({ ...trip, km: Math.round(trip.km * 100) / 100 });
    trip = null;
  };

  for (let i = 0; i < pts.length; ) {
    let lat = pts[i].latitude;
    let lng = pts[i].longitude;
    let j = i + 1;
    while (
      j < pts.length &&
      time(pts[j]) - time(pts[j - 1]) <= MAX_GAP_MS &&
      getDistanceKm(lat, lng, pts[j].latitude, pts[j].longitude) <= STOP_RADIUS_KM
    ) {
      // running centre, so one off-centre first fix does not split a stop
      const n = j - i + 1;
      lat += (pts[j].latitude - lat) / n;
      lng += (pts[j].longitude - lng) / n;
      j++;
    }
    const from = pts[i].recordedAt;
    const to = pts[j - 1].recordedAt;
    if (new Date(to) - new Date(from) < STOP_MIN_MS) {
      vertex(pts[i].latitude, pts[i].longitude, from, MIN_STEP_KM);
      i++;
      continue;
    }
    vertex(lat, lng, from, MIN_STEP_KM);
    closeTrip();
    const prev = events[events.length - 1];
    const before = events[events.length - 2];
    // GPS drift: "stop, tiny hop, stop" at one place is one stop
    const same = (s) => s?.type === "stop" && getDistanceKm(s.latitude, s.longitude, lat, lng) <= 2 * STOP_RADIUS_KM;
    let stop = same(prev) ? prev : prev?.type === "move" && prev.km < 0.1 && same(before) ? before : null;
    if (stop) {
      if (stop === before) events.pop();
      stop.to = to;
    } else {
      stop = { type: "stop", from, to, latitude: lat, longitude: lng };
      events.push(stop);
    }
    stop.minutes = Math.round((new Date(stop.to) - new Date(stop.from)) / 60000);
    last.at = to;
    i = j;
  }
  closeTrip();

  const sum = (type, f) => events.filter((e) => e.type === type).reduce((s, e) => s + f(e), 0);
  return {
    points: pts,
    events,
    path,
    km: Math.round(km * 100) / 100,
    travelMinutes: Math.round(sum("move", (e) => new Date(e.to) - new Date(e.from)) / 60000),
    idleMinutes: sum("stop", (e) => e.minutes),
  };
}

/** moving | stopped | offline, from the newest few pings. */
function liveStatus(pings, lastAt, now = Date.now()) {
  if (!lastAt || now - new Date(lastAt) > 3 * 60_000) return "offline";
  const recent = cleanPoints(pings).filter((p) => now - time(p) <= 2 * 60_000);
  const newest = recent[recent.length - 1];
  if (!newest) return "stopped";
  if (newest.speed > 1.2) return "moving";
  return between(recent[0], newest) > 0.04 ? "moving" : "stopped";
}

module.exports = { getDistanceKm, cleanPoints, analyse, liveStatus };
