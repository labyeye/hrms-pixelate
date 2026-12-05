import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  BackHandler,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  Battery,
  ChevronLeft,
  LocateFixed,
  Maximize2,
  Minimize2,
} from 'lucide-react-native';
import { trackingAPI } from '../../api/api';
import { C } from '../../theme';
import DateRow, { today } from './DateRow';
import LiveMap, { LiveMapHandle, MapStaff } from './LiveMap';

const POLL_MS = 5000;
const hhmm = (d?: string | null) =>
  d ? new Date(d).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—';
const mins = (n: number) =>
  n >= 60 ? `${Math.floor(n / 60)} h ${n % 60} min` : `${n} min`;

type Props = { item: any; firstDate: string; onBack: () => void };

/** One employee's day: map with numbered points and the route, and a log of when they reached and left. */
export default function EmployeeTrack({ item, firstDate, onBack }: Props) {
  const emp = item.employee;
  const id = String(emp?._id);
  const [date, setDate] = useState(firstDate);
  const [tl, setTl] = useState<any>(null);
  const [failed, setFailed] = useState(false);
  const [big, setBig] = useState(false);
  const map = useRef<LiveMapHandle>(null);
  const wanted = useRef('');
  const isToday = date === today();

  const load = useCallback(async () => {
    const key = `${id}|${date}`;
    wanted.current = key;
    try {
      const res: any = await trackingAPI.getTimeline(id, date);
      if (wanted.current !== key) return;
      setTl(res?.data || null);
      setFailed(false);
    } catch {
      if (wanted.current === key) setFailed(true);
    }
  }, [id, date]);

  useEffect(() => {
    setTl(null);
    load();
    if (!isToday) return;
    const t = setInterval(() => {
      if (AppState.currentState === 'active') load();
    }, POLL_MS);
    return () => {
      wanted.current = '';
      clearInterval(t);
    };
  }, [load, isToday]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (big) setBig(false);
      else onBack();
      return true;
    });
    return () => sub.remove();
  }, [big, onBack]);

  const points: any[] = tl?.points || [];
  const loc = tl?.lastLocation;
  const age = Date.now() - new Date(loc?.updatedAt || 0).getTime();
  const live = isToday && age <= 2 * 60_000;
  // the moving pin is shown only while the person is on duty today
  const staff: MapStaff[] =
    isToday && tl?.onDuty && loc?.latitude != null
      ? [
          {
            id,
            lat: loc.latitude,
            lng: loc.longitude,
            label: `${emp?.firstName?.[0] || ''}${emp?.lastName?.[0] || ''}`.toUpperCase() || '?',
            name: `${emp?.firstName || ''} ${emp?.lastName || ''}`.trim(),
            color: live ? '#16A34A' : age <= 15 * 60_000 ? '#F59E0B' : '#9CA3AF',
            moving: live && (loc.speed ?? 0) > 1,
          },
        ]
      : [];

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={onBack} style={styles.back} accessibilityLabel="Back">
          <ChevronLeft size={24} color={C.black} />
        </TouchableOpacity>
        <Text style={styles.title}>Location Tracking</Text>
      </View>

      <View style={styles.person}>
        <View style={styles.flex}>
          <Text style={styles.name}>
            {emp?.firstName} {emp?.lastName}
          </Text>
          <Text style={styles.sub}>
            {[emp?.employeeId, emp?.designation].filter(Boolean).join(' • ')}
          </Text>
          <Text style={styles.total}>
            Total distance travelled: {tl?.totalDistanceKm ?? 0} km
          </Text>
        </View>
        {loc?.battery != null && (
          <View style={styles.battery}>
            <Battery size={18} color={loc.battery < 20 ? C.danger : C.black} />
            <Text style={styles.sub}>{loc.battery}%</Text>
          </View>
        )}
        <TouchableOpacity
          onPress={() => map.current?.fit()}
          style={styles.locate}
          accessibilityLabel="Show full route"
        >
          <LocateFixed size={24} color="#D50000" />
        </TouchableOpacity>
      </View>

      <View style={big ? styles.flex : styles.mapBox}>
        <LiveMap
          ref={map}
          staff={staff}
          selectedId={id}
          route={tl?.route || []}
          points={points}
          marks={tl?.marks || []}
          fitId={`${id}:${date}`}
          onSelect={() => {}}
        />
        {!tl && !failed && <ActivityIndicator style={styles.loading} size="large" color={C.primary} />}
        <TouchableOpacity style={styles.sizeBtn} onPress={() => setBig(!big)}>
          {big ? <Minimize2 size={16} color="#fff" /> : <Maximize2 size={16} color="#fff" />}
          <Text style={styles.sizeText}>{big ? 'Minimize' : 'Maximize'}</Text>
        </TouchableOpacity>
      </View>

      {!big && (
        <View style={styles.flex}>
          <DateRow date={date} onChange={setDate} />
          <ScrollView contentContainerStyle={styles.log}>
            {failed && (
              <TouchableOpacity onPress={load}>
                <Text style={styles.failed}>Could not update. Tap to try again.</Text>
              </TouchableOpacity>
            )}
            {tl?.checkIn && <Text style={styles.inText}>Checked in at {hhmm(tl.checkIn)}</Text>}
            {tl && points.length === 0 && (
              <Text style={styles.sub}>No movement recorded for this day.</Text>
            )}
            {points.map((p, i) => (
              <React.Fragment key={p.no}>
              {points[i - 1]?.leftAt && (
                <Text style={styles.trip}>
                  Point {points[i - 1].no} → {p.no}: left {hhmm(points[i - 1].leftAt)}, reached {hhmm(p.reachedAt)} (
                  {mins(Math.max(0, Math.round((+new Date(p.reachedAt) - +new Date(points[i - 1].leftAt)) / 60000)))}, {p.kmFromPrevious} km)
                </Text>
              )}
              <TouchableOpacity
                style={styles.row}
                onPress={() => map.current?.focus(p.latitude, p.longitude)}
              >
                <View style={styles.no}>
                  <Text style={styles.noText}>{p.no}</Text>
                </View>
                <View style={styles.flex}>
                  <Text style={styles.place}>
                    {p.address || `${p.latitude.toFixed(5)}, ${p.longitude.toFixed(5)}`}
                  </Text>
                  <Text style={styles.sub}>
                    {p.type === 'start' ? 'Started' : 'Reached'} {hhmm(p.reachedAt)}
                    {p.leftAt
                      ? ` · Left ${hhmm(p.leftAt)}`
                      : isToday && tl.onDuty
                      ? ' · Here now'
                      : ' · Last point'}
                  </Text>
                  {(p.minutes > 0 || p.no > 1) && (
                    <Text style={styles.sub}>
                      {[
                        p.minutes > 0 ? `Stayed ${mins(p.minutes)}` : '',
                        p.no > 1 ? `${p.kmFromPrevious} km from point ${p.no - 1}` : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </Text>
                  )}
                </View>
              </TouchableOpacity>
              </React.Fragment>
            ))}
            {tl?.checkOut && <Text style={styles.outText}>Checked out at {hhmm(tl.checkOut)}</Text>}
          </ScrollView>
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.white },
  flex: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderBottomWidth: 2,
    borderBottomColor: C.black,
  },
  back: { padding: 6 },
  title: { fontSize: 20, color: C.black },
  person: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
  name: { fontSize: 17, fontWeight: '700', color: C.black },
  sub: { fontSize: 13, color: '#6B7280', marginTop: 2 },
  total: { fontSize: 14, color: C.black, marginTop: 4 },
  battery: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  locate: { padding: 6 },
  mapBox: { height: '48%', borderTopWidth: 1, borderBottomWidth: 1, borderColor: '#D1D5DB' },
  loading: { ...StyleSheet.absoluteFill },
  sizeBtn: {
    position: 'absolute',
    right: 12,
    bottom: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(0,0,0,0.65)',
    borderRadius: 6,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  sizeText: { color: '#fff', fontSize: 14, fontWeight: '600' },
  log: { padding: 14, paddingBottom: 30 },
  row: { flexDirection: 'row', gap: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#F3F4F6' },
  no: { width: 28, height: 28, borderRadius: 14, backgroundColor: '#D50000', alignItems: 'center', justifyContent: 'center' },
  noText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  place: { fontSize: 14, color: C.black },
  trip: { fontSize: 13, color: '#1A73E8', backgroundColor: '#EFF6FF', padding: 8, borderRadius: 6 },
  inText: { fontSize: 14, color: '#166534', paddingVertical: 6 },
  outText: { fontSize: 14, color: '#991B1B', paddingVertical: 10 },
  failed: { fontSize: 13, color: '#92400E', paddingBottom: 8 },
});
