import { Fragment, useState, useEffect, useCallback, useMemo, useRef } from "react";
import { MapContainer, TileLayer, Marker, Polyline, Tooltip, useMap } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import GoogleLiveMap from "@/components/common/GoogleLiveMap";
import { GMAPS_KEY } from "@/lib/googleMaps";
import { AppLayout } from "@/components/layout/AppLayout";
import { trackingAPI } from "@/services/api";
import { useToast } from "@/hooks/use-toast";
import {
  Navigation,
  RefreshCw,
  Clock,
  Battery,
  MapPin,
  ExternalLink,
  ShieldAlert,
  Search,
  Gauge,
  X,
  CalendarDays,
  Maximize2,
  Minimize2,
} from "lucide-react";

const POLL_MS = 5_000;
const LIVE_MS = 2 * 60_000; // updated in the last 2 min = live
const STALE_MS = 15 * 60_000; // older than 15 min = signal lost

type Freshness = "live" | "recent" | "lost";

function freshness(updatedAt?: string, past = false): Freshness {
  if (!updatedAt || past) return "lost";
  const age = Date.now() - new Date(updatedAt).getTime();
  if (age <= LIVE_MS) return "live";
  if (age <= STALE_MS) return "recent";
  return "lost";
}

const COLORS: Record<Freshness, string> = {
  live: "#16A34A",
  recent: "#F59E0B",
  lost: "#9CA3AF",
};
const LABELS: Record<Freshness, string> = {
  live: "Live",
  recent: "Delayed",
  lost: "Signal lost",
};

const STATUS: Record<string, { label: string; color: string }> = {
  moving: { label: "Moving", color: "#16A34A" },
  stopped: { label: "Stopped", color: "#F59E0B" },
  offline: { label: "Offline", color: "#9CA3AF" },
  checked_out: { label: "Checked out", color: "#9CA3AF" },
};
// the server's status, turned to offline if the page itself has gone stale
const statusOf = (item: any) =>
  item.status !== "checked_out" && freshness(item.lastLocation?.updatedAt) !== "live"
    ? STATUS.offline
    : STATUS[item.status] || STATUS.offline;

function ago(updatedAt?: string) {
  if (!updatedAt) return "—";
  const s = Math.max(0, Math.round((Date.now() - new Date(updatedAt).getTime()) / 1000));
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  return new Date(updatedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

const todayStr = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const hhmm = (d?: string) =>
  d ? new Date(d).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "—";
const mins = (n: number) => (n >= 60 ? `${Math.floor(n / 60)} h ${n % 60} min` : `${n} min`);

function initials(emp: any) {
  return `${emp?.firstName?.[0] || ""}${emp?.lastName?.[0] || ""}`.toUpperCase() || "?";
}

function pinIcon(emp: any, f: Freshness, selected: boolean) {
  const size = selected ? 40 : 32;
  return L.divIcon({
    className: "",
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    html: `<div style="width:${size}px;height:${size}px;border-radius:50%;background:${COLORS[f]};border:${
      selected ? 3 : 2
    }px solid #0A0A0A;color:#fff;font:700 ${selected ? 13 : 11}px system-ui;display:flex;align-items:center;justify-content:center;box-shadow:0 2px 6px rgba(0,0,0,.35)">${initials(
      emp,
    )}</div>`,
  });
}

const stopIcon = (n: number) =>
  L.divIcon({
    className: "",
    iconSize: [26, 26],
    iconAnchor: [13, 13],
    html: `<div style="width:26px;height:26px;border-radius:50%;background:#DC2626;border:2px solid #fff;color:#fff;font:700 12px system-ui;display:flex;align-items:center;justify-content:center;box-shadow:0 1px 4px rgba(0,0,0,.4)">${n}</div>`,
  });

/** Fits the map to all staff once, then to the selected route when one is picked. */
function FitBounds({ points, fitKey }: { points: [number, number][]; fitKey: string }) {
  const map = useMap();
  const done = useRef("");
  useEffect(() => {
    if (!points.length || done.current === fitKey) return;
    done.current = fitKey;
    if (points.length === 1) map.setView(points[0], 15);
    else map.fitBounds(L.latLngBounds(points), { padding: [40, 40], maxZoom: 16 });
  }, [points, fitKey, map]);
  return null;
}

export default function LiveTrackingPage() {
  const { toast } = useToast();
  // Without a working Google key the page uses the OpenStreetMap map
  const [useGoogle, setUseGoogle] = useState(!!GMAPS_KEY);
  const googleFailed = useCallback(() => setUseGoogle(false), []);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [logs, setLogs] = useState<any[]>([]);
  const [waiting, setWaiting] = useState<any[]>([]);
  const [enabled, setEnabled] = useState(true);
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [route, setRoute] = useState<[number, number][]>([]);
  const [timeline, setTimeline] = useState<any>(null);
  const wanted = useRef("");
  const [focus, setFocus] = useState<{ lat: number; lng: number } | null>(null);
  const [big, setBig] = useState(false);
  const [date, setDate] = useState(todayStr());
  const isToday = date === todayStr();
  const [, setTick] = useState(0);
  // route playback: index into timeline.track, null = off
  const [replay, setReplay] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await trackingAPI.getLive(date);
      setLogs(res.data || []);
      setWaiting((res as any).waiting || []);
      setEnabled((res as any).enabled !== false);
    } catch (err: any) {
      toast({
        title: "Failed to load live tracking",
        description: err.message,
        variant: "destructive",
      });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [toast, date]);

  const loadTimeline = useCallback(
    async (employeeId: string) => {
      try {
        const res: any = await trackingAPI.getTimeline(employeeId, date);
        if (wanted.current !== `${employeeId}|${date}`) return; // another person or day was picked meanwhile
        setRoute((res?.data?.route || []).filter((p: any) => p[0] != null && p[1] != null));
        setTimeline(res?.data || null);
      } catch {
        // keep what is on screen; the next update tries again
      }
    },
    [date],
  );

  useEffect(() => {
    load();
    // past days don't change, so only today is polled
    const interval = setInterval(() => {
      if (isToday && document.visibilityState === "visible") load();
    }, POLL_MS);
    // re-render the "x s ago" labels and colours between polls
    const clock = setInterval(() => setTick((t) => t + 1), 5_000);
    return () => {
      clearInterval(interval);
      clearInterval(clock);
    };
  }, [load, isToday]);

  const selectedSeenAt = logs.find((l) => String(l.employee?._id) === selectedId)?.lastLocation?.updatedAt;

  // Clear the old trail as soon as another person or day is picked
  useEffect(() => {
    wanted.current = `${selectedId}|${date}`;
    setFocus(null);
    setRoute([]);
    setTimeline(null);
    setReplay(null);
    setPlaying(false);
  }, [selectedId, date]);

  const track: [number, number, string][] = timeline?.track || [];
  useEffect(() => {
    if (!playing) return;
    // a whole day plays in about 30 seconds
    const step = Math.max(1, Math.round(track.length / 150));
    const t = setInterval(() => setReplay((i) => Math.min(track.length - 1, (i ?? 0) + step)), 200);
    return () => clearInterval(t);
  }, [playing, track.length]);
  useEffect(() => {
    if (playing && replay === track.length - 1) setPlaying(false);
  }, [playing, replay, track.length]);

  // Keep the selected person's trail and timeline growing as new points arrive.
  useEffect(() => {
    if (!selectedId) {
      setRoute([]);
      setTimeline(null);
      return;
    }
    loadTimeline(selectedId);
  }, [selectedId, selectedSeenAt, loadTimeline]);

  const located = useMemo(
    () => logs.filter((l) => l.lastLocation?.latitude != null && l.lastLocation?.longitude != null),
    [logs],
  );

  const filtered = located.filter((item) => {
    if (!search.trim()) return true;
    const name = `${item.employee?.firstName || ""} ${item.employee?.lastName || ""}`.toLowerCase();
    const code = (item.employee?.employeeId || "").toLowerCase();
    const q = search.toLowerCase();
    return name.includes(q) || code.includes(q);
  });

  const sorted = [...filtered].sort(
    (a, b) =>
      new Date(b.lastLocation?.updatedAt || 0).getTime() -
      new Date(a.lastLocation?.updatedAt || 0).getTime(),
  );

  const selected = located.find((l) => String(l.employee?._id) === selectedId);
  const points: any[] = selected ? timeline?.points || [] : [];
  const stops = points.filter((p) => p.type === "stop");
  const marks: any[] = selected ? timeline?.marks || [] : [];
  const markTitle = (m: any) =>
    `${m.type === "in" ? "Check-in" : "Check-out"} ${hhmm(m.at)}${m.address ? `
${m.address}` : ""}`;
  const stoppedMin = stops.reduce((s, p) => s + (p.minutes || 0), 0);
  const liveCount = located.filter((l) => l.onDuty && freshness(l.lastLocation?.updatedAt) === "live").length;
  const dutyCount = located.filter((l) => l.onDuty).length;
  const at = selected && replay != null ? track[replay] : undefined;

  const fitPoints: [number, number][] = selected
    ? route.length
      ? route
      : [[selected.lastLocation.latitude, selected.lastLocation.longitude]]
    : located.map((l) => [l.lastLocation.latitude, l.lastLocation.longitude]);
  const fitKey = selected
    ? `${date}:sel:${selectedId}:${route.length ? "route" : "pt"}`
    : `${date}:all:${located.length > 0}`;

  return (
    <AppLayout title="Live Field Tracking">
      <div className="space-y-4">
        <div className="border-2 border-black bg-[#EFF6FF] p-4 flex items-center gap-3 shadow-[3px_3px_0px_0px_rgba(0,0,0,1)]">
          <ShieldAlert className="w-5 h-5 text-[#024BAB] shrink-0" />
          <p className="text-xs font-medium text-[#1E40AF]">
            <span className="font-bold">Duty-Hour Protected:</span> Location is shared only between Check-In and
            Check-Out, even if the app is closed. Staff off-duty are never tracked.
          </p>
        </div>

        {!enabled && (
          <div className="border-2 border-black bg-[#FEF3C7] p-4 flex items-center justify-between gap-3 shadow-[3px_3px_0px_0px_rgba(0,0,0,1)]">
            <p className="text-xs font-medium text-black">
              <span className="font-bold">Live tracking is OFF</span> for your company, so no location is being
              recorded.
            </p>
            <button
              onClick={async () => {
                try {
                  await trackingAPI.updateSettings({ enabled: true });
                  load();
                } catch (err: any) {
                  toast({ title: "Could not turn on", description: err.message, variant: "destructive" });
                }
              }}
              className="border-2 border-black bg-[#024BAB] text-white px-4 py-2 text-xs font-bold uppercase tracking-wider shrink-0"
            >
              Turn on
            </button>
          </div>
        )}

        <div className="flex flex-col sm:flex-row gap-3 items-center justify-between">
          <div className="flex flex-wrap items-center gap-4 text-xs font-bold">
            <label className="flex items-center gap-2 border-2 border-black bg-white px-3 py-1.5">
              <CalendarDays className="w-3.5 h-3.5" />
              <input
                id="tracking-date"
                type="date"
                value={date}
                max={todayStr()}
                onChange={(e) => {
                  if (!e.target.value) return;
                  setSelectedId(null);
                  setLoading(true);
                  setDate(e.target.value);
                }}
                className="bg-transparent text-xs font-bold focus:outline-none"
              />
            </label>
            {isToday ? (
              <>
                <span className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#16A34A] animate-pulse" /> {liveCount} live
                </span>
                <span className="text-muted-foreground">{dutyCount} on duty now</span>
                <span className="text-muted-foreground">Updates every {POLL_MS / 1000}s</span>
              </>
            ) : (
              <>
                <span className="text-muted-foreground">{located.length} tracked on this day</span>
                <button onClick={() => { setSelectedId(null); setDate(todayStr()); }} className="underline text-[#024BAB]">
                  Back to today
                </button>
              </>
            )}
          </div>
          <button
            onClick={() => {
              setRefreshing(true);
              load();
            }}
            disabled={refreshing}
            className="flex items-center gap-2 border-2 border-black bg-white px-4 py-2 text-xs font-bold uppercase tracking-wider shadow-[2px_2px_0px_0px_rgba(0,0,0,1)]"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>

        {loading ? (
          <div className="py-20 text-center">
            <div className="w-8 h-8 border-4 border-black border-t-transparent rounded-full animate-spin mx-auto mb-3" />
            <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Loading field positions...
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-[320px_1fr] gap-4">
            {/* Staff list */}
            <div className="border-2 border-black bg-white shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] flex flex-col lg:h-[620px]">
              <div className="p-3 border-b-2 border-black relative">
                <Search className="absolute left-6 top-[22px] h-4 w-4 text-muted-foreground" />
                <input
                  type="text"
                  placeholder="Search field staff..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 border-2 border-black bg-white text-xs font-medium focus:outline-none"
                />
              </div>
              <div className="overflow-y-auto flex-1 max-h-[420px] lg:max-h-none">
                {sorted.length === 0 ? (
                  <div className="p-8 text-center">
                    <Navigation className="w-10 h-10 text-gray-300 mx-auto mb-2" />
                    <p className="text-xs font-bold uppercase">No one on duty yet</p>
                    <p className="text-xs text-muted-foreground mt-1">
                      Staff appear here once they check in on the mobile app.
                    </p>
                  </div>
                ) : (
                  sorted.map((item) => {
                    const emp = item.employee;
                    const loc = item.lastLocation;
                    const st = statusOf(item);
                    const id = String(emp?._id);
                    const active = id === selectedId;
                    return (
                      <button
                        key={item._id}
                        onClick={() => setSelectedId(active ? null : id)}
                        className={`w-full text-left px-3 py-3 border-b border-gray-200 flex items-center gap-3 hover:bg-[#F8FAFC] ${
                          active ? "bg-[#EFF6FF]" : ""
                        }`}
                      >
                        <span
                          className="w-9 h-9 rounded-full border-2 border-black text-white text-xs font-bold flex items-center justify-center shrink-0"
                          style={{ background: isToday ? st.color : COLORS.lost }}
                        >
                          {initials(emp)}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-bold truncate">
                            {emp ? `${emp.firstName} ${emp.lastName}` : "Field Employee"}
                          </span>
                          <span className="block text-[11px] text-muted-foreground">
                            {isToday ? (
                              <>
                                <span style={{ color: st.color }} className="font-bold">
                                  {st.label}
                                </span>{" "}
                                · {ago(loc?.updatedAt)}
                                {item.status === "moving" && loc?.speed != null && ` · ${Math.round(loc.speed * 3.6)} km/h`}
                                {loc?.battery != null && ` · ${loc.battery}%`}
                                {loc?.mocked && <b className="text-[#B91C1C]"> · Fake GPS</b>}
                              </>
                            ) : (
                              <>Last seen {hhmm(loc?.updatedAt)}</>
                            )}{" "}
                            · {item.totalDistanceKm || 0} km
                          </span>
                        </span>
                      </button>
                    );
                  })
                )}
                {waiting.length > 0 && (
                  <div className="p-3">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-2">
                      No location {isToday ? "today" : "on this day"} ({waiting.length})
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {waiting
                        .filter(
                          (e) =>
                            !search.trim() ||
                            `${e.firstName} ${e.lastName} ${e.employeeId}`
                              .toLowerCase()
                              .includes(search.toLowerCase()),
                        )
                        .map((e) => (
                          <span key={e._id} className="border border-gray-300 px-2 py-0.5 text-[11px]">
                            {e.firstName} {e.lastName}
                          </span>
                        ))}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Map */}
            <div
              className={
                big
                  ? "fixed inset-0 z-[2000] bg-white"
                  : "border-2 border-black shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] relative h-[480px] lg:h-[620px]"
              }
            >
              <button
                onClick={() => setBig(!big)}
                className="absolute bottom-6 left-1/2 -translate-x-1/2 z-[1000] flex items-center gap-2 bg-black/70 text-white px-4 py-2 text-sm rounded"
              >
                {big ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
                {big ? "Minimize" : "Maximize"}
              </button>
              {useGoogle ? (
                <GoogleLiveMap
                  staff={[...located.filter((item) =>
                    // once the day is over the last numbered point shows where they ended
                    String(item.employee?._id) !== selectedId || !points.length || (isToday && timeline?.onDuty),
                  ).map((item) => {
                    const id = String(item.employee?._id);
                    const f = freshness(item.lastLocation?.updatedAt, !isToday);
                    return {
                      id,
                      lat: item.lastLocation.latitude,
                      lng: item.lastLocation.longitude,
                      label: initials(item.employee),
                      moving: isToday && statusOf(item) === STATUS.moving,
                      color: isToday ? statusOf(item).color : COLORS[f],
                      title: `${item.employee?.firstName || ""} ${item.employee?.lastName || ""} · ${ago(item.lastLocation?.updatedAt)}`,
                    };
                  }), ...(at ? [{ id: "replay", lat: at[0], lng: at[1], label: "▶", moving: false, color: "#7C3AED", title: hhmm(at[2]) }] : [])]}
                  route={selected ? route : []}
                  points={points.map((p) => ({
                    no: p.no,
                    lat: p.latitude,
                    lng: p.longitude,
                    title: `${p.no} · reached ${hhmm(p.reachedAt)}${p.leftAt ? ` · left ${hhmm(p.leftAt)}` : ""}${
                      p.minutes ? ` · stayed ${mins(p.minutes)}` : ""
                    }${p.address ? `\n${p.address}` : ""}`,
                  }))}
                  marks={marks.map((m) => ({ type: m.type, lat: m.latitude, lng: m.longitude, title: markTitle(m) }))}
                  focus={focus}
                  selectedId={selectedId}
                  onSelect={setSelectedId}
                  fitPoints={fitPoints}
                  fitKey={fitKey}
                  onFail={googleFailed}
                />
              ) : (
              <MapContainer
                center={[20.5937, 78.9629]}
                zoom={5}
                scrollWheelZoom
                style={{ height: "100%", width: "100%" }}
              >
                <TileLayer
                  attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
                  url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
                  maxZoom={19}
                />
                <FitBounds points={fitPoints} fitKey={fitKey} />
                {at && (
                  <Marker position={[at[0], at[1]]} zIndexOffset={2000} icon={pinIcon({ firstName: "▶" }, "live", true)}>
                    <Tooltip direction="top" offset={[0, -16]}>{hhmm(at[2])}</Tooltip>
                  </Marker>
                )}
                {marks.map((m) => (
                  <Marker
                    key={`mark-${m.type}`}
                    position={[m.latitude, m.longitude]}
                    zIndexOffset={600}
                    icon={L.divIcon({
                      className: "",
                      iconSize: [38, 38],
                      html: `<div style="width:38px;height:38px;border-radius:50%;border:3px solid #fff;background:${m.type === "in" ? "#16A34A" : "#B91C1C"};color:#fff;font:700 12px system-ui;display:flex;align-items:center;justify-content:center">${m.type.toUpperCase()}</div>`,
                    })}
                  >
                    <Tooltip direction="top" offset={[0, -18]}>{markTitle(m)}</Tooltip>
                  </Marker>
                ))}
                {selected && route.length > 1 && (
                  <>
                    <Polyline positions={route} pathOptions={{ color: "#1A73E8", weight: 6, opacity: 0.95 }} />
                    {points.map((p) => (
                      <Marker key={`point-${p.no}`} position={[p.latitude, p.longitude]} icon={stopIcon(p.no)} zIndexOffset={500}>
                        <Tooltip direction="top" offset={[0, -12]}>
                          <b>Point {p.no}</b> · {hhmm(p.reachedAt)}
                          {p.minutes ? ` · stayed ${mins(p.minutes)}` : ""}
                          {p.address ? <><br />{p.address}</> : null}
                        </Tooltip>
                      </Marker>
                    ))}
                  </>
                )}
                {located.map((item) => {
                  const id = String(item.employee?._id);
                  const f = freshness(item.lastLocation?.updatedAt, !isToday);
                  const isSel = id === selectedId;
                  return (
                    <Marker
                      key={item._id}
                      position={[item.lastLocation.latitude, item.lastLocation.longitude]}
                      icon={pinIcon(item.employee, f, isSel)}
                      zIndexOffset={isSel ? 1000 : 0}
                      eventHandlers={{ click: () => setSelectedId(isSel ? null : id) }}
                    >
                      <Tooltip direction="top" offset={[0, -16]}>
                        <b>
                          {item.employee?.firstName} {item.employee?.lastName}
                        </b>{" "}
                        · {ago(item.lastLocation?.updatedAt)}
                      </Tooltip>
                    </Marker>
                  );
                })}
              </MapContainer>
              )}

              {selected && (
                <div className="absolute top-3 right-3 z-[1000] w-72 border-2 border-black bg-white p-4 shadow-[3px_3px_0px_0px_rgba(0,0,0,1)]">
                  <div className="flex items-start justify-between gap-2 mb-3">
                    <div>
                      <p className="text-sm font-bold">
                        {selected.employee?.firstName} {selected.employee?.lastName}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {selected.employee?.designation || "Staff"}
                        {selected.employee?.phone ? ` · ${selected.employee.phone}` : ""}
                      </p>
                    </div>
                    <button onClick={() => setSelectedId(null)} aria-label="Close">
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs mb-3">
                    <span className="flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5" />{" "}
                      {isToday ? ago(selected.lastLocation?.updatedAt) : `Last ${hhmm(selected.lastLocation?.updatedAt)}`}
                    </span>
                    <span className="flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5" /> {selected.totalDistanceKm || 0} km {isToday ? "today" : ""}
                    </span>
                    <span className="flex items-center gap-1.5">
                      <Gauge className="w-3.5 h-3.5" />
                      {selected.lastLocation?.speed != null
                        ? `${Math.round(selected.lastLocation.speed * 3.6)} km/h`
                        : "—"}
                    </span>
                    <span className="flex items-center gap-1.5">
                      <Battery className="w-3.5 h-3.5" />
                      {selected.lastLocation?.battery != null ? `${selected.lastLocation.battery}%` : "—"}
                    </span>
                  </div>
                  <a
                    href={`https://www.google.com/maps/search/?api=1&query=${selected.lastLocation.latitude},${selected.lastLocation.longitude}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full flex items-center justify-center gap-2 border-2 border-black bg-[#024BAB] text-white py-2 text-xs font-bold uppercase tracking-wider"
                  >
                    <ExternalLink className="w-3.5 h-3.5" /> Open in Google Maps
                  </a>
                </div>
              )}
            </div>
          </div>
        )}

        {selected && timeline && (
          <div className="border-2 border-black bg-white p-5 shadow-[4px_4px_0px_0px_rgba(0,0,0,1)]">
            <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4">
              <h3 className="text-sm font-bold uppercase tracking-wider">
                Location log · {selected.employee?.firstName} {selected.employee?.lastName}
              </h3>
              <p className="text-xs text-muted-foreground">
                {new Date(`${date}T00:00:00`).toLocaleDateString("en-IN", {
                  weekday: "short",
                  day: "numeric",
                  month: "short",
                  year: "numeric",
                })}{" "}
                · {timeline.totalDistanceKm || 0} km · {stops.length} stops ({mins(stoppedMin)}) ·{" "}
                {timeline.pingCount} location points
              </p>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2 mb-4 text-xs">
              {[
                ["Distance", `${timeline.totalDistanceKm || 0} km`],
                ["Travel time", mins(timeline.travelMinutes || 0)],
                ["Idle / stop time", mins(timeline.idleMinutes || 0)],
                ["Check-in / out", `${hhmm(timeline.checkIn)} / ${hhmm(timeline.checkOut)}`],
              ].map(([k, v]) => (
                <div key={k} className="border-2 border-black p-2">
                  <p className="text-muted-foreground">{k}</p>
                  <p className="text-sm font-bold">{v}</p>
                </div>
              ))}
            </div>
            {marks.some((m) => m.address) && (
              <p className="text-xs mb-3">
                {marks.filter((m) => m.address).map((m) => (
                  <span key={m.type} className="block">
                    <b>{m.type === "in" ? "Check-in" : "Check-out"}:</b> {m.address}
                  </span>
                ))}
              </p>
            )}
            {timeline.mockCount > 0 && (
              <p className="text-xs font-bold text-[#B91C1C] mb-3">
                {timeline.mockCount} points came from a fake GPS app.
              </p>
            )}
            {track.length > 1 && (
              <div className="flex items-center gap-3 mb-4 text-xs font-bold">
                <button
                  onClick={() => {
                    if (!playing && (replay == null || replay >= track.length - 1)) setReplay(0);
                    setPlaying(!playing);
                  }}
                  className="border-2 border-black bg-[#024BAB] text-white px-4 py-1.5 uppercase tracking-wider"
                >
                  {playing ? "Pause" : "Play route"}
                </button>
                <input
                  type="range"
                  aria-label="Route playback position"
                  min={0}
                  max={track.length - 1}
                  value={replay ?? 0}
                  onChange={(e) => {
                    setPlaying(false);
                    setReplay(Number(e.target.value));
                  }}
                  className="flex-1"
                />
                <span className="tabular-nums w-16">{at ? hhmm(at[2]) : "—"}</span>
              </div>
            )}
            {points.length ? (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b-2 border-black text-left text-xs">
                      <th className="py-2 pr-4">Point</th>
                      <th className="py-2 pr-4">Place</th>
                      <th className="py-2 pr-4">Reached</th>
                      <th className="py-2 pr-4">Left</th>
                      <th className="py-2 pr-4">Stayed</th>
                      <th className="py-2">Distance from last point</th>
                    </tr>
                  </thead>
                  <tbody>
                    {timeline.checkIn && (
                      <tr className="border-b border-gray-200 bg-[#DCFCE7]">
                        <td className="py-2 pr-4 pl-2" colSpan={6}>Checked in at <b>{hhmm(timeline.checkIn)}</b></td>
                      </tr>
                    )}
                    {points.map((p, i) => {
                      const prev = points[i - 1];
                      return (
                      <Fragment key={p.no}>
                      {prev?.leftAt && (
                        <tr className="border-b border-gray-200 bg-[#EFF6FF] text-[#1A73E8] text-xs">
                          <td className="py-1.5 pl-2" colSpan={6}>
                            Travelled from point {prev.no} to point {p.no}: left <b>{hhmm(prev.leftAt)}</b>, reached <b>{hhmm(p.reachedAt)}</b>
                            {" "}({mins(Math.max(0, Math.round((+new Date(p.reachedAt) - +new Date(prev.leftAt)) / 60000)))}, {p.kmFromPrevious} km)
                          </td>
                        </tr>
                      )}
                      <tr
                        onClick={() => setFocus({ lat: p.latitude, lng: p.longitude })}
                        className="border-b border-gray-200 cursor-pointer hover:bg-[#F8FAFC] align-top"
                      >
                        <td className="py-2 pr-4">
                          <span className="inline-flex w-7 h-7 rounded-full bg-[#D50000] text-white text-xs font-bold items-center justify-center">
                            {p.no}
                          </span>
                        </td>
                        <td className="py-2 pr-4 min-w-[220px]">
                          {p.type === "start" && <b>Start · </b>}
                          {p.address || `${p.latitude.toFixed(5)}, ${p.longitude.toFixed(5)}`}
                        </td>
                        <td className="py-2 pr-4 tabular-nums whitespace-nowrap">{hhmm(p.reachedAt)}</td>
                        <td className="py-2 pr-4 tabular-nums whitespace-nowrap">
                          {p.leftAt ? hhmm(p.leftAt) : isToday && timeline.onDuty ? "Here now" : "Last point"}
                        </td>
                        <td className="py-2 pr-4 whitespace-nowrap">{p.minutes ? mins(p.minutes) : "—"}</td>
                        <td className="py-2 whitespace-nowrap">{p.no === 1 ? "—" : `${p.kmFromPrevious} km`}</td>
                      </tr>
                      </Fragment>
                      );
                    })}
                    {timeline.checkOut && (
                      <tr className="bg-[#FEE2E2]">
                        <td className="py-2 pr-4 pl-2" colSpan={6}>Checked out at <b>{hhmm(timeline.checkOut)}</b></td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">No movement recorded for this day yet.</p>
            )}
          </div>
        )}
      </div>
    </AppLayout>
  );
}
