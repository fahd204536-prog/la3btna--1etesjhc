import { ReactNode, useEffect, useRef, useState } from "react";
import { router } from "expo-router";
import { isEn, tr, trAuto } from "@/src/i18n";
import { Linking, Pressable, StyleSheet, TextInput, View } from "react-native";

import { api } from "@/src/api";
import AppMap from "@/src/components/AppMap";
import { LatLng, LeafletMapProps } from "@/src/components/leaflet";
import { kmLabel, openDirections, useUserLocation } from "@/src/geo";
import { makeStyles, useTheme } from "@/src/theme";
import { useToast } from "@/src/toast";
import { Button, FONT, Icon, IconName, Txt, L } from "@/src/ui";

// One search result: our venue/academy, a Google place (coordinates fetched on pick) or a free OSM address.
export type PlaceHit = { kind: "venue" | "academy" | "place" | "osm"; id?: string; name: string; subtitle?: string; lat: number | null; lng: number | null; distance_km?: number };
type Suggest = { provider: "google" | "osm"; items: PlaceHit[] };
const KIND_ICON: Record<PlaceHit["kind"], IconName> = { venue: "stadium-variant", academy: "school-outline", place: "map-marker-outline", osm: "map-marker-outline" };
const newSession = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;

// Leaflet map + tools: خريطة/قمر صناعي toggle, «موقعي» (high-accuracy GPS + blue dot) and a search box that suggests
// our venues and academies while typing (plus Google places when the server has a key; otherwise OSM on submit).
// In picker mode a pick drops the pin; otherwise picking a venue/academy opens its page.
export function SmartMap({ search = true, children, onPlace, ...p }: LeafletMapProps & { search?: boolean; children?: ReactNode; onPlace?: (hit: PlaceHit) => void }) {
  const { colors } = useTheme();
  const s = useStyles();
  const toast = useToast();
  const { loc, state, locate } = useUserLocation();
  const [sat, setSat] = useState(false);
  const [view, setView] = useState<{ center: LatLng; zoom: number } | null>(null);
  const [term, setTerm] = useState("");
  const [results, setResults] = useState<PlaceHit[] | null>(null);
  const [provider, setProvider] = useState<"google" | "osm">("osm");
  const [busy, setBusy] = useState<"loc" | "search" | null>(null);
  const session = useRef(newSession());
  const picked = useRef(false);
  const key = `${p.center.lat},${p.center.lng},${p.zoom}`;
  useEffect(() => setView(null), [key]); // parent changed the view (e.g. city filter)

  const bias = loc ?? view?.center ?? p.center;
  // As-you-type suggestions, debounced; stale replies are dropped.
  useEffect(() => {
    const q = term.trim();
    if (picked.current) {
      picked.current = false;
      return;
    }
    if (q.length < 2) {
      setResults(null);
      return;
    }
    let live = true;
    const t = setTimeout(async () => {
      try {
        const r = await api<Suggest>(
          `/places/suggest?q=${encodeURIComponent(q)}&lat=${bias.lat}&lng=${bias.lng}&lang=${isEn() ? "en" : "ar"}&session=${session.current}`,
        );
        if (live) {
          setProvider(r.provider);
          setResults(r.items);
        }
      } catch {
        // typing suggestions are best-effort; pressing search still works
      }
    }, 300);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [term]); // eslint-disable-line react-hooks/exhaustive-deps

  const goMine = async () => {
    setBusy("loc");
    const r = await locate();
    setBusy(null);
    if (r.loc) setView({ center: r.loc, zoom: 16 });
    else toast(r.state === "blocked" ? "الموقع مرفوض — فعّله من الإعدادات" : "نحتاج إذن الموقع لإظهار مكانك على الخريطة", "error");
  };
  // Free address search (OSM) on submit, when there is no Google key; results are added under our own suggestions.
  const doSearch = async () => {
    const q = term.trim();
    if (q.length < 2 || provider === "google") return;
    setBusy("search");
    try {
      const osm = await api<{ name: string; lat: number; lng: number }[]>(`/geo/search?q=${encodeURIComponent(q)}`);
      const own = (results ?? []).filter((r) => r.kind === "venue" || r.kind === "academy");
      if (!osm.length && !own.length) toast(tr("لا توجد نتائج — جرّب اسم الحي أو المدينة", "No results — try the district or city name"), "error");
      setResults([...own, ...osm.map((o) => ({ kind: "osm" as const, name: o.name.split(",")[0], subtitle: o.name.split(",").slice(1, 3).join("،").trim(), lat: o.lat, lng: o.lng }))]);
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setBusy(null);
    }
  };
  const choose = async (r: PlaceHit) => {
    let hit = r;
    if (hit.lat == null || hit.lng == null) {
      setBusy("search");
      try {
        const d = await api<{ lat: number; lng: number }>(`/places/details?place_id=${encodeURIComponent(hit.id ?? "")}&session=${session.current}&lang=${isEn() ? "en" : "ar"}`);
        hit = { ...hit, lat: d.lat, lng: d.lng };
      } catch (e: any) {
        toast(e.message, "error");
        return;
      } finally {
        setBusy(null);
      }
    }
    session.current = newSession(); // a Google session ends with the details call
    picked.current = true;
    setResults(null);
    setTerm(hit.name);
    const at = { lat: hit.lat as number, lng: hit.lng as number };
    setView({ center: at, zoom: 16 });
    if (onPlace) return onPlace(hit);
    if (p.picker) return p.onPick?.(at);
    if (hit.kind === "venue" && hit.id) router.push(`/venue/${hit.id}`);
    else if (hit.kind === "academy" && hit.id) router.push(`/academy/${hit.id}`);
  };
  const tid = p.testID ?? "map";
  return (
    <View style={[{ overflow: "hidden" }, p.style]}>
      <AppMap {...p} style={StyleSheet.absoluteFill} center={view?.center ?? p.center} zoom={view?.zoom ?? p.zoom} satellite={sat} userLoc={p.userLoc ?? loc} />
      {/* screen overlays go below the search box so its results stay on top */}
      {children}
      {search && (
        <View style={s.searchWrap}>
          <View style={s.searchBar}>
            <Icon name="magnify" size={20} color={colors.brand} />
            <TextInput
              testID={`${tid}-search-input`}
              value={term}
              onChangeText={setTerm}
              onSubmitEditing={doSearch}
              returnKeyType="search"
              placeholder={trAuto("ابحث باسم الملعب أو الحي أو المكان")}
              placeholderTextColor={colors.muted}
              style={s.searchInput}
            />
            {busy === "search" ? (
              <Icon name="dots-horizontal" size={20} color={colors.brand} />
            ) : term ? (
              <Pressable testID={`${tid}-search-clear`} onPress={() => { setTerm(""); setResults(null); }} hitSlop={8}>
                <Icon name="close-circle" size={20} color={colors.muted} />
              </Pressable>
            ) : null}
          </View>
          {results && (
            <View style={s.results} testID={`${tid}-search-results`}>
              {results.slice(0, 7).map((r, i) => (
                <Pressable key={`${r.kind}-${r.id ?? i}`} testID={`${tid}-search-result-${i}`} onPress={() => choose(r)} style={s.result}>
                  <Icon name={KIND_ICON[r.kind]} size={18} color={r.kind === "venue" || r.kind === "academy" ? colors.brand : colors.muted} />
                  <View style={{ flex: 1 }}>
                    <Txt size={13} weight={r.kind === "venue" || r.kind === "academy" ? "semi" : "regular"} numberOfLines={1}>{r.name}</Txt>
                    {!!(r.subtitle || r.distance_km != null) && (
                      <Txt size={11} color={colors.muted} numberOfLines={1}>
                        {[r.subtitle, r.distance_km != null ? tr(`${r.distance_km} كم`, `${r.distance_km} km`) : ""].filter(Boolean).join(" · ")}
                      </Txt>
                    )}
                  </View>
                </Pressable>
              ))}
              {provider === "osm" && !results.some((r) => r.kind === "osm") && (
                <Pressable testID={`${tid}-search-go`} onPress={doSearch} style={s.result}>
                  <Icon name="map-search-outline" size={18} color={colors.brand} />
                  <Txt size={12} weight="semi" color={colors.brand} style={{ flex: 1 }} numberOfLines={1}>
                    {tr(`ابحث عن «${term.trim()}» في الخريطة`, `Search the map for “${term.trim()}”`)}
                  </Txt>
                </Pressable>
              )}
              {results.length === 0 && provider === "google" && <Txt size={12} color={colors.muted} style={{ padding: 10 }}>لا توجد نتائج</Txt>}
            </View>
          )}
        </View>
      )}
      <View style={s.tools}>
        <Pressable testID={`${tid}-layer-toggle`} onPress={() => setSat((v) => !v)} style={s.tool}>
          <Icon name={sat ? "map-outline" : "satellite-variant"} size={20} color={colors.brand} />
          <Txt size={10} weight="semi">{sat ? "خريطة" : "قمر صناعي"}</Txt>
        </Pressable>
        <Pressable testID={`${tid}-locate`} onPress={goMine} style={s.tool}>
          <Icon name={busy === "loc" ? "crosshairs" : "crosshairs-gps"} size={20} color={colors.info} />
          <Txt size={10} weight="semi">موقعي</Txt>
        </Pressable>
        {state === "blocked" && (
          <Pressable testID={`${tid}-open-settings`} onPress={() => Linking.openSettings()} style={s.tool}>
            <Icon name="cog-outline" size={20} color={colors.warning} />
            <Txt size={10} weight="semi">الإعدادات</Txt>
          </Pressable>
        )}
      </View>
    </View>
  );
}

// Paste «24.71, 46.67» or a Google Maps link (incl. short links, resolved on the server) to drop the pin exactly.
export function PinPaste({ onPin, testID }: { onPin: (p: LatLng) => void; testID: string }) {
  const { colors } = useTheme();
  const s = useStyles();
  const toast = useToast();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const apply = async () => {
    setBusy(true);
    try {
      const p = await api<LatLng>(`/geo/resolve?text=${encodeURIComponent(text.trim())}`);
      onPin(p);
      toast(`تم تثبيت الموقع ${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}`);
      setText("");
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={{ flexDirection: L.ROW, gap: 8, alignItems: "center" }}>
      <TextInput
        testID={`${testID}-input`}
        value={text}
        onChangeText={setText}
        autoCapitalize="none"
        placeholder={trAuto("الصق إحداثيات (24.71, 46.67) أو رابط Google Maps")}
        placeholderTextColor={colors.muted}
        style={[s.pasteInput, { flex: 1 }]}
      />
      <Button testID={`${testID}-apply`} title="تثبيت" small icon="map-marker-check-outline" loading={busy} disabled={text.trim().length < 5} onPress={apply} />
    </View>
  );
}

// A place's map with a "route from my location" button: the driving route from Google (server key) or, without
// one, a straight line with the distance as the crow flies.
type RouteInfo = { provider: "google" | "line"; points: LatLng[]; distance_m: number; duration_s: number | null };
export function PlaceMap({ lat, lng, label, id, style, testID }: { lat: number; lng: number; label: string; id: string; style?: LeafletMapProps["style"]; testID: string }) {
  const { colors } = useTheme();
  const toast = useToast();
  const { loc, locate } = useUserLocation();
  const [route, setRoute] = useState<RouteInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const showRoute = async () => {
    if (route) return setRoute(null);
    setBusy(true);
    try {
      const from = loc ?? (await locate()).loc;
      if (!from) return toast("نحتاج إذن الموقع لعرض المسار", "error");
      setRoute(await api<RouteInfo>(`/places/route?from_lat=${from.lat}&from_lng=${from.lng}&to_lat=${lat}&to_lng=${lng}`));
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setBusy(false);
    }
  };
  const mins = route?.duration_s != null ? Math.max(1, Math.round(route.duration_s / 60)) : null;
  return (
    <View style={{ gap: 8 }}>
      <AppMap testID={testID} style={style} center={{ lat, lng }} zoom={14} pins={[{ id, lat, lng, label }]} userLoc={route ? loc : null} route={route?.points ?? null} />
      <View style={{ flexDirection: L.ROW, alignItems: "center", gap: 8 }}>
        <Button testID={`${testID}-route`} small variant="secondary" icon={route ? "close" : "routes"} title={route ? tr("إخفاء المسار", "Hide route") : tr("المسار من موقعي", "Route from me")} loading={busy} onPress={showRoute} />
        {route && (
          <Txt size={12} color={colors.onSurfaceSecondary} style={{ flex: 1 }} testID={`${testID}-route-info`}>
            {route.provider === "google"
              ? `${(route.distance_m / 1000).toFixed(1)} ${tr("كم", "km")}${mins ? ` · ${mins} ${tr("دقيقة بالسيارة", "min by car")}` : ""}`
              : `${kmLabel(route.distance_m / 1000)} · ${tr("خط مستقيم تقريبي", "straight line")}`}
          </Txt>
        )}
      </View>
    </View>
  );
}

export function DirectionsButtons({ lat, lng, testID = "directions" }: { lat: number; lng: number; testID?: string }) {
  return (
    <View style={{ gap: 6 }}>
      <Txt weight="bold" size={14}>{tr("الاتجاهات", "Directions")}</Txt>
      <View style={{ flexDirection: L.ROW, gap: 8 }}>
        <Button testID={`${testID}-google`} title="Google Maps" small icon="google-maps" variant="secondary" style={{ flex: 1 }} onPress={() => openDirections({ lat, lng }, "google")} />
        <Button testID={`${testID}-apple`} title="Apple Maps" small icon="apple" variant="secondary" style={{ flex: 1 }} onPress={() => openDirections({ lat, lng }, "apple")} />
      </View>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  searchWrap: { position: "absolute", top: 10, left: 10, right: 10, gap: 6 },
  searchBar: { flexDirection: L.ROW, alignItems: "center", gap: 8, height: 44, paddingHorizontal: 12, borderRadius: 12, backgroundColor: c.header, borderWidth: 1, borderColor: c.border },
  searchInput: { flex: 1, color: c.onSurface, fontFamily: FONT.regular, fontSize: 14, textAlign: L.ALIGN, height: 44 },
  results: { borderRadius: 12, backgroundColor: c.header, borderWidth: 1, borderColor: c.border, overflow: "hidden" },
  result: { flexDirection: L.ROW, alignItems: "center", gap: 8, padding: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.divider },
  tools: { position: "absolute", bottom: 24, left: 10, gap: 8 },
  tool: { width: 64, height: 52, borderRadius: 12, alignItems: "center", justifyContent: "center", gap: 2, backgroundColor: c.header, borderWidth: 1, borderColor: c.border },
  pasteInput: { minHeight: 44, borderRadius: 12, backgroundColor: c.surfaceTertiary, borderWidth: 1, borderColor: c.border, paddingHorizontal: 12, color: c.onSurface, fontFamily: FONT.regular, fontSize: 13, textAlign: L.ALIGN },
}));
