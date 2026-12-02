import { useEffect, useRef, useState } from "react";
import { loadGoogle, onGoogleAuthFailure } from "@/lib/googleMaps";

// Google Maps picker: search a place by name, click the map or drag the pin; shows the radius as a circle.
type Props = { lat: string; lng: string; radius: string; onChange: (lat: string, lng: string) => void };

export default function GeofencePicker({ lat, lng, radius, onChange }: Props) {
  const mapEl = useRef<HTMLDivElement>(null);
  const searchEl = useRef<HTMLDivElement>(null);
  const g = useRef<{ map?: any; marker?: any; circle?: any }>({});
  const cb = useRef(onChange);
  cb.current = onChange;
  const [err, setErr] = useState("");
  const [searchErr, setSearchErr] = useState("");

  useEffect(() => {
    let dead = false;
    loadGoogle().then((google) => {
      if (dead || !mapEl.current || !searchEl.current) return;
      const la = parseFloat(lat), ln = parseFloat(lng);
      const has = !isNaN(la) && !isNaN(ln);
      const center = has ? { lat: la, lng: ln } : { lat: 28.6139, lng: 77.209 };
      const map = new google.maps.Map(mapEl.current, { center, zoom: has ? 17 : 5, streetViewControl: false, mapTypeControl: false });
      const marker = new google.maps.Marker({ map, position: center, draggable: true, visible: has });
      const circle = new google.maps.Circle({ map, center, radius: Number(radius) || 200, visible: has, strokeColor: "#024BAB", fillColor: "#024BAB", fillOpacity: 0.15 });
      g.current = { map, marker, circle };
      const set = (p: { lat: number; lng: number }) => {
        marker.setPosition(p); marker.setVisible(true);
        circle.setCenter(p); circle.setVisible(true);
        cb.current(p.lat.toFixed(6), p.lng.toFixed(6));
      };
      map.addListener("click", (e: any) => set({ lat: e.latLng.lat(), lng: e.latLng.lng() }));
      marker.addListener("dragend", (e: any) => set({ lat: e.latLng.lat(), lng: e.latLng.lng() }));
      const ac = new google.maps.places.PlaceAutocompleteElement({ includedRegionCodes: ["in"] });
      ac.style.width = "100%";
      ac.style.colorScheme = "light";
      ac.addEventListener("gmp-select", async (e: any) => {
        try {
          const place = e.placePrediction.toPlace();
          await place.fetchFields({ fields: ["location"] });
          if (dead || !place.location) return;
          const p = { lat: place.location.lat(), lng: place.location.lng() };
          map.setCenter(p); map.setZoom(17); set(p);
        } catch {
          if (!dead) setSearchErr("Could not get this place. Try again, or click the map.");
        }
      });
      ac.addEventListener("gmp-error", () => setSearchErr("Place search is not working. Click the map instead."));
      searchEl.current.replaceChildren(ac);
    }).catch((e) => { if (!dead) setErr(e.message); });
    const off = onGoogleAuthFailure(() => setErr("Google Maps rejected the API key. Type the coordinates instead."));
    return () => { dead = true; off(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // keep the circle in step with the radius box and with typed coordinates
  useEffect(() => {
    const { circle, marker, map } = g.current;
    if (!circle) return;
    circle.setRadius(Number(radius) || 200);
    const la = parseFloat(lat), ln = parseFloat(lng);
    if (!isNaN(la) && !isNaN(ln)) {
      const p = { lat: la, lng: ln };
      marker.setPosition(p); marker.setVisible(true); circle.setCenter(p); circle.setVisible(true); map.panTo(p);
    }
  }, [lat, lng, radius]);

  if (err) return <p className="text-xs text-red-600 mb-3">{err}</p>;
  return (
    <div className="mb-3">
      <label className="text-xs font-bold uppercase tracking-wider block mb-1">Find office on Google Maps</label>
      <div ref={searchEl} className="border-2 border-black w-full mb-2" />
      {searchErr && <p className="text-xs text-red-600 mb-2">{searchErr}</p>}
      <div ref={mapEl} className="border-2 border-black w-full h-64" />
      <p className="text-[11px] text-muted-foreground mt-1">Search, or click the map / drag the pin to the exact spot. The blue circle is the allowed radius.</p>
    </div>
  );
}
