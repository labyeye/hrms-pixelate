import React, { useState, useCallback, useRef } from 'react';
import LiveMap from '../components/tracking/LiveMap';
import DateRow, { today } from '../components/tracking/DateRow';
import EmployeeTrack from '../components/tracking/EmployeeTrack';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  AppState,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  Navigation,
  ChevronLeft,
  MapPin,
  Battery,
  Clock,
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

export default function LiveTrackingScreen() {
  const navigation = useNavigation<any>();
  const { isTablet } = useResponsive();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [offline, setOffline] = useState(false);
  const [trackedStaff, setTrackedStaff] = useState<any[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [date, setDate] = useState(today());
  const wanted = useRef(date);
  wanted.current = date;
  const isToday = date === today();
  const closeTrack = useCallback(() => setOpenId(null), []);

  const load = useCallback(async () => {
    try {
      const res = await trackingAPI.getLive(date);
      if (wanted.current !== date) return; // another day was picked meanwhile
      setTrackedStaff(res.data || []);
      setOffline(false);
    } catch {
      setOffline(true);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [date]);

  // Every 5 seconds, only while this screen is open and the app is in front
  useFocusEffect(
    useCallback(() => {
      load();
      const interval = setInterval(() => {
        if (date === today() && AppState.currentState === 'active') load();
      }, POLL_MS);
      return () => clearInterval(interval);
    }, [load, date]),
  );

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
            <Text style={styles.liveText}>{isToday ? st.label : 'SAVED'}</Text>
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
              {item.totalDistanceKm || 0} km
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

        <TouchableOpacity
          style={styles.mapBtn}
          onPress={() => setOpenId(String(emp?._id))}
          activeOpacity={0.8}
        >
          <MapPin size={14} color={C.white} />
          <Text style={styles.mapBtnText}>View route and log</Text>
        </TouchableOpacity>
      </View>
    );
  };

  const open = trackedStaff.find(t => String(t.employee?._id) === openId);
  if (open) return <EmployeeTrack item={open} firstDate={date} onBack={closeTrack} />;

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

      <DateRow
        date={date}
        onChange={d => {
          setTrackedStaff([]);
          setLoading(true);
          setDate(d);
        }}
      />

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
                selectedId={null}
                route={[]}
                points={[]}
                fitId={`all:${date}`}
                onSelect={setOpenId}
              />
            </View>
          )}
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
