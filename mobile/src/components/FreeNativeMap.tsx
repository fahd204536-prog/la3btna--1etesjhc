// Free native map (MapLibre) for Android/iOS: drawn by the app itself, so it needs neither the system
// WebView nor Google Play services, and no key or subscription. Tiles: OpenFreeMap (free, no key);
// satellite: Esri World Imagery. Same props as the Leaflet map.
import { MaterialDesignIcons as Icon } from "@react-native-vector-icons/material-design-icons";
import { Camera, CameraRef, GeoJSONSource, Layer, Map, Marker, StyleSpecification } from "@maplibre/maplibre-react-native";
import { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";

import { LatLng, LeafletMapProps } from "@/src/components/leaflet";
import { clampZoom } from "@/src/components/mapConfig";
import { colors } from "@/src/theme";

export const FREE_STYLE_URL = "https://tiles.openfreemap.org/styles/dark";

const SATELLITE_STYLE: StyleSpecification = {
  version: 8,
  sources: {
    sat: {
      type: "raster",
      tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"],
      tileSize: 256,
      maxzoom: 19,
      attribution: "Esri, Maxar, Earthstar Geographics",
    },
  },
  layers: [{ id: "sat", type: "raster", source: "sat" }],
};

const START_TIMEOUT_MS = 15000;
const ll = (p: LatLng): [number, number] => [p.lng, p.lat];

export default function FreeNativeMap({ onFail, ...p }: LeafletMapProps & { onFail: (why: string) => void }) {
  const cam = useRef<CameraRef>(null);
  const [ready, setReady] = useState(false);
  const [picked, setPicked] = useState<LatLng | null>(p.picked ?? null);
  const [selected, setSelected] = useState<string | null>(null);
  const failRef = useRef(onFail);
  failRef.current = onFail;
  const first = useRef(true);
  const interactive = p.interactive !== false;

  // The style never loaded (no network to the tile server, native error) → let the caller fall back.
  useEffect(() => {
    if (ready) return;
    const t = setTimeout(() => failRef.current("Free map did not load within 15 s"), START_TIMEOUT_MS);
    return () => clearTimeout(t);
  }, [ready]);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    cam.current?.easeTo({ center: ll(p.center), zoom: clampZoom(p.zoom), duration: 400 });
  }, [p.center.lat, p.center.lng, p.zoom]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => setPicked(p.picked ?? null), [p.picked?.lat, p.picked?.lng]); // eslint-disable-line react-hooks/exhaustive-deps

  const routeKey = JSON.stringify(p.route ?? null);
  const routeShape = useMemo(
    () => (p.route && p.route.length > 1 ? { type: "Feature" as const, properties: {}, geometry: { type: "LineString" as const, coordinates: p.route.map(ll) } } : null),
    [routeKey], // eslint-disable-line react-hooks/exhaustive-deps
  );
  useEffect(() => {
    if (!ready || !p.route || p.route.length < 2) return;
    const lngs = p.route.map((x) => x.lng), lats = p.route.map((x) => x.lat);
    cam.current?.fitBounds([Math.min(...lngs), Math.min(...lats), Math.max(...lngs), Math.max(...lats)], { padding: { top: 60, right: 40, bottom: 60, left: 40 }, duration: 500 });
  }, [ready, routeKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const pick = (lng: number, lat: number) => {
    const at = { lat, lng };
    setPicked(at);
    p.onPick?.(at);
  };

  return (
    <View style={[{ overflow: "hidden", backgroundColor: colors.surface }, p.style]} testID={p.testID}>
      <Map
        style={StyleSheet.absoluteFill}
        mapStyle={p.satellite ? SATELLITE_STYLE : FREE_STYLE_URL}
        dragPan={interactive}
        touchZoom={interactive}
        doubleTapZoom={interactive}
        touchRotate={false}
        touchPitch={false}
        compass={false}
        logo={false}
        attribution
        attributionPosition={{ bottom: 4, left: 4 }}
        onDidFinishLoadingMap={() => setReady(true)}
        onDidFailLoadingMap={() => failRef.current("Free map failed to load its style")}
        onPress={(e) => {
          setSelected(null);
          if (p.picker) pick(e.nativeEvent.lngLat[0], e.nativeEvent.lngLat[1]);
        }}
      >
        <Camera ref={cam} initialViewState={{ center: ll(p.center), zoom: clampZoom(p.zoom) }} />
        {routeShape && (
          <GeoJSONSource id="route" data={routeShape}>
            <Layer id="route-line" type="line" layout={{ "line-cap": "round", "line-join": "round" }} paint={{ "line-color": colors.brand, "line-width": 5, "line-opacity": 0.9 }} />
          </GeoJSONSource>
        )}
        {(p.pins ?? []).map((pin) => (
          <Marker
            key={pin.id}
            id={`pin-${pin.id}`}
            lngLat={ll(pin)}
            anchor="bottom"
            onPress={() => {
              setSelected(pin.id);
              p.onPinPress?.(pin.id);
            }}
          >
            <View style={{ alignItems: "center" }}>
              {selected === pin.id && !!pin.label && (
                <View style={s.bubble}>
                  <Text style={s.bubbleText} numberOfLines={2}>
                    {pin.label}
                  </Text>
                </View>
              )}
              <Icon name="map-marker" size={34} color={colors.brand} />
            </View>
          </Marker>
        ))}
        {p.userLoc && (
          <Marker id="me" lngLat={ll(p.userLoc)} anchor="center">
            <View style={s.me} />
          </Marker>
        )}
        {p.picker && picked && (
          <Marker id="picked" lngLat={ll(picked)} anchor="bottom">
            <Icon name="map-marker" size={40} color={colors.brandPrimary} />
          </Marker>
        )}
      </Map>
      {!ready && (
        <View style={[StyleSheet.absoluteFill, s.loading]} pointerEvents="none">
          <ActivityIndicator color={colors.brand} />
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  loading: { alignItems: "center", justifyContent: "center", backgroundColor: colors.surface },
  bubble: { backgroundColor: "#fff", borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4, marginBottom: 2, maxWidth: 200 },
  bubbleText: { color: "#111", fontSize: 12, writingDirection: "auto" },
  me: { width: 16, height: 16, borderRadius: 8, backgroundColor: colors.info, borderWidth: 3, borderColor: "#fff" },
});
