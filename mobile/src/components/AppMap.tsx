// The app's one map component (Android/iOS). Engines, each falling back to the next if it cannot start
// (the reason is sent to the owner's crash list):
//   1. Google Maps (react-native-maps) when a key was built in;
//   2. the free native map (MapLibre + OpenFreeMap): no WebView, no Google Play services, no key;
//   3. the Leaflet map in a WebView, as a last resort.
// Web: AppMap.web.tsx.
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import MapView, { MapPressEvent, Marker, Polyline, PROVIDER_GOOGLE } from "react-native-maps";

import { reportError } from "@/src/crash";
import { LatLng, LeafletMapProps } from "@/src/components/leaflet";
import FreeNativeMap from "@/src/components/FreeNativeMap";
import LeafletMap from "@/src/components/LeafletMap";
import { clampZoom, DARK_MAP_STYLE, googleMapsEnabled } from "@/src/components/mapConfig";
import { colors } from "@/src/theme";

const START_TIMEOUT_MS = 12000;

type Engine = "google" | "free" | "leaflet";

export default function AppMap(props: LeafletMapProps) {
  const [engine, setEngine] = useState<Engine>(googleMapsEnabled() ? "google" : "free");
  if (engine === "google") return <GoogleNativeMap {...props} onFail={() => setEngine("free")} />;
  if (engine === "free")
    return (
      <FreeNativeMap
        {...props}
        onFail={(why) => {
          reportError(new Error(`Map: ${why}`), { screen: "map" });
          setEngine("leaflet");
        }}
      />
    );
  return <LeafletMap {...props} />;
}

function GoogleNativeMap({ onFail, ...p }: LeafletMapProps & { onFail: () => void }) {
  const ref = useRef<MapView>(null);
  const [ready, setReady] = useState(false);
  const [picked, setPicked] = useState<LatLng | null>(p.picked ?? null);
  const first = useRef(true);
  const failRef = useRef(onFail);
  failRef.current = onFail;
  const interactive = p.interactive !== false;

  // Google Maps never reported ready → fall back to the free map instead of a blank box.
  useEffect(() => {
    if (ready) return;
    const t = setTimeout(() => {
      reportError(new Error("Map: Google Maps did not start (Play services missing or key rejected)"), { screen: "map" });
      failRef.current();
    }, START_TIMEOUT_MS);
    return () => clearTimeout(t);
  }, [ready]);

  // The parent moved the view (city filter, search pick, my location).
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    ref.current?.animateCamera({ center: { latitude: p.center.lat, longitude: p.center.lng }, zoom: clampZoom(p.zoom) }, { duration: 400 });
  }, [p.center.lat, p.center.lng, p.zoom]);

  useEffect(() => setPicked(p.picked ?? null), [p.picked?.lat, p.picked?.lng]); // eslint-disable-line react-hooks/exhaustive-deps

  // Fit the whole route when one is drawn.
  const routeKey = JSON.stringify(p.route ?? null);
  useEffect(() => {
    if (ready && p.route && p.route.length > 1)
      ref.current?.fitToCoordinates(p.route.map((x) => ({ latitude: x.lat, longitude: x.lng })), { edgePadding: { top: 60, right: 40, bottom: 60, left: 40 }, animated: true });
  }, [ready, routeKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const pick = (c: { latitude: number; longitude: number }) => {
    const at = { lat: c.latitude, lng: c.longitude };
    setPicked(at);
    p.onPick?.(at);
  };

  return (
    <View style={[{ overflow: "hidden" }, p.style]} testID={p.testID}>
      <MapView
        ref={ref}
        provider={PROVIDER_GOOGLE}
        style={StyleSheet.absoluteFill}
        initialCamera={{ center: { latitude: p.center.lat, longitude: p.center.lng }, zoom: clampZoom(p.zoom), heading: 0, pitch: 0 }}
        mapType={p.satellite ? "hybrid" : "standard"}
        customMapStyle={p.satellite ? undefined : DARK_MAP_STYLE}
        userInterfaceStyle="dark"
        zoomControlEnabled={interactive}
        toolbarEnabled={false}
        showsUserLocation={!!p.userLoc}
        showsMyLocationButton={false}
        showsCompass={false}
        rotateEnabled={false}
        pitchEnabled={false}
        scrollEnabled={interactive}
        zoomEnabled={interactive}
        onMapReady={() => setReady(true)}
        onPress={p.picker ? (e: MapPressEvent) => pick(e.nativeEvent.coordinate) : undefined}
      >
        {(p.pins ?? []).map((pin) => (
          <Marker
            key={pin.id}
            coordinate={{ latitude: pin.lat, longitude: pin.lng }}
            title={pin.label}
            pinColor={colors.brand}
            tracksViewChanges={false}
            onPress={() => p.onPinPress?.(pin.id)}
          />
        ))}
        {p.picker && picked && (
          <Marker
            coordinate={{ latitude: picked.lat, longitude: picked.lng }}
            draggable
            pinColor={colors.brandPrimary}
            onDragEnd={(e) => pick(e.nativeEvent.coordinate)}
          />
        )}
        {p.route && p.route.length > 1 && (
          <Polyline coordinates={p.route.map((x) => ({ latitude: x.lat, longitude: x.lng }))} strokeColor={colors.brand} strokeWidth={5} />
        )}
      </MapView>
      {!ready && (
        <View style={[StyleSheet.absoluteFill, { alignItems: "center", justifyContent: "center", backgroundColor: colors.surface }]} pointerEvents="none">
          <ActivityIndicator color={colors.brand} />
        </View>
      )}
    </View>
  );
}
