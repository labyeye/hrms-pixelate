// Google Maps for the server (key: GOOGLE_MAPS_SERVER_KEY). Falls back to OpenStreetMap when Google is unavailable.
// Google results are shown, never saved to the database: Google's terms restrict storing them.
const { reverseGeocode } = require("./geocode");

const CACHE_MS = 60 * 60_000; // the live page polls, so repeat lookups are kept in memory for an hour
const CACHE_MAX = 5000;
const PAUSE_MS = 5 * 60_000; // after a Google failure, use OpenStreetMap for a while
const cache = new Map();
let pausedUntil = 0;

const key = () => process.env.GOOGLE_MAPS_SERVER_KEY;
const googleOn = () => !!key() && Date.now() >= pausedUntil;

function pause(reason) {
  pausedUntil = Date.now() + PAUSE_MS;
  console.warn(`Google Maps unavailable (${reason}); using OpenStreetMap for 5 minutes`);
}

async function liveAddress(lat, lng) {
  if (typeof lat !== "number" || typeof lng !== "number") return null;
  const k = `${lat.toFixed(4)},${lng.toFixed(4)}`;
  const hit = cache.get(k);
  if (hit && hit.until > Date.now()) return hit.address;
  if (googleOn()) {
    try {
      const r = await fetch(
        `https://maps.googleapis.com/maps/api/geocode/json?latlng=${lat},${lng}&language=en&key=${key()}`,
        { signal: AbortSignal.timeout(6000) },
      );
      const j = await r.json();
      if (j.status === "OK" && j.results?.[0]?.formatted_address) {
        const address = j.results[0].formatted_address;
        if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
        cache.set(k, { address, until: Date.now() + CACHE_MS });
        return address;
      }
      if (j.status !== "ZERO_RESULTS") pause(j.status || `HTTP ${r.status}`);
    } catch (err) {
      pause(err.name);
    }
  }
  return reverseGeocode(lat, lng);
}

async function searchPlaces(q) {
  if (googleOn()) {
    try {
      const r = await fetch("https://places.googleapis.com/v1/places:searchText", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Goog-Api-Key": key(),
          "X-Goog-FieldMask": "places.id,places.displayName,places.formattedAddress,places.location",
        },
        body: JSON.stringify({ textQuery: q, regionCode: "IN", languageCode: "en", pageSize: 5 }),
        signal: AbortSignal.timeout(6000),
      });
      if (r.ok) {
        const j = await r.json();
        return (j.places || [])
          .filter((p) => p.location)
          .map((p) => ({
            place_id: p.id,
            lat: p.location.latitude,
            lon: p.location.longitude,
            display_name: [p.displayName?.text, p.formattedAddress].filter(Boolean).join(", "),
          }));
      }
      pause(`HTTP ${r.status}`);
    } catch (err) {
      pause(err.name);
    }
  }
  const r = await fetch(
    `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&countrycodes=in&q=${encodeURIComponent(q)}`,
    { headers: { "User-Agent": "NestHR-attendance-report/1.0" }, signal: AbortSignal.timeout(8000) },
  );
  if (!r.ok) throw new Error("Place search is unavailable");
  const list = await r.json();
  return list.map(({ place_id, lat, lon, display_name }) => ({ place_id, lat, lon, display_name }));
}

module.exports = { liveAddress, searchPlaces };
