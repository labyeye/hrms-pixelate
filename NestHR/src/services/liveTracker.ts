import { Alert, Linking, NativeModules, PermissionsAndroid, Platform, type Permission } from 'react-native';
import Geolocation from '@react-native-community/geolocation';
import { createAsyncStorage } from '@react-native-async-storage/async-storage';
import { getToken, trackingAPI } from '../api/api';
import { API_BASE_URL } from '../config/env';

/**
 * Live location while on duty.
 * Android: a native foreground service (TrackingService.kt) records, stores and uploads by itself,
 * so it keeps going after the app is swiped away.
 * iOS: background location updates, with the unsent points kept in storage.
 */

const NestTracking = NativeModules.NestTracking;

let asking = false;

/**
 * Android: called on app open. Asks for whatever is still not allowed (location, notifications, "all the time"
 * location), but at most once a day: said no today, asked again tomorrow. Once Android stops showing its own
 * dialog, sends the person to Settings.
 */
const ASKED_KEY = 'permAskedOn';
const today = () => new Date().toLocaleDateString('en-CA');

export async function askMissingPermissions() {
  if (Platform.OS !== 'android' || asking) return;
  asking = true;
  try {
    const { PERMISSIONS, RESULTS } = PermissionsAndroid;
    const v = Number(Platform.Version);
    const wanted: [Permission, string][] = [[PERMISSIONS.ACCESS_FINE_LOCATION, 'Location']];
    if (v >= 33) wanted.push([PERMISSIONS.POST_NOTIFICATIONS, 'Notifications']);
    const bgMissing =
      v >= 29 && !(await PermissionsAndroid.check(PERMISSIONS.ACCESS_BACKGROUND_LOCATION));
    let anyMissing = bgMissing;
    for (const [perm] of wanted) if (!(await PermissionsAndroid.check(perm))) anyMissing = true;
    if (!anyMissing) return;
    if ((await store.getItem(ASKED_KEY).catch(() => null)) === today()) return; // already asked today
    await store.setItem(ASKED_KEY, today()).catch(() => {});
    for (const [perm, name] of wanted) {
      if (await PermissionsAndroid.check(perm)) continue;
      const res = await PermissionsAndroid.request(perm);
      if (res === RESULTS.GRANTED) continue;
      await new Promise<void>(done =>
        Alert.alert(
          `${name} is off`,
          `NestHR needs ${name.toLowerCase()} to work properly (attendance and live duty tracking). Please allow it in Settings.`,
          [
            { text: 'Later', style: 'cancel', onPress: () => done() },
            { text: 'Open settings', onPress: () => { Linking.openSettings(); done(); } },
          ],
          { onDismiss: () => done() },
        ),
      );
      return; // one thing at a time; the rest is asked tomorrow
    }
    // "Allow all the time" only matters for live duty tracking; asked once the basics are in place
    if (bgMissing) await requestBackgroundLocationPermission();
  } catch {
    // never block the app on a permission prompt
  } finally {
    asking = false;
  }
}

/** Asks for "Allow all the time", and tells the user what breaks without it. */
export async function requestBackgroundLocationPermission(): Promise<boolean> {
  if (Platform.OS === 'ios') {
    return new Promise(resolve =>
      Geolocation.requestAuthorization(
        () => resolve(true),
        () => resolve(false),
      ),
    );
  }
  const { PERMISSIONS, RESULTS } = PermissionsAndroid;
  const fine = await PermissionsAndroid.request(PERMISSIONS.ACCESS_FINE_LOCATION);
  if (fine !== RESULTS.GRANTED) return false;
  if (Number(Platform.Version) >= 33) {
    await PermissionsAndroid.request(PERMISSIONS.POST_NOTIFICATIONS).catch(() => {});
  }
  if (
    Number(Platform.Version) >= 29 &&
    !(await PermissionsAndroid.check(PERMISSIONS.ACCESS_BACKGROUND_LOCATION))
  ) {
    const bg = await PermissionsAndroid.request(PERMISSIONS.ACCESS_BACKGROUND_LOCATION, {
      title: 'Allow location all the time',
      message:
        'So your company can see your live location while you are on duty, choose "Allow all the time". Tracking stops when you check out.',
      buttonPositive: 'OK',
    });
    if (bg !== RESULTS.GRANTED) {
      Alert.alert(
        'Location not set to "Allow all the time"',
        'Your route may have gaps when the app is closed. You can change this in Settings > Apps > NestHR > Permissions > Location.',
      );
    }
  }
  if (await NestTracking?.isBatteryRestricted()) {
    Alert.alert(
      'Allow NestHR to run in the background',
      'Battery saving can stop your location during duty. In the next screen choose "All apps", then NestHR, then "Don\'t optimise".',
      [
        { text: 'Later', style: 'cancel' },
        { text: 'Open settings', onPress: () => NestTracking.openBatterySettings() },
      ],
    );
  }
  return true;
}

// ---- iOS ----
const store = createAsyncStorage('tracking');
const KEY = 'queue';
let queue: any[] = [];
let watchId: number | null = null;
let timer: any = null;
let last = 0;
let sending = false;

const persist = () => store.setItem(KEY, JSON.stringify(queue)).catch(() => {});

async function flush() {
  if (sending) return;
  sending = true;
  try {
    while (queue.length) {
      const batch = queue.slice(0, 100);
      const res: any = await trackingAPI.pings(batch);
      queue = queue.slice(batch.length);
      persist();
      if (res?.trackingEnabled === false) return stopLiveTracking(true);
      if (res?.data?.dutyActive === false && !queue.length) return stopLiveTracking();
    }
  } catch {
    // offline: the points stay for the next try
  } finally {
    sending = false;
  }
}

function onFix(pos: any) {
  const c = pos?.coords;
  const now = Date.now();
  if (watchId == null || !Number.isFinite(c?.latitude) || now - last < 5_000) return;
  last = now;
  queue.push({
    latitude: c.latitude,
    longitude: c.longitude,
    accuracy: c.accuracy,
    speed: c.speed >= 0 ? c.speed : undefined,
    heading: c.heading >= 0 ? c.heading : undefined,
    mocked: pos.mocked === true,
    recordedAt: new Date(now).toISOString(),
  });
  queue = queue.slice(-5000);
  persist();
}

// ---- shared ----
/** Safe to call again: it only refreshes the login token on Android. */
export async function startLiveTracking() {
  if (Platform.OS === 'android') {
    const token = await getToken();
    // Android 12+ refuses a start from the background; the next app open tries again
    if (token) await NestTracking.start(API_BASE_URL, token).catch(() => {});
    return;
  }
  if (watchId != null) return;
  try {
    queue = [...JSON.parse((await store.getItem(KEY)) || '[]'), ...queue];
  } catch {}
  watchId = Geolocation.watchPosition(onFix, () => {}, {
    enableHighAccuracy: true,
    distanceFilter: 10,
  });
  timer = setInterval(() => {
    // standing still gives no fix, so ask for one each minute
    if (Date.now() - last >= 60_000) {
      Geolocation.getCurrentPosition(onFix, () => {}, { enableHighAccuracy: true, timeout: 20_000 });
    }
    flush();
  }, 20_000);
}

/** discard = logout. Otherwise (check-out) the unsent points are still uploaded. */
export async function stopLiveTracking(discard = false) {
  if (Platform.OS === 'android') {
    await NestTracking.stop(discard).catch(() => {});
    return;
  }
  if (watchId != null) Geolocation.clearWatch(watchId);
  watchId = null;
  clearInterval(timer);
  if (discard) {
    queue = [];
    await store.removeItem(KEY).catch(() => {});
    return;
  }
  try {
    if (!queue.length) queue = JSON.parse((await store.getItem(KEY)) || '[]');
  } catch {}
  flush();
}
