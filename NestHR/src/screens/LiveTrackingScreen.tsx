import React, { useState, useEffect, useCallback } from 'react';
import LiveMap from '../components/tracking/LiveMap';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  Linking,
  Platform,
  AppState,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  Navigation,
  ChevronLeft,
  MapPin,
  Battery,
  Clock,
  ExternalLink,
  ShieldAlert,
} from 'lucide-react-native';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import { trackingAPI } from '../api/api';
import { C, useResponsive, tabletContainerStyle } from '../theme';

const POLL_MS = 5000;

/** How fresh the last location is (same limits as web). */
function signal(updatedAt?: string) {
  const age = Date.now() - new Date(updatedAt || 0).getTime();
  if (age <= 2 * 60_000) return { live: true, label: 'LIVE', color: '#16A34A' };
  if (age <= 15 * 60_000) return { live: false, label: 'DELAYED', color: '#F59E0B' };
  return { live: false, label: 'NO SIGNAL', color: '#9CA3AF' };
}

const hhmm = (d?: string) =>
  d ? new Date(d).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—';
const mins = (n: number) => (n >= 60 ? `${Math.floor(n / 60)} h ${n % 60} min` : `${n} min`);

/** Numbers the stops and names each trip "Stop 1 → Stop 2" (same as web). */
function labelEvents(events: any[]) {
  let n = 0;
  const nos = events.map(e => (e.type === 'stop' ? ++n : 0));
  return events.map((e, i) => {
    if (e.type === 'stop') return { ...e, no: nos[i] };
    if (e.type !== 'move') return e;
    const prev = nos.slice(0, i).filter(Boolean).pop();
    const next = nos.slice(i + 1).find(Boolean);
    return { ...e, fromLabel: prev ? `Stop ${prev}` : 'Start', toLabel: next ? `Stop ${next}` : 'Latest point' };
  });
}

/** Google Maps directions: duty start → stops → latest point. Maps allows ~9 waypoints. */
function routeUrl(route: [number, number][], stops: any[]) {
  if (!route.length) return null;
  const p = (a: number, b: number) => `${a},${b}`;
  // ponytail: only first 9 stops become waypoints (Google URL limit)
  const way = stops.slice(0, 9).map(s => p(s.latitude, s.longitude)).join('|');
  const last = route[route.length - 1];
  return `https://www.google.com/maps/dir/?api=1&origin=${p(route[0][0], route[0][1])}&destination=${p(last[0], last[1])}${way ? `&waypoints=${encodeURIComponent(way)}` : ''}&travelmode=driving`;
}

export default function LiveTrackingScreen() {
  const navigation = useNavigation<any>();
  const { isTablet } = useResponsive();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [offline, setOffline] = useState(false);
  const [trackedStaff, setTrackedStaff] = useState<any[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [tl, setTl] = useState<any>(null);

  const toggle = (id: string) => {
    setTl(null);
    setOpenId(openId === id ? null : id);
  };

  const load = useCallback(async () => {
    try {
      const res = await trackingAPI.getLive();
      setTrackedStaff(res.data || []);
      setOffline(false);
    } catch {
      setOffline(true);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  // Every 5 seconds, only while this screen is open and the app is in front
  useFocusEffect(
    useCallback(() => {
      load();
      const interval = setInterval(() => {
        if (AppState.currentState === 'active') load();
      }, POLL_MS);
      return () => clearInterval(interval);
    }, [load]),
  );

  // The selected person's route grows whenever a new location arrives
  const openSeenAt = trackedStaff.find(t => String(t.employee?._id) === openId)
    ?.lastLocation?.updatedAt;
  useEffect(() => {
    if (!openId) return;
    let dead = false;
    trackingAPI
      .getTimeline(openId)
      .then((res: any) => {
        if (!dead) setTl(res?.data || { events: [] });
      })
      .catch(() => {
        if (!dead) setTl((old: any) => old || { events: [] });
      });
    return () => {
      dead = true;
    };
  }, [openId, openSeenAt]);

  const mapStaff = trackedStaff
    .filter(t => t.lastLocation?.latitude != null && t.lastLocation?.longitude != null)
    .map(t => {
      const st = signal(t.lastLocation.updatedAt);
      const e = t.employee;
      return {
        id: String(e?._id),
        lat: t.lastLocation.latitude,
        lng: t.lastLocation.longitude,
        label: `${e?.firstName?.[0] || ''}${e?.lastName?.[0] || ''}`.toUpperCase() || '?',
        name: `${e?.firstName || ''} ${e?.lastName || ''}`.trim() || 'Employee',
        color: st.color,
        moving: st.live && (t.lastLocation.speed ?? 0) > 1,
      };
    });
  const mapStops = labelEvents(tl?.events || []).filter(e => e.type === 'stop');

  const openInMap = (lat: number, lng: number, label: string) => {
    const scheme = Platform.select({
      ios: `maps:0,0?q=${label}@${lat},${lng}`,
      android: `geo:0,0?q=${lat},${lng}(${label})`,
    });
    const url =
      scheme || `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
    Linking.openURL(url).catch(() => {
      Linking.openURL(
        `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`,
      );
    });
  };

  const renderItem = ({ item }: { item: any }) => {
    const emp = item.employee;
    const loc = item.lastLocation;
    const st = signal(loc?.updatedAt);
    const empName = emp ? `${emp.firstName} ${emp.lastName}` : 'Employee';
    const timeStr = loc?.updatedAt
      ? new Date(loc.updatedAt).toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
        })
      : 'Recently';

    return (
      <View style={[styles.card, isTablet && styles.cardTablet]}>
        <View style={styles.cardHeader}>
          <View style={styles.iconBox}>
            <Navigation size={18} color={C.primary} />
          </View>
          <View style={{ flex: 1, marginLeft: 10 }}>
            <Text style={styles.name}>{empName}</Text>
            <Text style={styles.sub}>
              {emp?.designation || 'Staff'}{' '}
              {emp?.department ? `· ${emp.department}` : ''}
            </Text>
          </View>
          <View style={styles.liveBadge}>
            <View style={[styles.liveDot, { backgroundColor: st.color }]} />
            <Text style={styles.liveText}>{st.label}</Text>
          </View>
        </View>

        <View style={styles.metaRow}>
          <View style={styles.metaItem}>
            <Clock size={13} color="#6B7280" />
            <Text style={styles.metaText}>{timeStr}</Text>
          </View>
          <View style={styles.metaItem}>
            <MapPin size={13} color="#6B7280" />
            <Text style={styles.metaText}>
              {item.totalDistanceKm || 0} km today
            </Text>
          </View>
          {loc?.battery != null && (
            <View style={styles.metaItem}>
              <Battery
                size={13}
                color={loc.battery < 20 ? C.danger : '#6B7280'}
              />
              <Text style={styles.metaText}>{loc.battery}%</Text>
            </View>
          )}
        </View>

        {loc?.latitude && loc?.longitude ? (
          <TouchableOpacity
            style={styles.mapBtn}
            onPress={() => openInMap(loc.latitude, loc.longitude, empName)}
            activeOpacity={0.8}
          >
            <ExternalLink size={14} color={C.white} />
            <Text style={styles.mapBtnText}>View on Google Maps</Text>
          </TouchableOpacity>
        ) : (
          <Text style={styles.noLocText}>Waiting for location fix...</Text>
        )}

        <TouchableOpacity onPress={() => toggle(String(emp?._id))} style={styles.tlToggle}>
          <Text style={styles.tlToggleText}>
            {openId === String(emp?._id) ? 'Hide route and timeline' : 'Show route and timeline'}
          </Text>
        </TouchableOpacity>
        {openId === String(emp?._id) && renderTimeline()}
      </View>
    );
  };

  const renderTimeline = () => {
    if (!tl) return <ActivityIndicator color={C.primary} style={{ marginTop: 10 }} />;
    const events = labelEvents(tl.events || []);
    const stops = events.filter(e => e.type === 'stop');
    const stopped = stops.reduce((s, e) => s + (e.minutes || 0), 0);
    const url = routeUrl((tl.route || []).filter((p: any) => p[0] != null && p[1] != null), stops);
    return (
      <View style={{ marginTop: 10 }}>
        <Text style={styles.tlSummary}>
          {tl.totalDistanceKm || 0} km · {stops.length} stops ({mins(stopped)})
        </Text>
        {events.length === 0 && <Text style={styles.noLocText}>No movement recorded yet.</Text>}
        {events.map((e, i) => (
          <View key={i} style={styles.tlRow}>
            <Text style={styles.tlTime}>{hhmm(e.at || e.from)}</Text>
            <View style={[styles.tlDot, e.type === 'stop' && styles.tlDotStop]}>
              {e.type === 'stop' && <Text style={styles.tlDotText}>{e.no}</Text>}
            </View>
            <View style={{ flex: 1 }}>
              {e.type === 'checkin' && <Text style={styles.tlTitle}>Checked in</Text>}
              {e.type === 'checkout' && <Text style={styles.tlTitle}>Checked out</Text>}
              {e.type === 'move' && (
                <Text style={styles.tlTitle}>
                  {e.fromLabel} → {e.toLabel}: {e.km} km{' '}
                  <Text style={styles.tlSub}>
                    ({hhmm(e.from)}–{hhmm(e.to)} ·{' '}
                    {mins(Math.max(1, Math.round((+new Date(e.to) - +new Date(e.from)) / 60000)))})
                  </Text>
                </Text>
              )}
              {e.type === 'stop' && (
                <TouchableOpacity
                  onPress={() =>
                    Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${e.latitude},${e.longitude}`)
                  }
                >
                  <Text style={styles.tlTitle}>
                    Stop {e.no} · stayed {mins(e.minutes)}{' '}
                    <Text style={styles.tlSub}>({hhmm(e.from)}–{hhmm(e.to)})</Text>
                  </Text>
                  <Text style={styles.tlSub}>
                    {e.address || `${e.latitude.toFixed(5)}, ${e.longitude.toFixed(5)}`}
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          </View>
        ))}
        {url && (
          <TouchableOpacity style={styles.mapBtn} onPress={() => Linking.openURL(url)} activeOpacity={0.8}>
            <ExternalLink size={14} color={C.white} />
            <Text style={styles.mapBtnText}>Full route in Google Maps</Text>
          </TouchableOpacity>
        )}
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          style={styles.backBtn}
        >
          <ChevronLeft size={22} color={C.black} />
        </TouchableOpacity>
        <Navigation size={20} color={C.primary} />
        <Text style={styles.headerTitle}>Live Field Tracking</Text>
        <View style={{ flex: 1 }} />
      </View>

      <View style={styles.banner}>
        <ShieldAlert size={16} color={C.primary} />
        <Text style={styles.bannerText}>
          Tracking is active only during duty hours (between punch-in and
          punch-out).
        </Text>
      </View>

      {offline && !loading && (
        <TouchableOpacity style={styles.offline} onPress={load}>
          <Text style={styles.offlineText}>
            Could not update. The locations shown may be old. Tap to try again.
          </Text>
        </TouchableOpacity>
      )}

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={C.primary} />
        </View>
      ) : (
        <View style={[{ flex: 1 }, tabletContainerStyle(isTablet)]}>
          {mapStaff.length > 0 && (
            <View style={styles.mapBox}>
              <LiveMap
                staff={mapStaff}
                selectedId={openId}
                timeline={tl}
                stops={mapStops}
                onSelect={id => {
                  if (id !== openId) toggle(id);
                }}
              />
            </View>
          )}
          <FlatList
            key={isTablet ? 'tablet-grid-2' : 'mobile-list'}
            data={trackedStaff}
            extraData={[openId, tl]}
            keyExtractor={item => item._id}
            numColumns={isTablet ? 2 : 1}
            columnWrapperStyle={isTablet ? styles.colWrapper : undefined}
            renderItem={renderItem}
            contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 40 }}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={() => {
                  setRefreshing(true);
                  load();
                }}
                tintColor={C.primary}
              />
            }
            ListEmptyComponent={
              <View style={styles.center}>
                <Navigation size={42} color="#D1D5DB" />
                <Text style={styles.emptyTitle}>No field staff active</Text>
                <Text style={styles.emptySubtitle}>
                  Employees with live tracking enabled will appear here after
                  punching in.
                </Text>
              </View>
            }
          />
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#F8F9FA' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 14,
    backgroundColor: C.white,
    borderBottomWidth: 2,
    borderBottomColor: C.black,
  },
  backBtn: { padding: 4, marginRight: 2 },
  headerTitle: { fontSize: 20, fontWeight: '400', color: C.black },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#EFF6FF',
    borderBottomWidth: 1,
    borderBottomColor: '#DBEAFE',
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  bannerText: {
    fontSize: 12,
    color: '#1E40AF',
    flex: 1,
  },
  offline: { backgroundColor: '#FEF3C7', paddingHorizontal: 16, paddingVertical: 10 },
  offlineText: { fontSize: 12, color: '#92400E' },
  mapBox: { height: '45%', borderBottomWidth: 2, borderColor: C.black },
  card: {
    backgroundColor: C.white,
    borderWidth: 2,
    borderRadius: 8,
    borderRightWidth: 5,
    borderBottomWidth: 5,
    borderRightColor: '#0A0A0A',
    borderBottomColor: '#0A0A0A',
    borderColor: C.black,
    padding: 14,
  },
  cardTablet: {
    flex: 1,
  },
  colWrapper: {
    gap: 12,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },
  iconBox: {
    width: 36,
    height: 36,
    backgroundColor: '#EFF6FF',
    borderWidth: 2,
    borderRightWidth: 4,
    borderBottomWidth: 4,
    borderRightColor: '#0A0A0A',
    borderBottomColor: '#0A0A0A',
    borderRadius: 8,
    borderColor: C.black,
    alignItems: 'center',
    justifyContent: 'center',
  },
  name: { fontSize: 14, fontWeight: '400', color: C.black },
  sub: { fontSize: 11, color: '#6B7280', marginTop: 2 },
  liveBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#F3F4F6',
    borderWidth: 1,
    borderColor: '#D1D5DB',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: C.success,
  },
  liveText: {
    fontSize: 9,
    fontWeight: '600',
    color: C.black,
    letterSpacing: 0.5,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    marginBottom: 12,
    paddingVertical: 6,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: '#F3F4F6',
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  metaText: {
    fontSize: 12,
    color: '#4B5563',
  },
  mapBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: C.primary,
    borderWidth: 2,
    borderRadius: 6,
    borderRightWidth: 4,
    borderBottomWidth: 4,
    borderRightColor: '#0A0A0A',
    borderBottomColor: '#0A0A0A',
    borderColor: C.black,
    paddingVertical: 10,
    marginTop: 4,
  },
  mapBtnText: {
    color: C.white,
    fontSize: 12,
    fontWeight: '500',
    textTransform: 'uppercase',
  },
  tlToggle: { marginTop: 10, alignItems: 'center', paddingVertical: 6 },
  tlToggleText: { color: C.primary, fontSize: 12, fontWeight: '600', textDecorationLine: 'underline' },
  tlSummary: { fontSize: 12, fontWeight: '600', color: C.black, marginBottom: 8 },
  tlRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, paddingVertical: 6, borderLeftWidth: 0 },
  tlTime: { width: 52, fontSize: 11, color: '#4B5563', paddingTop: 2 },
  tlDot: { width: 20, height: 20, borderRadius: 10, backgroundColor: '#E5E7EB', borderWidth: 1, borderColor: C.black, alignItems: 'center', justifyContent: 'center' },
  tlDotStop: { backgroundColor: '#DC2626' },
  tlDotText: { color: '#fff', fontSize: 10, fontWeight: '700' },
  tlTitle: { fontSize: 12, color: C.black },
  tlSub: { fontSize: 11, color: '#6B7280' },
  noLocText: {
    fontSize: 12,
    color: '#9CA3AF',
    fontStyle: 'italic',
    textAlign: 'center',
    marginTop: 6,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 30,
    gap: 8,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '500',
    color: '#4B5563',
    marginTop: 6,
  },
  emptySubtitle: {
    fontSize: 12,
    color: '#9CA3AF',
    textAlign: 'center',
    maxWidth: 260,
  },
});
