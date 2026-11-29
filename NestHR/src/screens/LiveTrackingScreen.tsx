import React, { useState, useEffect, useCallback } from 'react';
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
import { useNavigation } from '@react-navigation/native';
import { trackingAPI } from '../api/api';
import { C, useResponsive, tabletContainerStyle } from '../theme';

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
  const [trackedStaff, setTrackedStaff] = useState<any[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [tl, setTl] = useState<any>(null);

  const toggle = async (id: string) => {
    if (openId === id) return setOpenId(null);
    setOpenId(id);
    setTl(null);
    try {
      const res: any = await trackingAPI.getTimeline(id);
      setTl(res?.data || { events: [] });
    } catch {
      setTl({ events: [] });
    }
  };

  const load = useCallback(async () => {
    try {
      const res = await trackingAPI.getLive();
      setTrackedStaff(res.data || []);
    } catch {
      // Ignore load error
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    load();
    const interval = setInterval(load, 30000); // Poll every 30 seconds
    return () => clearInterval(interval);
  }, [load]);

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
            <View style={styles.liveDot} />
            <Text style={styles.liveText}>ON DUTY</Text>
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
            {openId === String(emp?._id) ? 'Hide day timeline' : 'View day timeline'}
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
                  <Text style={styles.tlSub}>({hhmm(e.from)}–{hhmm(e.to)})</Text>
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

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={C.primary} />
        </View>
      ) : (
        <View style={[{ flex: 1 }, tabletContainerStyle(isTablet)]}>
          <FlatList
            key={isTablet ? 'tablet-grid-2' : 'mobile-list'}
            data={trackedStaff}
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
    backgroundColor: '#DCFCE7',
    borderWidth: 1,
    borderColor: '#86EFAC',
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
    color: '#166534',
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
