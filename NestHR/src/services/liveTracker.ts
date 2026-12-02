import { PermissionsAndroid, Platform } from 'react-native';
import Geolocation from '@react-native-community/geolocation';
import BackgroundService from 'react-native-background-actions';
import { trackingAPI } from '../api/api';

/**
 * Ola/Uber-style live location for on-duty staff.
 *
 * - Sends a location when the employee moves ~MIN_DISTANCE_M, and at least every
 *   HEARTBEAT_MS while standing still (so the map shows they are still online).
 * - Keeps running with the app minimised or the phone locked:
 *   Android uses a foreground service (a permanent "Sharing live location" notification),
 *   iOS uses the "location" background mode.
 * - The server decides whether to record (company switch on + checked in + not checked out).
 *   As soon as it answers "not on duty", tracking stops by itself.
 */

const MIN_DISTANCE_M = 35; // keep above 30: the server ignores shorter moves when adding up km
const MIN_GAP_MS = 8_000; // never send more often than this
const HEARTBEAT_MS = 60_000; // send even when not moving

let running = false;
let watchId: number | null = null;
let heartbeat: any = null;
type Fix = {
  latitude: number;
  longitude: number;
  accuracy: number;
  speed: number | null;
  recordedAt: string;
};
// Points wait here until the server has them, so a network gap leaves no hole in the route.
let queue: Fix[] = [];
const MAX_QUEUE = 1000;
let lastFixAt = 0;
let sending = false;
let stopResolver: (() => void) | null = null;

Geolocation.setRNConfiguration({
  skipPermissionRequests: true,
  authorizationLevel: 'always',
  enableBackgroundLocationUpdates: true,
  locationProvider: 'playServices',
} as any);

export function isLiveTrackingRunning() {
  return running;
}

/** Asks for "Allow all the time" location (Android 10+ needs a separate second prompt). */
export async function requestBackgroundLocationPermission(): Promise<boolean> {
  if (Platform.OS === 'ios') {
    return new Promise(resolve =>
      Geolocation.requestAuthorization(
        () => resolve(true),
        () => resolve(false),
      ),
    );
  }
  const fine = await PermissionsAndroid.request(
    PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
  );
  if (fine !== PermissionsAndroid.RESULTS.GRANTED) return false;
  if (Number(Platform.Version) >= 29) {
    // Not fatal if refused: the foreground service still tracks while the notification is shown.
    await PermissionsAndroid.request(
      PermissionsAndroid.PERMISSIONS.ACCESS_BACKGROUND_LOCATION,
      {
        title: 'Allow location all the time',
        message:
          'So your company can see your live location while you are on duty, choose "Allow all the time". Tracking stops when you check out.',
        buttonPositive: 'OK',
      },
    );
  }
  if (Number(Platform.Version) >= 33) {
    await PermissionsAndroid.request(
      PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
    ).catch(() => {});
  }
  return true;
}

/** Sends the waiting points, oldest first. Returns false when the server says the employee is not on duty. */
async function flush(): Promise<boolean> {
  if (sending) return true;
  sending = true;
  try {
    while (running && queue.length) {
      const fix = queue[0];
      const res: any = await trackingAPI.ping({
        ...fix,
        speed: fix.speed ?? undefined,
      });
      if (
        res?.trackingEnabled === false ||
        res?.dutyActive === false ||
        res?.data?.dutyActive === false
      ) {
        return false;
      }
      if (queue[0] === fix) queue.shift();
    }
    return true;
  } catch {
    return true; // network blip: the points stay in the queue for the next try
  } finally {
    sending = false;
  }
}

function onFix(pos: any) {
  if (!running || !Number.isFinite(pos?.coords?.latitude) || !Number.isFinite(pos?.coords?.longitude)) return;
  const now = Date.now();
  if (now - lastFixAt < MIN_GAP_MS) return;
  lastFixAt = now;
  queue.push({
    latitude: pos.coords.latitude,
    longitude: pos.coords.longitude,
    accuracy: pos.coords.accuracy,
    speed:
      pos.coords.speed != null && pos.coords.speed >= 0
        ? pos.coords.speed
        : null,
    recordedAt: new Date(now).toISOString(),
  });
  if (queue.length > MAX_QUEUE) queue.shift();
  flush().then(ok => {
    if (!ok) stopLiveTracking();
  });
}

function startWatching() {
  watchId = Geolocation.watchPosition(onFix, () => {}, {
    enableHighAccuracy: true,
    distanceFilter: MIN_DISTANCE_M,
    interval: 10_000,
    fastestInterval: MIN_GAP_MS,
    maximumAge: 5_000,
  } as any);
  // Standing still gives no new fix, so ask for a real one. If GPS is off nothing is sent
  // and the map correctly shows "signal lost".
  heartbeat = setInterval(() => {
    if (Date.now() - lastFixAt < HEARTBEAT_MS - 5_000) {
      flush().then(ok => {
        if (!ok) stopLiveTracking();
      });
      return;
    }
    Geolocation.getCurrentPosition(onFix, () => {}, {
      enableHighAccuracy: true,
      timeout: 20_000,
      maximumAge: 10_000,
    });
  }, HEARTBEAT_MS);
}

function stopWatching() {
  if (watchId != null) Geolocation.clearWatch(watchId);
  watchId = null;
  if (heartbeat) clearInterval(heartbeat);
  heartbeat = null;
}

// Android: the foreground service keeps the JS thread alive with the app closed.
const androidTask = async () => {
  startWatching();
  await new Promise<void>(resolve => {
    stopResolver = resolve;
  });
  stopWatching();
};

export async function startLiveTracking() {
  if (running) return;
  running = true;
  queue = [];
  lastFixAt = 0;
  if (Platform.OS === 'android') {
    try {
      await BackgroundService.start(androidTask, {
        taskName: 'NestHRLiveLocation',
        taskTitle: 'On duty · sharing live location',
        taskDesc:
          'Your location is shared with your company until you check out.',
        taskIcon: { name: 'ic_launcher', type: 'mipmap' },
        color: '#024BAB',
        foregroundServiceType: ['location'],
      } as any);
    } catch {
      // Service refused (e.g. started from background on Android 12+): track while the app is open.
      startWatching();
    }
  } else {
    startWatching();
  }
}

export async function stopLiveTracking() {
  if (!running) return;
  running = false;
  queue = [];
  if (stopResolver) {
    stopResolver();
    stopResolver = null;
  }
  stopWatching();
  if (Platform.OS === 'android' && BackgroundService.isRunning()) {
    await BackgroundService.stop().catch(() => {});
  }
}
