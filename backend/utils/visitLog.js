// Saves the numbered points of a day in the database (LocationVisit).
const LocationVisit = require("../models/LocationVisit");
const { reverseGeocode } = require("./geocode");

const SAVE_EVERY_MS = 60_000;
const lastSave = new Map();

/** Turns the day's stops and trips into points 1, 2, 3 ... */
function buildPoints(events, pings) {
  const pts = pings
    .filter((p) => p.latitude != null && p.longitude != null && p.recordedAt && !(p.accuracy > 100))
    .sort((a, b) => new Date(a.recordedAt) - new Date(b.recordedAt));
  if (!pts.length) return [];
  const first = pts[0];
  const last = pts[pts.length - 1];
  const points = [];
  const add = (type, p, reachedAt, leftAt, minutes, km) =>
    points.push({
      no: points.length + 1,
      type,
      latitude: p.latitude,
      longitude: p.longitude,
      reachedAt,
      leftAt,
      minutes,
      kmFromPrevious: Math.round(km * 100) / 100,
    });

  let km = 0;
  if (events[0]?.type !== "stop") add("start", first, first.recordedAt, events.length ? events[0].from : null, 0, 0);
  for (const e of events) {
    if (e.type === "move") {
      km += e.km;
      continue;
    }
    add("stop", e, e.from, e.to, e.minutes, km);
    km = 0;
  }
  const tail = points[points.length - 1];
  if (events[events.length - 1]?.type === "move") add("end", last, last.recordedAt, null, 0, km);
  else tail.leftAt = null; // still here, or the day ended here
  return points;
}

const metres = (a, b) =>
  Math.hypot(
    (a.latitude - b.latitude) * 111_320,
    (a.longitude - b.longitude) * 111_320 * Math.cos((a.latitude * Math.PI) / 180),
  );

/** Saves the points (at most once a minute per day, unless force) and returns them with saved addresses. */
async function saveVisits({ company, employee, date }, points, force = false) {
  if (!points.length) return points;
  const id = `${employee}|${date}`;
  const key = { company, employee, date };
  if (!force && Date.now() - (lastSave.get(id) || 0) < SAVE_EVERY_MS) return points;
  if (lastSave.size > 5000) lastSave.clear();
  lastSave.set(id, Date.now());

  const old = new Map((await LocationVisit.find(key).lean()).map((v) => [v.no, v]));
  const out = points.map((p) => {
    const o = old.get(p.no);
    // an address stays only while the point is still the same place
    return { ...p, address: o?.address && metres(o, p) < 60 ? o.address : null };
  });
  await LocationVisit.bulkWrite(
    out.map((p) => ({ updateOne: { filter: { ...key, no: p.no }, update: { $set: p }, upsert: true } })),
    { ordered: false },
  );
  await LocationVisit.deleteMany({ ...key, no: { $gt: out.length } });

  // Saved addresses come from OpenStreetMap, because Google's may not be stored. Finished points only.
  for (const p of out) {
    if (p.address || p.type === "end") continue;
    reverseGeocode(p.latitude, p.longitude)
      .then(
        (address) =>
          address &&
          LocationVisit.updateOne(
            { ...key, no: p.no, latitude: p.latitude, longitude: p.longitude },
            { $set: { address } },
          ),
      )
      .catch(() => {});
  }
  return out;
}

module.exports = { buildPoints, saveVisits };
