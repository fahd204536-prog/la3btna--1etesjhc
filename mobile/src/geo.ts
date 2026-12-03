import { useQuery, useQueryClient } from "@tanstack/react-query";
import { tr } from "@/src/i18n";
import * as Location from "expo-location";
import { Linking, Platform } from "react-native";

export type LatLng = { lat: number; lng: number };
export type LocState = "unknown" | "granted" | "denied" | "blocked";

export function distanceKm(a: LatLng, b: LatLng) {
  const r = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lng - a.lng) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

export const kmLabel = (km: number) => {
  const m = Math.max(50, Math.round((km * 1000) / 50) * 50);
  const k = km < 10 ? km.toFixed(1) : String(Math.round(km));
  return km < 1 ? tr(`${m} م منك`, `${m} m away`) : tr(`${k} كم منك`, `${k} km away`);
};

// Distance from origin to an item with optional coordinates.
export const kmTo = (origin: LatLng | null, p: { lat?: number | null; lng?: number | null }) =>
  origin && p.lat != null && p.lng != null ? distanceKm(origin, { lat: p.lat, lng: p.lng }) : null;

export function openDirections(p: LatLng, app: "google" | "apple") {
  const ll = `${p.lat},${p.lng}`;
  const url =
    app === "google"
      ? `https://www.google.com/maps/dir/?api=1&destination=${ll}`
      : Platform.OS === "ios"
        ? `maps://?daddr=${ll}&dirflg=d`
        : `https://maps.apple.com/?daddr=${ll}&dirflg=d`;
  Linking.openURL(url).catch(() => Linking.openURL(`https://maps.apple.com/?daddr=${ll}`));
}

const KEY = ["user-loc"];
type Loc = { loc: LatLng | null; state: LocState };

async function current(highest: boolean): Promise<LatLng> {
  const pos = await Location.getCurrentPositionAsync({ accuracy: highest ? Location.Accuracy.Highest : Location.Accuracy.Balanced });
  return { lat: pos.coords.latitude, lng: pos.coords.longitude };
}

// Shared user location: silently read if already permitted; locate() asks in context (high-accuracy GPS).
export function useUserLocation() {
  const qc = useQueryClient();
  const q = useQuery<Loc>({
    queryKey: KEY,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      try {
        const perm = await Location.getForegroundPermissionsAsync();
        if (perm.status !== "granted") return { loc: null, state: perm.canAskAgain ? "unknown" : "blocked" };
        return { loc: await current(false), state: "granted" };
      } catch {
        return { loc: null, state: "unknown" };
      }
    },
  });
  const locate = async (): Promise<Loc> => {
    let res: Loc;
    try {
      let perm = await Location.getForegroundPermissionsAsync();
      if (perm.status !== "granted" && perm.canAskAgain) perm = await Location.requestForegroundPermissionsAsync();
      res = perm.status !== "granted" ? { loc: q.data?.loc ?? null, state: perm.canAskAgain ? "denied" : "blocked" } : { loc: await current(true), state: "granted" };
    } catch {
      res = { loc: null, state: "denied" };
    }
    qc.setQueryData(KEY, res);
    return res;
  };
  return { loc: q.data?.loc ?? null, state: q.data?.state ?? "unknown", locate };
}
