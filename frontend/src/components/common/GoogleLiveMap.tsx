import { useEffect, useRef, useState } from "react";
import { loadGoogle, onGoogleAuthFailure } from "@/lib/googleMaps";

type Staff = { id: string; lat: number; lng: number; label: string; moving: boolean; color: string; title: string };
type Stop = { no: number; stay: string; lat: number; lng: number; title: string };
type End = { lat: number; lng: number; title: string };
type Props = {
  staff: Staff[];
  route: [number, number][];
  stops: Stop[];
  ends: { a: End; b: End | null } | null;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  fitPoints: [number, number][];
  fitKey: string;
  onFail: () => void;
};

const xml = (s: string) => s.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);

function circleSvg(size: number, fill: string, stroke: string, width: number, text = "") {
  const c = size / 2;
  return (
    "data:image/svg+xml;charset=UTF-8," +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><circle cx="${c}" cy="${c}" r="${
        c - width / 2
      }" fill="${fill}" stroke="${stroke}" stroke-width="${width}"/><text x="${c}" y="${c}" dy=".35em" text-anchor="middle" fill="#fff" font-family="system-ui,sans-serif" font-weight="700" font-size="${Math.round(
        size * 0.36,
      )}">${xml(text)}</text></svg>`,
    )
  );
}

/** Numbered stop with the time spent there, e.g. "2 · 25 min". */
function stopSvg(text: string, w: number) {
  return (
    "data:image/svg+xml;charset=UTF-8," +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="26"><rect x="1" y="1" width="${w - 2}" height="24" rx="12" fill="#DC2626" stroke="#fff" stroke-width="2"/><text x="${
        w / 2
      }" y="13" dy=".35em" text-anchor="middle" fill="#fff" font-family="system-ui,sans-serif" font-weight="700" font-size="12">${xml(text)}</text></svg>`,
    )
  );
}

/** Car seen from above, turned to the direction of travel. */
function carSvg(deg: number) {
  return (
    "data:image/svg+xml;charset=UTF-8," +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48"><g transform="rotate(${deg} 24 24)"><rect x="15" y="6" width="18" height="36" rx="7" fill="#0A0A0A" stroke="#fff" stroke-width="2"/><rect x="18" y="13" width="12" height="7" rx="2" fill="#9CC9FF"/><rect x="18" y="32" width="12" height="4" rx="2" fill="#9CC9FF"/></g></svg>`,
    )
  );
}

/** Direction of travel in degrees (0 = north). */
function bearing(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const r = Math.PI / 180;
  const y = Math.sin((b.lng - a.lng) * r) * Math.cos(b.lat * r);
  const x =
    Math.cos(a.lat * r) * Math.sin(b.lat * r) - Math.sin(a.lat * r) * Math.cos(b.lat * r) * Math.cos((b.lng - a.lng) * r);
  return (Math.round(Math.atan2(y, x) / r / 10) * 10 + 360) % 360;
}

const GLIDE_MS = 4000;

/** Google map with staff pins, the selected person's route and numbered stops. */
export default function GoogleLiveMap(props: Props) {
  const { fitPoints, fitKey } = props;
  const el = useRef<HTMLDivElement>(null);
  const [ctx, setCtx] = useState<{ google: any; map: any } | null>(null);
  const pins = useRef(new Map<string, any>());
  const line = useRef<any>(null);
  const glides = useRef(new Map<string, number>());
  const headings = useRef(new Map<string, number>());
  const followed = useRef("");
  const fitted = useRef("");
  const latest = useRef(props);
  latest.current = props;

  useEffect(() => {
    let dead = false;
    const markers = pins.current;
    const anims = glides.current;
    const off = onGoogleAuthFailure(() => latest.current.onFail());
    loadGoogle()
      .then((google) => {
        if (dead || !el.current) return;
        const map = new google.maps.Map(el.current, {
          center: { lat: 20.5937, lng: 78.9629 },
          zoom: 5,
          streetViewControl: false,
          fullscreenControl: false,
          gestureHandling: "greedy",
        });
        line.current = new google.maps.Polyline({ map, strokeColor: "#024BAB", strokeWeight: 5, strokeOpacity: 0.85 });
        setCtx({ google, map });
      })
      .catch(() => {
        if (!dead) latest.current.onFail();
      });
    return () => {
      dead = true;
      off();
      anims.forEach((id) => cancelAnimationFrame(id));
      anims.clear();
      markers.forEach((m) => m.setMap(null));
      markers.clear();
      line.current?.setMap(null);
    };
  }, []);

  // Runs on every render; existing pins are moved instead of being recreated, so the map does not flicker.
  useEffect(() => {
    if (!ctx) return;
    const { google, map } = ctx;
    const { staff, route, stops, ends, selectedId } = latest.current;
    const seen = new Set<string>();
    const put = (key: string, lat: number, lng: number, size: number, url: string, title: string, zIndex: number, width = size) => {
      seen.add(key);
      let m = pins.current.get(key);
      if (!m) {
        m = new google.maps.Marker({ map });
        pins.current.set(key, m);
        if (key.startsWith("staff:")) {
          const id = key.slice(6);
          m.addListener("click", () => latest.current.onSelect(latest.current.selectedId === id ? null : id));
        }
      }
      const target = m.get("target");
      if (!target || target.lat !== lat || target.lng !== lng) {
        const from = m.getPosition();
        m.set("target", { lat, lng });
        cancelAnimationFrame(glides.current.get(key) ?? 0);
        const a = from && { lat: from.lat(), lng: from.lng() };
        // staff pins glide to the new spot; a jump of more than ~2 km is moved at once
        if (!a || !key.startsWith("staff:") || Math.abs(a.lat - lat) + Math.abs(a.lng - lng) > 0.02) m.setPosition({ lat, lng });
        else {
          const t0 = performance.now();
          const step = (t: number) => {
            const k = Math.min(1, Math.max(0, (t - t0) / GLIDE_MS));
            m.setPosition({ lat: a.lat + (lat - a.lat) * k, lng: a.lng + (lng - a.lng) * k });
            if (k < 1) glides.current.set(key, requestAnimationFrame(step));
          };
          glides.current.set(key, requestAnimationFrame(step));
        }
      }
      if (m.get("iconUrl") !== url) {
        m.set("iconUrl", url);
        m.setIcon({
          url,
          scaledSize: new google.maps.Size(width, size),
          anchor: new google.maps.Point(width / 2, size / 2),
        });
      }
      if (m.getTitle() !== title) m.setTitle(title);
      if (m.getZIndex() !== zIndex) m.setZIndex(zIndex);
    };

    const showRoute = route.length > 1;
    line.current.setPath(showRoute ? route.map(([lat, lng]) => ({ lat, lng })) : []);
    if (showRoute) {
      if (ends) put("a", ends.a.lat, ends.a.lng, 34, circleSvg(34, "#16A34A", "#fff", 3, "A"), ends.a.title, 700);
      if (ends?.b) put("b", ends.b.lat, ends.b.lng, 34, circleSvg(34, "#DC2626", "#fff", 3, "B"), ends.b.title, 1100);
      stops.forEach((s) => {
        const text = `${s.no} · ${s.stay}`;
        const w = 22 + text.length * 7;
        put(`stop:${s.no}`, s.lat, s.lng, 26, stopSvg(text, w), s.title, 800, w);
      });
    }
    staff.forEach((s) => {
      const on = s.id === selectedId;
      const size = on ? 40 : 32;
      const t = pins.current.get(`staff:${s.id}`)?.get("target");
      // about 10 m or more counts as movement
      if (t && Math.abs(t.lat - s.lat) + Math.abs(t.lng - s.lng) > 0.0001) headings.current.set(s.id, bearing(t, s));
      const heading = headings.current.get(s.id);
      if (on && s.moving && heading !== undefined) {
        put(`staff:${s.id}`, s.lat, s.lng, 48, carSvg(heading), s.title, 1000);
        return;
      }
      put(`staff:${s.id}`, s.lat, s.lng, size, circleSvg(size, s.color, "#0A0A0A", on ? 3 : 2, s.label), s.title, on ? 1000 : 600);
    });
    // keep the selected person in view as they move
    const me = staff.find((s) => s.id === selectedId);
    const spot = me ? `${me.id}:${me.lat},${me.lng}` : "";
    if (me && followed.current.startsWith(`${me.id}:`) && followed.current !== spot) {
      if (map.getBounds() && !map.getBounds().contains({ lat: me.lat, lng: me.lng })) map.panTo({ lat: me.lat, lng: me.lng });
    }
    followed.current = spot;

    pins.current.forEach((m, key) => {
      if (seen.has(key)) return;
      cancelAnimationFrame(glides.current.get(key) ?? 0);
      glides.current.delete(key);
      m.setMap(null);
      pins.current.delete(key);
    });
  });

  // Fit to everyone once, then to the selected route when someone is picked.
  useEffect(() => {
    if (!ctx || !fitPoints.length || fitted.current === fitKey) return;
    fitted.current = fitKey;
    const { google, map } = ctx;
    const bounds = new google.maps.LatLngBounds();
    fitPoints.forEach(([lat, lng]) => bounds.extend({ lat, lng }));
    if (bounds.getNorthEast().equals(bounds.getSouthWest())) {
      map.setCenter(bounds.getCenter());
      map.setZoom(15);
    } else map.fitBounds(bounds, 40);
  }, [ctx, fitPoints, fitKey]);

  return <div ref={el} className="h-full w-full" />;
}
