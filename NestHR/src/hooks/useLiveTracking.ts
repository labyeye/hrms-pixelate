import { useEffect } from 'react';
import { AppState, DeviceEventEmitter, PermissionsAndroid, Platform } from 'react-native';
import { getCurrentPosition } from '../utils/location';
import { trackingAPI } from '../api/api';
import { useAuth } from '../contexts/AuthContext';
import '../utils/location';
import {
  askMissingPermissions,
  requestBackgroundLocationPermission,
  startLiveTracking,
  stopLiveTracking,
} from '../services/liveTracker';

const CHECK_MS = 5 * 60 * 1000;

/** Android never answers a location request made without permission, so don't make one. */
async function canLocate() {
  if (Platform.OS !== 'android') return true;
  const { PERMISSIONS } = PermissionsAndroid;
  return (
    (await PermissionsAndroid.check(PERMISSIONS.ACCESS_FINE_LOCATION)) ||
    (await PermissionsAndroid.check(PERMISSIONS.ACCESS_COARSE_LOCATION))
  );
}

/**
 * Decides when the live tracker runs. It sends one location to the server; if the server
 * records it (tracking on for the company, checked in, not checked out) the continuous
 * background tracker starts. It re-checks on app open, every 5 minutes while the app is open,
 * and right after a check-in or check-out.
 */
export function useLiveTracking() {
  const { user } = useAuth();

  useEffect(() => {
    if (!user || user.role === 'super_admin') return;
    let alive = true;
    let asked = false;
    let running = false;
    let again = false;

    const checkOnce = async () => {
      try {
        if (!(await canLocate())) return;
        const coords = await getCurrentPosition();
        if (!coords || !alive) return;
        const res: any = await trackingAPI.ping({
          latitude: coords.latitude,
          longitude: coords.longitude,
          accuracy: coords.accuracy,
          recordedAt: new Date().toISOString(),
        });
        if (res?.trackingEnabled === false) return stopLiveTracking(true);
        if (res?.data?.dutyActive === false) return stopLiveTracking();
        if (res?.data?.dutyActive !== true || !alive) return;
        if (!asked) {
          asked = true;
          await requestBackgroundLocationPermission();
        }
        if (alive) await startLiveTracking();
      } catch {
        // GPS timeout / offline: try again on the next check
      }
    };

    // One at a time: closing a permission popup also fires 'active'. A call made meanwhile runs afterwards.
    const check = async () => {
      if (running) {
        again = true;
        return;
      }
      running = true;
      do {
        again = false;
        await checkOnce();
      } while (again && alive);
      running = false;
    };

    askMissingPermissions(); // asks for what is still missing, at most once a day
    check();
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') check();
    }, CHECK_MS);
    const appSub = AppState.addEventListener(
      'change',
      st => {
        if (st !== 'active') return;
        askMissingPermissions();
        check();
      },
    );
    const attSub = DeviceEventEmitter.addListener('attendance:changed', (e: any) => {
      if (e?.action === 'checkout') stopLiveTracking();
      else setTimeout(check, 1500);
    });

    return () => {
      alive = false;
      clearInterval(timer);
      appSub.remove();
      attSub.remove();
      // Do not stop tracking here: swiping the app away also unmounts. Logout stops it (AuthContext).
    };
  }, [user]);
}
