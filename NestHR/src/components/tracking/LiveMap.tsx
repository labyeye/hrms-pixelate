import React, { useEffect, useRef, useState } from 'react';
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
type Props = {
  staff: MapStaff[];
  selectedId: string | null;
  timeline: any;
  stops: any[];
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

function TextPin({
  text,
  color,
  point,
  title,
  note,
  zIndex,
}: {
  text: string;
  color: string;
  point: Point;
  title: string;
  note?: string;
  zIndex: number;
}) {
  const draw = useDrawOnce(text);
  return (
    <Marker
      coordinate={{ latitude: point.latitude, longitude: point.longitude }}
      anchor={{ x: 0.5, y: 0.5 }}
      tracksViewChanges={draw}
      title={title}
      description={note || undefined}
      zIndex={zIndex}
    >
      <View style={styles.pinBox} collapsable={false}>
        <View style={[styles.textPin, { backgroundColor: color }]}>
          <Text style={styles.pinText} allowFontScaling={false}>{text}</Text>
        </View>
      </View>
    </Marker>
  );
}

const stay = (n: number) =>
  n >= 60 ? `${Math.floor(n / 60)} h ${n % 60} min` : `${n} min`;

/** Google map: staff pins, plus the selected person's road route, A/B points and stops. */
export default function LiveMap({ staff, selectedId, timeline, stops, onSelect }: Props) {
  const map = useRef<MapView>(null);
  const [ready, setReady] = useState(false);
  const fitted = useRef('');
  const me = staff.find(s => s.id === selectedId);
  const line: Point[] = (timeline?.route || [])
    .filter((p: any) => p[0] != null && p[1] != null)
    .map((p: any) => ({ latitude: p[0], longitude: p[1] }));

  // Zoom to everyone once, then to the selected person's route.
  useEffect(() => {
    const points = !me
      ? staff.map(s => ({ latitude: s.lat, longitude: s.lng }))
      : line.length > 1
      ? line
      : [{ latitude: me.lat, longitude: me.lng }];
    const key = me ? `${me.id}:${line.length > 1}` : `all:${staff.length > 0}`;
    if (!ready || !points.length || fitted.current === key) return;
    fitted.current = key;
    const first = points[0];
    const spread = points.some(
      p => Math.abs(p.latitude - first.latitude) + Math.abs(p.longitude - first.longitude) > 0.002,
    );
    if (spread) {
      map.current?.fitToCoordinates(points, { edgePadding: PADDING, animated: true });
    } else {
      map.current?.animateToRegion({ ...first, latitudeDelta: 0.01, longitudeDelta: 0.01 }, 500);
    }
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
      {me && line.length > 1 && (
        <Polyline coordinates={line} strokeColor="#024BAB" strokeWidth={5} />
      )}
      {me && timeline?.start && (
        <TextPin text="A" color="#16A34A" point={timeline.start} title="A · Start" note={timeline.start.address} zIndex={7} />
      )}
      {me &&
        stops.map(s => (
          <TextPin
            key={`stop-${s.no}`}
            text={`${s.no} · ${stay(s.minutes)}`}
            color="#DC2626"
            point={s}
            title={`Stop ${s.no} · stayed ${stay(s.minutes)}`}
            note={s.address}
            zIndex={8}
          />
        ))}
      {/* while on duty the moving pin is the latest point, so B appears once the day is over */}
      {me && timeline?.end && !timeline.onDuty && (
        <TextPin text="B" color="#DC2626" point={timeline.end} title="B · End" note={timeline.end.address} zIndex={11} />
      )}
      {staff.map(s => (
        <StaffPin key={s.id} s={s} selected={s.id === selectedId} onPress={() => onSelect(s.id)} />
      ))}
    </MapView>
  );
}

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
  pinSelected: { width: 40, height: 40, borderRadius: 20, borderWidth: 3 },
  pinText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  textPin: {
    minWidth: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: '#fff',
    paddingHorizontal: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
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
