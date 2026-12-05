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

// Haversine formula to compute distance between two coords in kilometers
function getDistanceKm(lat1, lon1, lat2, lon2) {
  const R = 6371; // Earth radius in km
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

// POST /api/tracking/ping
// Called periodically by the mobile app during work hours
exports.recordPing = async (req, res) => {
  try {
    const { latitude, longitude, recordedAt } = req.body;
    if (
      !Number.isFinite(latitude) || !Number.isFinite(longitude) ||
      Math.abs(latitude) > 90 || Math.abs(longitude) > 180
    ) {
      return res.status(400).json({ success: false, message: "Coordinates required" });
    }
    const num = (v) => (Number.isFinite(v) ? v : null);
    const accuracy = num(req.body.accuracy);
    const speed = num(req.body.speed);
    const battery = num(req.body.battery);

    const companyId = req.user.company;
    let employeeId = req.user.employee;

    if (!employeeId) {
      const emp = await Employee.findOne({ company: companyId, user: req.user._id });
      if (!emp) {
        return res.status(404).json({ success: false, message: "Employee profile not found" });
      }
      employeeId = emp._id;
    }

    // Check company setting: is GPS Live Tracking enabled?
    const setting = await Setting.findOne({ company: companyId });
    if (!setting?.gpsLiveTrackingEnabled) {
      return res.json({
        success: true,
        message: "Live tracking is disabled for this company",
        trackingEnabled: false,
      });
    }

    // Check if employee has tracking enabled
    const employee = await Employee.findById(employeeId);
    // Nothing in the UI ever set the per-employee flag, so tracking never started: the company switch decides.
    if (!employee) {
      return res.json({
        success: true,
        message: "Live tracking is not active for this employee",
        trackingEnabled: false,
      });
    }

    // Duty-Hour Guard: check if employee has checked in and not yet checked out today
    const now = new Date();

    // Attendance has no company field (the employee already scopes it), and check-in stores the row
    // at server-local midnight — match it the same way the attendance controller does.
    const today = new Date(now);
    today.setHours(0, 0, 0, 0);
    const attendance = await Attendance.findOne({
      employee: employeeId,
      date: today,
    });

    // If no check-in yet, or already checked out: do not record
    const hasPunchedIn = !!attendance?.checkIn;
    const hasPunchedOut = !!attendance?.checkOut;

    if (!hasPunchedIn || hasPunchedOut) {
      if (hasPunchedOut) {
        // final save of the day's points
        const key = { company: companyId, employee: employeeId, date: dayOf(attendance.checkOut) };
        LocationLog.findOne(key)
          .then((log) => log && saveVisits(key, buildPoints(buildTimeline(log.pings), log.pings), true))
          .catch((err) => console.error("Saving visit log failed:", err.message));
      }
      return res.json({
        success: true,
        message: hasPunchedOut ? "Shift ended (punched out)" : "Shift not started (not punched in)",
        trackingEnabled: true,
        dutyActive: false,
      });
    }

    // Points saved while offline arrive late with their own time; a wrong phone clock falls back to now
    let pingTime = recordedAt ? new Date(recordedAt) : now;
    if (Number.isNaN(+pingTime) || pingTime > now) pingTime = now;
    if (+pingTime < +new Date(attendance.checkIn) - 60_000) {
      return res.json({ success: true, data: { dutyActive: true, skipped: true } });
    }
    const todayStr = dayOf(pingTime);
    const newPing = {
      latitude,
      longitude,
      accuracy,
      speed,
      battery,
      recordedAt: pingTime,
    };

    let log = await LocationLog.findOne({
      company: companyId,
      employee: employeeId,
      date: todayStr,
    });

    let additionalDist = 0;
    const newest = !log?.lastLocation?.updatedAt || pingTime >= log.lastLocation.updatedAt;
    const weak = accuracy != null && accuracy > 100; // a weak fix can be far off, so it adds no km
    if (newest && !weak && log && log.lastLocation?.latitude && log.lastLocation?.longitude) {
      const dist = getDistanceKm(
        log.lastLocation.latitude,
        log.lastLocation.longitude,
        latitude,
        longitude,
      );
      // Filter out small GPS jitter (< 30 meters) and absurd jumps (> 150 km/h)
      const hours = (pingTime - log.lastLocation.updatedAt) / 3_600_000;
      if (dist >= 0.03 && dist < 50 && dist <= Math.max(0.2, hours * 150)) {
        additionalDist = dist;
      }
    }

    if (!log) {
      log = new LocationLog({
        company: companyId,
        employee: employeeId,
        date: todayStr,
        pings: [newPing],
        lastLocation: {
          latitude,
          longitude,
          accuracy,
          speed: speed ?? null,
          battery,
          updatedAt: pingTime,
        },
        totalDistanceKm: 0,
      });
    } else {
      log.pings.push(newPing);
      // a weak fix replaces the position only when nothing better came for 2 minutes
      if (newest && (!weak || pingTime - (log.lastLocation?.updatedAt || 0) > 120_000)) {
        log.lastLocation = { latitude, longitude, accuracy, speed, battery, updatedAt: pingTime };
      }
      log.totalDistanceKm = Math.round((log.totalDistanceKm + additionalDist) * 100) / 100;
    }

    await log.save();
    const visitKey = { company: companyId, employee: employeeId, date: todayStr };
    saveVisits(visitKey, buildPoints(buildTimeline(log.pings), log.pings)).catch((err) =>
      console.error("Saving visit log failed:", err.message),
    );

    res.json({
      success: true,
      data: {
        totalDistanceKm: log.totalDistanceKm,
        pingCount: log.pings.length,
        dutyActive: true,
      },
    });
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

    const logs = await LocationLog.find({
      company: companyId,
      date: todayStr,
    })
      .populate("employee", "firstName lastName employeeId designation avatar department phone")
      .select("employee lastLocation totalDistanceKm updatedAt");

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
const STOP_RADIUS_KM = 0.12; // points within 120 m of each other count as one place
const STOP_MIN_MS = 5 * 60 * 1000; // staying 5+ minutes counts as a stop

function buildTimeline(pings) {
  const pts = pings
    .filter((p) => p.latitude != null && p.longitude != null && p.recordedAt)
    .sort((a, b) => new Date(a.recordedAt) - new Date(b.recordedAt));
  const clusters = [];
  for (const p of pts) {
    const c = clusters[clusters.length - 1];
    if (c && getDistanceKm(c.lat, c.lng, p.latitude, p.longitude) <= STOP_RADIUS_KM) {
      c.points.push(p);
      c.to = p.recordedAt;
    } else {
      clusters.push({ lat: p.latitude, lng: p.longitude, from: p.recordedAt, to: p.recordedAt, points: [p] });
    }
  }
  const events = [];
  let trip = null;
  const addTripPoint = (p) => {
    if (!trip) trip = { type: "move", from: p.recordedAt, to: p.recordedAt, km: 0, last: p };
    else {
      const d = getDistanceKm(trip.last.latitude, trip.last.longitude, p.latitude, p.longitude);
      if (d >= 0.03 && d < 50) trip.km += d;
      trip.to = p.recordedAt;
      trip.last = p;
    }
  };
  const closeTrip = () => {
    if (trip && trip.km >= 0.05) {
      events.push({ type: "move", from: trip.from, to: trip.to, km: Math.round(trip.km * 100) / 100 });
    }
    trip = null;
  };
  for (const c of clusters) {
    const dur = new Date(c.to) - new Date(c.from);
    if (dur >= STOP_MIN_MS) {
      addTripPoint(c.points[0]);
      closeTrip();
      const n = c.points.length;
      events.push({
        type: "stop",
        from: c.from,
        to: c.to,
        minutes: Math.round(dur / 60000),
        latitude: c.points.reduce((s, p) => s + p.latitude, 0) / n,
        longitude: c.points.reduce((s, p) => s + p.longitude, 0) / n,
      });
      trip = { type: "move", from: c.to, to: c.to, km: 0, last: c.points[n - 1] };
    } else {
      c.points.forEach(addTripPoint);
    }
  }
  closeTrip();

  // Merge "stop, short hop, stop" at the same place into one longer stop (GPS drift, moving between rooms).
  const merged = [];
  for (const e of events) {
    const prev = merged[merged.length - 1];
    const prev2 = merged[merged.length - 2];
    if (e.type === "stop" && prev?.type === "move" && prev.km < 0.25 && prev2?.type === "stop" &&
        getDistanceKm(prev2.latitude, prev2.longitude, e.latitude, e.longitude) < 0.25) {
      merged.pop();
      prev2.to = e.to;
      prev2.minutes = Math.round((new Date(e.to) - new Date(prev2.from)) / 60000);
      continue;
    }
    if (e.type === "stop" && prev?.type === "stop" &&
        getDistanceKm(prev.latitude, prev.longitude, e.latitude, e.longitude) < 0.25) {
      prev.to = e.to;
      prev.minutes = Math.round((new Date(e.to) - new Date(prev.from)) / 60000);
      continue;
    }
    merged.push(e);
  }
  return merged;
}

// Points worth drawing: skips weak GPS fixes and the small wobble of a phone that is standing still.
function cleanPath(pings) {
  const out = [];
  const pts = pings
    .filter((p) => p.latitude != null && p.longitude != null && !(p.accuracy > 100))
    .sort((a, b) => new Date(a.recordedAt) - new Date(b.recordedAt));
  for (const p of pts) {
    const prev = out[out.length - 1];
    if (!prev || getDistanceKm(prev[0], prev[1], p.latitude, p.longitude) >= 0.03) out.push([p.latitude, p.longitude]);
  }
  return out;
}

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

    const events = buildTimeline(log?.pings || []);
    const gps = cleanPath(log?.pings || []);
    let points = buildPoints(buildTimeline(log?.pings || []), log?.pings || []);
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
        totalDistanceKm: log?.totalDistanceKm || 0,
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
