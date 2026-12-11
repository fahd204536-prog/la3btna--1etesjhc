// Which map engine the app uses. Google Maps when a key was configured for this platform at build time
// (app.config.js → extra.googleMaps, or EXPO_PUBLIC_GOOGLE_MAPS_WEB_KEY on the web); otherwise the free
// OpenStreetMap/Leaflet map. Keys themselves never reach this code on Android/iOS.
import Constants from "expo-constants";
import { Platform } from "react-native";

export const GOOGLE_WEB_KEY = process.env.EXPO_PUBLIC_GOOGLE_MAPS_WEB_KEY ?? "";

export function googleMapsEnabled(): boolean {
  if (Platform.OS === "web") return !!GOOGLE_WEB_KEY;
  const flags = (Constants.expoConfig?.extra as { googleMaps?: { android?: boolean; ios?: boolean } } | undefined)?.googleMaps;
  return Platform.OS === "ios" ? !!flags?.ios : !!flags?.android;
}

// Dark map style matching the app (Google "night" palette, muted to the brand colours).
export const DARK_MAP_STYLE = [
  { elementType: "geometry", stylers: [{ color: "#1f2328" }] },
  { elementType: "labels.text.stroke", stylers: [{ color: "#1f2328" }] },
  { elementType: "labels.text.fill", stylers: [{ color: "#a0958a" }] },
  { featureType: "administrative.locality", elementType: "labels.text.fill", stylers: [{ color: "#d9b46c" }] },
  { featureType: "poi", elementType: "labels.text.fill", stylers: [{ color: "#8a8178" }] },
  { featureType: "poi.park", elementType: "geometry", stylers: [{ color: "#1f3328" }] },
  { featureType: "poi.sports_complex", elementType: "geometry", stylers: [{ color: "#2c3a2c" }] },
  { featureType: "road", elementType: "geometry", stylers: [{ color: "#383d44" }] },
  { featureType: "road", elementType: "geometry.stroke", stylers: [{ color: "#212429" }] },
  { featureType: "road.highway", elementType: "geometry", stylers: [{ color: "#5a4a32" }] },
  { featureType: "road.highway", elementType: "labels.text.fill", stylers: [{ color: "#e6cf9f" }] },
  { featureType: "transit", elementType: "geometry", stylers: [{ color: "#2f3338" }] },
  { featureType: "water", elementType: "geometry", stylers: [{ color: "#11202b" }] },
  { featureType: "water", elementType: "labels.text.fill", stylers: [{ color: "#4e6d70" }] },
];

// Google camera zoom for a Leaflet-style zoom level (same scale; Google allows 1–21).
export const clampZoom = (z?: number) => Math.min(21, Math.max(2, z ?? 12));
