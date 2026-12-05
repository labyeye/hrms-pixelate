import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import MapView, { Marker, Polyline, PROVIDER_GOOGLE } from 'react-native-maps';

export type MapStaff = {
  id: string;
  lat: number;
  lng: number;
  label: string;
  name: string;
  color: string;
  moving: boolean;
};
export type LiveMapHandle = { fit: () => void; focus: (lat: number, lng: number) => void };
type Props = {
  staff: MapStaff[];
  selectedId: string | null;
  route: [number, number][];
  points: any[];
  /** check-in / check-out places */
  marks?: any[];
  /** changes when another person or day is shown */
  fitId: string;
  onSelect: (id: string) => void;
};
type Point = { latitude: number; longitude: number };

const GLIDE_MS = 4000;
const FRAME_MS = 60;
const PADDING = { top: 60, right: 60, bottom: 60, left: 60 };

/** Moves smoothly to each new position instead of jumping. */
function useGlide(lat: number, lng: number): Point {
  const [pos, setPos] = useState({ latitude: lat, longitude: lng });
  const shown = useRef(pos);
  useEffect(() => {
    const from = shown.current;
    const set = (p: Point) => {
      shown.current = p;
      setPos(p);
    };
    const jump = Math.abs(from.latitude - lat) + Math.abs(from.longitude - lng);
    if (jump === 0) return;
    if (jump > 0.02) {
      set({ latitude: lat, longitude: lng });
      return;
    }
    const t0 = Date.now();
    const timer = setInterval(() => {
      const k = Math.min(1, (Date.now() - t0) / GLIDE_MS);
      set({
        latitude: from.latitude + (lat - from.latitude) * k,
        longitude: from.longitude + (lng - from.longitude) * k,
      });
      if (k === 1) clearInterval(timer);
    }, FRAME_MS);
    return () => clearInterval(timer);
  }, [lat, lng]);
  return pos;
}

function bearing(a: Point, lat: number, lng: number) {
  const r = Math.PI / 180;
  const d = (lng - a.longitude) * r;
  const y = Math.sin(d) * Math.cos(lat * r);
  const x =
    Math.cos(a.latitude * r) * Math.sin(lat * r) -
    Math.sin(a.latitude * r) * Math.cos(lat * r) * Math.cos(d);
  return (Math.atan2(y, x) / r + 360) % 360;
}

/** Custom pins are drawn once, then frozen: redrawing on every frame is slow. */
function useDrawOnce(key: string) {
  const [draw, setDraw] = useState(true);
  useEffect(() => {
    setDraw(true);
    const t = setTimeout(() => setDraw(false), 800);
    return () => clearTimeout(t);
  }, [key]);
  return draw;
}

function StaffPin({
  s,
  selected,
  onPress,
}: {
  s: MapStaff;
  selected: boolean;
  onPress: () => void;
}) {
  const pos = useGlide(s.lat, s.lng);
  const prev = useRef<Point>({ latitude: s.lat, longitude: s.lng });
  const [heading, setHeading] = useState<number | null>(null);
  useEffect(() => {
    const p = prev.current;
    // about 10 m or more counts as movement
    if (Math.abs(p.latitude - s.lat) + Math.abs(p.longitude - s.lng) > 0.0001) {
      setHeading(bearing(p, s.lat, s.lng));
      prev.current = { latitude: s.lat, longitude: s.lng };
    }
  }, [s.lat, s.lng]);
  const car = selected && s.moving && heading != null;
  const draw = useDrawOnce(`${car}|${selected}|${s.color}|${s.label}`);
  return (
    <Marker
      coordinate={pos}
      anchor={{ x: 0.5, y: 0.5 }}
      flat={car}
      rotation={car ? heading : 0}
      tracksViewChanges={draw}
      zIndex={selected ? 10 : 5}
      title={s.name}
      onPress={onPress}
    >
      <View style={styles.pinBox} collapsable={false}>
        {car ? (
          <View style={styles.car}>
            <View style={[styles.glass, styles.glassFront]} />
            <View style={styles.glass} />
          </View>
        ) : (
          <View
            style={[
              styles.pin,
              selected && styles.pinSelected,
              { backgroundColor: s.color },
            ]}
          >
            <Text style={styles.pinText} allowFontScaling={false}>{s.label}</Text>
          </View>
        )}
      </View>
    </Marker>
  );
}

function NumberPin({ p }: { p: any }) {
  const draw = useDrawOnce(String(p.no));
  return (
    <Marker
      coordinate={{ latitude: p.latitude, longitude: p.longitude }}
      anchor={{ x: 0.5, y: 0.85 }}
      tracksViewChanges={draw}
      title={`Point ${p.no}`}
      description={p.address || undefined}
      zIndex={20 + p.no}
    >
      <View style={styles.numBox} collapsable={false}>
        <View style={styles.numRing} />
        <View style={styles.numTip} />
        <View style={styles.numHead}>
          <View style={styles.numInner}>
            <Text style={styles.numText} allowFontScaling={false}>{p.no}</Text>
          </View>
        </View>
      </View>
    </Marker>
  );
}

/** Where the person checked in (green IN) or out (red OUT). */
function PunchPin({ m }: { m: any }) {
  const draw = useDrawOnce(m.type);
  return (
    <Marker
      coordinate={{ latitude: m.latitude, longitude: m.longitude }}
      anchor={{ x: 0.5, y: 0.5 }}
      tracksViewChanges={draw}
      title={`${m.type === 'in' ? 'Check-in' : 'Check-out'} ${new Date(m.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`}
      description={m.address || undefined}
      zIndex={200}
    >
      <View style={styles.pinBox} collapsable={false}>
        <View style={[styles.punch, { backgroundColor: m.type === 'in' ? '#16A34A' : '#B91C1C' }]}>
          <Text style={styles.pinText} allowFontScaling={false}>{m.type.toUpperCase()}</Text>
        </View>
      </View>
    </Marker>
  );
}

/** Google map: staff pins, plus one person's route and numbered points. */
const LiveMap = forwardRef<LiveMapHandle, Props>(function LiveMap(
  { staff, selectedId, route, points, marks = [], fitId, onSelect },
  ref,
) {
  const map = useRef<MapView>(null);
  const [ready, setReady] = useState(false);
  const fitted = useRef('');
  const me = staff.find(s => s.id === selectedId);
  const line: Point[] = (route || [])
    .filter((p: any) => p[0] != null && p[1] != null)
    .map((p: any) => ({ latitude: p[0], longitude: p[1] }));

  const fit = () => {
    const all: Point[] = [
      ...line,
      ...[...points, ...marks].map(p => ({ latitude: p.latitude, longitude: p.longitude })),
      ...staff.map(s => ({ latitude: s.lat, longitude: s.lng })),
    ];
    if (!all.length) return;
    const first = all[0];
    const spread = all.some(
      p => Math.abs(p.latitude - first.latitude) + Math.abs(p.longitude - first.longitude) > 0.002,
    );
    if (spread) map.current?.fitToCoordinates(all, { edgePadding: PADDING, animated: true });
    else map.current?.animateToRegion({ ...first, latitudeDelta: 0.01, longitudeDelta: 0.01 }, 500);
  };
  useImperativeHandle(ref, () => ({
    fit,
    focus: (latitude, longitude) =>
      map.current?.animateToRegion({ latitude, longitude, latitudeDelta: 0.006, longitudeDelta: 0.006 }, 500),
  }));

  // Zoom to everything once per person and day
  useEffect(() => {
    if (!ready || !(line.length || points.length || staff.length)) return;
    if (fitted.current === fitId) return;
    fitted.current = fitId;
    fit();
  });

  // Keep the selected person in view as they move.
  const meLat = me?.lat;
  const meLng = me?.lng;
  const followed = useRef<string | null>(null);
  useEffect(() => {
    if (meLat == null || meLng == null || !ready) {
      followed.current = null;
      return;
    }
    const same = followed.current === selectedId;
    followed.current = selectedId;
    if (!same) return;
    map.current
      ?.getMapBoundaries()
      .then(b => {
        const inside =
          meLat < b.northEast.latitude &&
          meLat > b.southWest.latitude &&
          meLng < b.northEast.longitude &&
          meLng > b.southWest.longitude;
        if (!inside) {
          map.current?.animateCamera({ center: { latitude: meLat, longitude: meLng } });
        }
      })
      .catch(() => {});
  }, [meLat, meLng, selectedId, ready]);

  return (
    <MapView
      ref={map}
      provider={PROVIDER_GOOGLE}
      style={StyleSheet.absoluteFill}
      initialRegion={{ latitude: 20.5937, longitude: 78.9629, latitudeDelta: 25, longitudeDelta: 25 }}
      onMapReady={() => setReady(true)}
      toolbarEnabled={false}
    >
      {line.length > 1 && <Polyline coordinates={line} strokeColor="#1A73E8" strokeWidth={6} />}
      {points.map(p => (
        <NumberPin key={`point-${p.no}`} p={p} />
      ))}
      {marks.map(m => (
        <PunchPin key={`mark-${m.type}`} m={m} />
      ))}
      {staff.map(s => (
        <StaffPin key={s.id} s={s} selected={s.id === selectedId} onPress={() => onSelect(s.id)} />
      ))}
    </MapView>
  );
});

export default LiveMap;

const styles = StyleSheet.create({
  pinBox: { padding: 3, alignItems: 'center', justifyContent: 'center' },
  pin: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 2,
    borderColor: '#0A0A0A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  punch: { width: 38, height: 38, borderRadius: 19, borderWidth: 3, borderColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  pinSelected: { width: 40, height: 40, borderRadius: 20, borderWidth: 3 },
  pinText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  numBox: { width: 44, height: 60, alignItems: 'center' },
  numHead: { position: 'absolute', top: 2, width: 34, height: 34, borderRadius: 17, backgroundColor: '#D50000', alignItems: 'center', justifyContent: 'center' },
  numInner: { width: 23, height: 23, borderRadius: 12, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  numText: { color: '#0A1F5C', fontSize: 12, fontWeight: '700' },
  numTip: {
    position: 'absolute',
    top: 29,
    width: 0,
    height: 0,
    borderLeftWidth: 12,
    borderRightWidth: 12,
    borderTopWidth: 22,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
    borderTopColor: '#D50000',
  },
  numRing: { position: 'absolute', top: 44, width: 38, height: 14, borderRadius: 7, borderWidth: 3, borderColor: '#D50000' },
  car: {
    width: 20,
    height: 38,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: '#fff',
    backgroundColor: '#0A0A0A',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 6,
  },
  glass: { width: 12, height: 4, borderRadius: 2, backgroundColor: '#9CC9FF' },
  glassFront: { height: 8 },
});
