// Web version of the app's map: Google Maps JavaScript API when EXPO_PUBLIC_GOOGLE_MAPS_WEB_KEY is set
// (loaded on demand, once), otherwise the Leaflet map. Falls back to Leaflet if the script or key fails.
import { createElement, useEffect, useRef, useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";

import { reportError } from "@/src/crash";
import { LeafletMapProps } from "@/src/components/leaflet";
import LeafletMap from "@/src/components/LeafletMap";
import { clampZoom, DARK_MAP_STYLE, GOOGLE_WEB_KEY, googleMapsEnabled } from "@/src/components/mapConfig";
import { getLang } from "@/src/i18n";
import { colors } from "@/src/theme";

let loading: Promise<any> | null = null;

function loadGoogle(): Promise<any> {
  const w = window as any;
  if (w.google?.maps) return Promise.resolve(w.google);
  if (loading) return loading;
  loading = new Promise((resolve, reject) => {
    w.__leabatnaMapsReady = () => resolve(w.google);
    w.gm_authFailure = () => reject(new Error("Google Maps key rejected (check HTTP referrer restrictions)"));
    const s = document.createElement("script");
    s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(GOOGLE_WEB_KEY)}&v=weekly&language=${getLang()}&region=SA&loading=async&callback=__leabatnaMapsReady`;
    s.async = true;
    s.onerror = () => reject(new Error("Google Maps script failed to load"));
    document.head.appendChild(s);
  }).catch((e) => {
    loading = null;
    throw e;
  });
  return loading;
}

export default function AppMap(props: LeafletMapProps) {
  const [failed, setFailed] = useState(false);
  if (!googleMapsEnabled() || failed) return <LeafletMap {...props} />;
  return <GoogleWebMap {...props} onFail={() => setFailed(true)} />;
}

const esc = (t: string) => t.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function GoogleWebMap({ onFail, ...p }: LeafletMapProps & { onFail: () => void }) {
  const div = useRef<HTMLDivElement | null>(null);
  const map = useRef<any>(null);
  const layers = useRef<any[]>([]);
  const propsRef = useRef(p);
  propsRef.current = p;
  const [ready, setReady] = useState(false);
  const interactive = p.interactive !== false;

  useEffect(() => {
    let live = true;
    loadGoogle()
      .then((g) => {
        if (!live || !div.current) return;
        map.current = new g.maps.Map(div.current, {
          center: { lat: p.center.lat, lng: p.center.lng },
          zoom: clampZoom(p.zoom),
          styles: DARK_MAP_STYLE,
          zoomControl: interactive,
          streetViewControl: false,
          fullscreenControl: false,
          mapTypeControl: false,
          clickableIcons: false,
          gestureHandling: interactive ? "greedy" : "none",
        });
        map.current.addListener("click", (e: any) => {
          if (!propsRef.current.picker || !e.latLng) return;
          propsRef.current.onPick?.({ lat: e.latLng.lat(), lng: e.latLng.lng() });
        });
        setReady(true);
      })
      .catch((e) => {
        reportError(e, { screen: "map" });
        if (live) onFail();
      });
    return () => {
      live = false;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!ready) return;
    map.current.panTo({ lat: p.center.lat, lng: p.center.lng });
    map.current.setZoom(clampZoom(p.zoom));
  }, [ready, p.center.lat, p.center.lng, p.zoom]);

  useEffect(() => {
    if (!ready) return;
    map.current.setMapTypeId(p.satellite ? "hybrid" : "roadmap");
    map.current.setOptions({ styles: p.satellite ? null : DARK_MAP_STYLE });
  }, [ready, p.satellite]);

  // Markers, picked pin, user dot and route are redrawn together when any of them changes.
  const key = JSON.stringify([p.pins ?? [], p.picker ? p.picked ?? null : null, p.userLoc ?? null, p.route ?? null]);
  useEffect(() => {
    if (!ready) return;
    const g = (window as any).google;
    layers.current.forEach((l) => l.setMap(null));
    layers.current = [];
    const info = new g.maps.InfoWindow();
    (p.pins ?? []).forEach((pin) => {
      const m = new g.maps.Marker({ position: { lat: pin.lat, lng: pin.lng }, map: map.current, title: pin.label });
      m.addListener("click", () => {
        if (pin.label) {
          info.setContent(`<div dir="auto" style="color:#111;font-family:sans-serif">${esc(pin.label)}</div>`);
          info.open({ anchor: m, map: map.current });
        }
        propsRef.current.onPinPress?.(pin.id);
      });
      layers.current.push(m);
    });
    if (p.picker && p.picked) layers.current.push(new g.maps.Marker({ position: { lat: p.picked.lat, lng: p.picked.lng }, map: map.current }));
    if (p.userLoc)
      layers.current.push(
        new g.maps.Marker({
          position: { lat: p.userLoc.lat, lng: p.userLoc.lng },
          map: map.current,
          icon: { path: g.maps.SymbolPath.CIRCLE, scale: 8, fillColor: colors.info, fillOpacity: 1, strokeColor: "#fff", strokeWeight: 3 },
        }),
      );
    if (p.route && p.route.length > 1) {
      layers.current.push(new g.maps.Polyline({ path: p.route, map: map.current, strokeColor: colors.brand, strokeWeight: 5, strokeOpacity: 0.9 }));
      const b = new g.maps.LatLngBounds();
      p.route.forEach((x) => b.extend(x));
      map.current.fitBounds(b, 40);
    }
  }, [ready, key]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <View style={[{ overflow: "hidden" }, p.style]} testID={p.testID}>
      {createElement("div", { ref: div, style: { position: "absolute", inset: 0 } })}
      {!ready && (
        <View style={[StyleSheet.absoluteFill, { alignItems: "center", justifyContent: "center", backgroundColor: colors.surface }]} pointerEvents="none">
          <ActivityIndicator color={colors.brand} />
        </View>
      )}
    </View>
  );
}
