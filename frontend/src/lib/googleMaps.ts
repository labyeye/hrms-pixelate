// Shared Google Maps loader. Needs VITE_GOOGLE_MAPS_KEY with Maps JavaScript API + Places API (New).
export const GMAPS_KEY = import.meta.env?.VITE_GOOGLE_MAPS_KEY as string | undefined;

let loader: Promise<any> | null = null;
let authFailed = false;
const authListeners = new Set<() => void>();

export function loadGoogle(): Promise<any> {
  if (authFailed) return Promise.reject(new Error("Google Maps rejected the API key"));
  if (!loader) {
    loader = new Promise((resolve, reject) => {
      const w = window as any;
      // Google calls this when the key, billing or website restriction is wrong
      w.gm_authFailure = () => {
        authFailed = true;
        authListeners.forEach((fn) => fn());
      };
      w.__nesthrMapsReady = () => resolve(w.google);
      const s = document.createElement("script");
      s.src = `https://maps.googleapis.com/maps/api/js?key=${GMAPS_KEY}&v=weekly&libraries=places&loading=async&callback=__nesthrMapsReady`;
      s.async = true;
      s.onerror = () => {
        s.remove();
        loader = null;
        reject(new Error("Google Maps failed to load"));
      };
      document.head.appendChild(s);
    });
  }
  return loader;
}

export function onGoogleAuthFailure(fn: () => void): () => void {
  authListeners.add(fn);
  return () => {
    authListeners.delete(fn);
  };
}
