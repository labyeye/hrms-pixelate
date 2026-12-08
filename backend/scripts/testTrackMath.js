// node scripts/testTrackMath.js
const assert = require("assert");
const { analyse, liveStatus } = require("../utils/trackMath");

const t0 = Date.parse("2026-12-08T04:00:00Z");
const M = 1 / 111_320; // one metre of latitude
const at = (sec, metres, extra = {}) => ({
  latitude: 26 + metres * M,
  longitude: 75,
  accuracy: 10,
  recordedAt: new Date(t0 + sec * 1000),
  ...extra,
});

const pings = [];
for (let s = 0; s <= 300; s += 30) pings.push(at(s, s % 60 ? 6 : 0)); // 5 min still, with wobble
for (let i = 1; i <= 100; i++) pings.push(at(300 + i * 10, i * 12)); // 1.2 km in 12 m steps
for (let s = 1330; s <= 1600; s += 30) pings.push(at(s, 1200)); // stop again
pings.push(at(700, 9000)); // spike
pings.push(at(710, 5000, { accuracy: 400 })); // weak fix

const r = analyse(pings);
assert.deepStrictEqual(r.events.map((e) => e.type), ["stop", "move", "stop"]);
assert.ok(r.km > 1.1 && r.km < 1.3, `km ${r.km}`);
assert.ok(r.events[0].minutes >= 5 && r.events[2].minutes >= 4);
assert.ok(r.travelMinutes >= 13 && r.travelMinutes <= 19, `travel ${r.travelMinutes}`);

// a 2 hour silence at the same place is not a 2 hour stop
assert.strictEqual(analyse([at(0, 0), at(60, 0), at(7260, 0), at(7320, 0)]).idleMinutes, 0);

assert.strictEqual(liveStatus(pings, at(1600, 0).recordedAt, t0 + 1610_000), "stopped");
assert.strictEqual(liveStatus(pings, at(1000, 0).recordedAt, t0 + 1005_000), "moving");
assert.strictEqual(liveStatus(pings, at(1600, 0).recordedAt, t0 + 2000_000), "offline");
console.log("trackMath OK", { km: r.km, travel: r.travelMinutes, idle: r.idleMinutes });
