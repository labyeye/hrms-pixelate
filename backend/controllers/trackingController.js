const { liveAddress, searchPlaces } = require("../utils/googleMaps");
const { buildPoints, saveVisits } = require("../utils/visitLog");
const { roadRoute } = require("../utils/roadRoute");
const LocationVisit = require("../models/LocationVisit");
const LocationLog = require("../models/LocationLog");
const Employee = require("../models/Employee");
const Setting = require("../models/Setting");
const Company = require("../models/Company");
const Subscription = require("../models/Subscription");
const Attendance = require("../models/Attendance");
const { getDistanceKm, analyse, liveStatus } = require("../utils/trackMath");

// Calendar day in India; plain UTC puts 00:00-05:30 on the previous day
const dayOf = (d) => new Date(d).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

// The latest address of a moving person is looked up at most once a minute
const endCache = new Map();
async function latestAddress(id, lat, lng) {
  const hit = endCache.get(id);
  if (hit && (Date.now() - hit.at < 60_000 || (hit.lat === lat && hit.lng === lng))) return hit.address;
  const address = await liveAddress(lat, lng);
  if (endCache.size > 2000) endCache.clear();
  endCache.set(id, { at: Date.now(), lat, lng, address });
  return address;
}

const MAX_SHIFT_MS = 18 * 3_600_000; // an unclosed shift stops being tracked after this
const MAX_BATCH = 200;

const num = (v) => (Number.isFinite(v) ? v : null);

function toPing(b, now) {
  const { latitude, longitude, recordedAt } = b || {};
  if (
    !Number.isFinite(latitude) || !Number.isFinite(longitude) ||
    Math.abs(latitude) > 90 || Math.abs(longitude) > 180
  ) return null;
  // Points saved while offline arrive late with their own time; a wrong phone clock falls back to now
  let at = recordedAt ? new Date(recordedAt) : now;
  if (Number.isNaN(+at) || at > now) at = now;
  return {
    latitude,
    longitude,
    accuracy: num(b.accuracy),
    speed: num(b.speed),
    heading: num(b.heading),
    battery: num(b.battery),
    mocked: b.mocked === true,
    recordedAt: at,
  };
}

async function addToLog(companyId, employeeId, att, pings) {
  const date = dayOf(att.checkIn); // a night shift stays in one log
  const key = { company: companyId, employee: employeeId, date };
  const log = (await LocationLog.findOne(key)) || new LocationLog({ ...key, pings: [] });
  const seen = new Set(log.pings.map((p) => +p.recordedAt)); // a retried upload must not double points
  const fresh = pings.filter((p) => !seen.has(+p.recordedAt) && seen.add(+p.recordedAt));
  if (fresh.length) {
    fresh.sort((a, b) => a.recordedAt - b.recordedAt);
    log.attendance = att._id;
    log.pings.push(...fresh);
    const last = fresh[fresh.length - 1];
    const prevAt = log.lastLocation?.updatedAt || 0;
    // a weak fix replaces the position only when nothing better came for 2 minutes
    const best = [...fresh].reverse().find((p) => !(p.accuracy > 50)) || (last.recordedAt - prevAt > 120_000 ? last : null);
    if (best && best.recordedAt >= prevAt) {
      const { recordedAt, ...where } = best;
      log.lastLocation = { ...where, updatedAt: recordedAt };
    }
    log.totalDistanceKm = analyse(log.pings).km;
    await log.save();
  }
  const done = !!att.checkOut;
  if (fresh.length || done) {
    saveVisits(key, buildPoints(analyse(log.pings).events, log.pings), done).catch((err) =>
      console.error("Saving visit log failed:", err.message),
    );
  }
  return fresh.length;
}

/** Check-in is the first point of the day: staff shows on the live map at once, without waiting for the app's first ping. */
exports.seedFromCheckIn = async (companyId, att) => {
  const { lat, lng, accuracy } = att.checkInLocation || {};
  if (!att.checkIn || !Number.isFinite(lat) || !Number.isFinite(lng)) return;
  const setting = await Setting.findOne({ company: companyId }).select("gpsLiveTrackingEnabled").lean();
  if (!setting?.gpsLiveTrackingEnabled) return;
  const ping = toPing({ latitude: lat, longitude: lng, accuracy, recordedAt: att.checkIn }, new Date());
  if (ping) await addToLog(companyId, att.employee, att, [ping]);
};

/** Stores points that fall inside a check-in..check-out window, however late they arrive. */
async function ingest(req, res, raw) {
  const companyId = req.user.company;
  let employeeId = req.user.employee;
  if (!employeeId) {
    const emp = await Employee.findOne({ company: companyId, user: req.user._id });
    if (!emp) return res.status(404).json({ success: false, message: "Employee profile not found" });
    employeeId = emp._id;
  }
  const setting = await Setting.findOne({ company: companyId });
  if (!setting?.gpsLiveTrackingEnabled) {
    return res.json({ success: true, message: "Live tracking is disabled for this company", trackingEnabled: false });
  }

  const now = new Date();
  const shifts = await Attendance.find({
    employee: employeeId,
    date: { $gte: new Date(+now - 4 * 86_400_000) },
    checkIn: { $ne: null },
  })
    .select("checkIn checkOut")
    .lean();
  const endOf = (a) => +(a.checkOut || +a.checkIn + MAX_SHIFT_MS);
  const byShift = new Map();
  for (const p of raw.map((b) => toPing(b, now)).filter(Boolean)) {
    const att = shifts.find((a) => p.recordedAt >= +a.checkIn - 60_000 && p.recordedAt <= endOf(a));
    if (!att) {
      // off duty: never stored. Logged so a phone with a wrong clock is easy to spot.
      console.log(`[tracking] dropped ping emp=${employeeId} at=${p.recordedAt.toISOString()} now=${now.toISOString()} duties=${shifts.length}`);
      continue;
    }
    if (!byShift.has(att)) byShift.set(att, []);
    byShift.get(att).push(p);
  }
  let accepted = 0;
  for (const [att, pings] of byShift) accepted += await addToLog(companyId, employeeId, att, pings);

  console.log(`[tracking] emp=${employeeId} received=${raw.length} accepted=${accepted}`);
  const dutyActive = shifts.some((a) => !a.checkOut && now - a.checkIn < MAX_SHIFT_MS);
  res.json({
    success: true,
    trackingEnabled: true,
    ...(dutyActive ? {} : { dutyActive: false }),
    data: { dutyActive, accepted },
  });
}

// POST /api/tracking/pings  { points: [...] }  (current app: batches)
exports.recordPings = async (req, res) => {
  try {
    const points = req.body?.points;
    if (!Array.isArray(points) || !points.length || points.length > MAX_BATCH) {
      return res.status(400).json({ success: false, message: `Send 1 to ${MAX_BATCH} points` });
    }
    await ingest(req, res, points);
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// POST /api/tracking/ping  (single point: duty check, and older app versions)
exports.recordPing = async (req, res) => {
  try {
    if (!toPing(req.body, new Date())) {
      return res.status(400).json({ success: false, message: "Coordinates required" });
    }
    await ingest(req, res, [req.body]);
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// GET /api/tracking/live
// For Admin/HR: get the most recent positions of all tracked staff today
exports.getLiveTracking = async (req, res) => {
  try {
    const companyId = req.user.company;
    // ?date=YYYY-MM-DD shows a past day; default is today
    const todayStr = /^\d{4}-\d{2}-\d{2}$/.test(req.query.date || "")
      ? req.query.date
      : dayOf(new Date());

    // today also lists a night shift that started yesterday and is still open
    const isToday = todayStr === dayOf(new Date());
    const found = await LocationLog.find({
      company: companyId,
      date: isToday ? { $in: [todayStr, dayOf(Date.now() - 86_400_000)] } : todayStr,
    })
      .populate("employee", "firstName lastName employeeId designation avatar department phone")
      .select({ employee: 1, date: 1, lastLocation: 1, totalDistanceKm: 1, attendance: 1, pings: { $slice: -30 } })
      .lean();
    const open = new Set(
      (
        await Attendance.find({
          employee: { $in: found.map((l) => l.employee?._id).filter(Boolean) },
          date: { $gte: new Date(Date.now() - 2 * 86_400_000) },
          checkIn: { $gte: new Date(Date.now() - MAX_SHIFT_MS) },
          checkOut: null,
        })
          .select("_id")
          .lean()
      ).map((a) => String(a._id)),
    );
    const logs = found
      .filter((l) => l.date === todayStr || open.has(String(l.attendance)))
      .map(({ pings, ...l }) => {
        const onDuty = isToday && open.has(String(l.attendance));
        return {
          ...l,
          onDuty,
          status: onDuty ? liveStatus(pings || [], l.lastLocation?.updatedAt) : "checked_out",
        };
      });

    const setting = await Setting.findOne({ company: companyId }).select("gpsLiveTrackingEnabled");
    const seen = new Set(logs.map((l) => String(l.employee?._id)));
    const waiting = (
      await Employee.find({ company: companyId, status: { $nin: ["terminated", "exited"] } })
        .select("firstName lastName employeeId designation")
        .lean()
    ).filter((e) => !seen.has(String(e._id)));
    res.json({
      success: true,
      data: logs,
      waiting,
      enabled: !!setting?.gpsLiveTrackingEnabled,
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// GET /api/tracking/history/:employeeId
// For Admin/HR: get route breadcrumb history for an employee on a given date
exports.getEmployeeRouteHistory = async (req, res) => {
  try {
    const companyId = req.user.company;
    const { employeeId } = req.params;
    const dateStr = req.query.date || dayOf(new Date());

    if (req.user.role === "employee") {
      const self = await Employee.findOne({ user: req.user._id, company: companyId }).select("_id");
      if (!self || String(self._id) !== String(employeeId)) {
        return res.status(403).json({ success: false, message: "Not allowed" });
      }
    }

    const log = await LocationLog.findOne({
      company: companyId,
      employee: employeeId,
      date: dateStr,
    }).populate("employee", "firstName lastName employeeId designation");

    if (!log) {
      return res.json({
        success: true,
        data: {
          employeeId,
          date: dateStr,
          pings: [],
          totalDistanceKm: 0,
        },
      });
    }

    res.json({
      success: true,
      data: log,
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// GET /api/tracking/timeline/:employeeId?date=YYYY-MM-DD
// The day as a story: check-in, each place they stopped (with address), each trip between stops, check-out.
exports.getEmployeeTimeline = async (req, res) => {
  try {
    const companyId = req.user.company;
    const { employeeId } = req.params;
    const dateStr = /^\d{4}-\d{2}-\d{2}$/.test(req.query.date || "")
      ? req.query.date
      : dayOf(new Date());

    const emp = await Employee.findOne({ _id: employeeId, company: companyId }).select(
      "firstName lastName employeeId designation user",
    );
    if (!emp) return res.status(404).json({ success: false, message: "Employee not found" });
    if (req.user.role === "employee" && String(emp.user) !== String(req.user._id)) {
      return res.status(403).json({ success: false, message: "Not allowed" });
    }

    const log = await LocationLog.findOne({ company: companyId, employee: employeeId, date: dateStr });
    // Attendance rows are stored at server-local midnight
    const day = new Date(`${dateStr}T00:00:00`);
    const att = await Attendance.findOne({ employee: employeeId, date: day }).select(
      "checkIn checkOut status checkInLocation checkOutLocation",
    );

    const day_ = analyse(log?.pings || []);
    const events = day_.events.map((e) => ({ ...e }));
    const gps = day_.path;
    let points = buildPoints(day_.events, log?.pings || []);
    const visitKey = { company: companyId, employee: emp._id, date: dateStr };
    try {
      points = await saveVisits(visitKey, points); // also fills in days from before this feature
    } catch (err) {
      console.error("Saving visit log failed:", err.message);
    }
    // saved address first, so old days cost nothing; otherwise look it up (up to 20 points)
    const saved = new Map(
      (await LocationVisit.find(visitKey).lean()).map((v) => [v.no, v]),
    );
    points = await Promise.all(
      points.map(async (p, i) => ({
        ...p,
        address:
          (saved.has(p.no) &&
          getDistanceKm(saved.get(p.no).latitude, saved.get(p.no).longitude, p.latitude, p.longitude) < 0.06
            ? saved.get(p.no).address
            : null) ||
          (i >= 20
            ? null
            : p.type === "end"
              ? await latestAddress(String(log._id), p.latitude, p.longitude)
              : await liveAddress(p.latitude, p.longitude)),
      })),
    );
    const route = log ? await roadRoute(String(log._id), gps) : [];
    const startAddress = points[0]?.address || null;
    const endAddress = points[points.length - 1]?.address || null;
    // the same addresses for app versions that still read "events"
    const stopPoints = points.filter((p) => p.type === "stop");
    events.filter((e) => e.type === "stop").forEach((e, i) => {
      e.address = stopPoints[i]?.address || null;
    });
    // Where the punch happened; if the punch carried no GPS, the tracked point nearest in time (within 10 min)
    const markAt = (type, at, loc) => {
      if (!at) return null;
      if (loc?.lat != null && loc?.lng != null) {
        return { type, at, latitude: loc.lat, longitude: loc.lng, address: loc.address || null };
      }
      const gap = (p) => Math.abs(new Date(p.recordedAt) - at);
      const near = [...(log?.pings || [])].sort((a, b) => gap(a) - gap(b))[0];
      return near && gap(near) <= 10 * 60_000
        ? { type, at, latitude: near.latitude, longitude: near.longitude, address: null }
        : null;
    };
    const marks = [
      markAt("in", att?.checkIn, att?.checkInLocation),
      markAt("out", att?.checkOut, att?.checkOutLocation),
    ].filter(Boolean);
    if (att?.checkIn) events.unshift({ type: "checkin", at: att.checkIn });
    if (att?.checkOut) events.push({ type: "checkout", at: att.checkOut });

    res.json({
      success: true,
      data: {
        employee: emp,
        date: dateStr,
        totalDistanceKm: day_.km,
        travelMinutes: day_.travelMinutes,
        idleMinutes: day_.idleMinutes,
        mockCount: (log?.pings || []).filter((p) => p.mocked).length,
        // for route playback: [lat, lng, time]
        track: day_.points.map((p) => [p.latitude, p.longitude, p.recordedAt]),
        pingCount: log?.pings?.length || 0,
        firstPingAt: log?.pings?.[0]?.recordedAt || null,
        lastPingAt: log?.lastLocation?.updatedAt || null,
        route,
        points,
        marks,
        checkIn: att?.checkIn || null,
        checkOut: att?.checkOut || null,
        lastLocation: log?.lastLocation || null,
        start: gps.length ? { latitude: gps[0][0], longitude: gps[0][1], address: startAddress } : null,
        end: gps.length
          ? { latitude: gps[gps.length - 1][0], longitude: gps[gps.length - 1][1], address: endAddress }
          : null,
        onDuty: !!att?.checkIn && !att?.checkOut,
        events,
      },
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};

// PUT /api/tracking/settings
// Admin toggles live tracking addon or interval
exports.updateTrackingSettings = async (req, res) => {
  try {
    const companyId = req.user.company;
    const { enabled, intervalMinutes } = req.body;

    if (enabled) {
      const company = await Company.findById(companyId).select("subscription");
      const sub = company?.subscription
        ? await Subscription.findById(company.subscription).select("geoTracking")
        : null;
      if (sub && sub.geoTracking === false)
        return res.status(403).json({
          success: false,
          message:
            "Live GPS tracking is part of the Geo Tracking plan. Contact Pixelate Nest to upgrade.",
        });
    }

    const setting = await Setting.findOneAndUpdate(
      { company: companyId },
      {
        ...(enabled !== undefined ? { gpsLiveTrackingEnabled: !!enabled } : {}),
        ...(intervalMinutes ? { gpsTrackingIntervalMinutes: Math.max(2, Number(intervalMinutes)) } : {}),
      },
      { new: true, upsert: true },
    );

    res.json({
      success: true,
      data: {
        gpsLiveTrackingEnabled: setting.gpsLiveTrackingEnabled,
        gpsTrackingIntervalMinutes: setting.gpsTrackingIntervalMinutes,
      },
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
};


// GET /api/tracking/places?q=
// Place search for choosing an office location (keeps the Google key out of the app)
exports.findPlaces = async (req, res) => {
  const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
  if (q.length < 2 || q.length > 200) {
    return res.status(400).json({ success: false, message: "Enter 2 to 200 characters" });
  }
  try {
    res.json({ success: true, data: await searchPlaces(q) });
  } catch {
    res.status(502).json({ success: false, message: "Place search is unavailable" });
  }
};
