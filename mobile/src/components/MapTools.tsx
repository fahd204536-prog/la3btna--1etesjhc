import { ReactNode, useEffect, useState } from "react";
import { tr, trAuto } from "@/src/i18n";
import { Linking, Pressable, StyleSheet, TextInput, View } from "react-native";

import { api } from "@/src/api";
import LeafletMap from "@/src/components/LeafletMap";
import { LatLng, LeafletMapProps } from "@/src/components/leaflet";
import { openDirections, useUserLocation } from "@/src/geo";
import { makeStyles, useTheme } from "@/src/theme";
import { useToast } from "@/src/toast";
import { Button, FONT, Icon, Txt, L } from "@/src/ui";

type Place = { name: string; lat: number; lng: number };

// Leaflet map + free tools: خريطة/قمر صناعي toggle, «موقعي» (high-accuracy GPS + blue dot), address search (OSM Nominatim via backend).
export function SmartMap({ search = true, children, ...p }: LeafletMapProps & { search?: boolean; children?: ReactNode }) {
  const { colors } = useTheme();
  const s = useStyles();
  const toast = useToast();
  const { loc, state, locate } = useUserLocation();
  const [sat, setSat] = useState(false);
  const [view, setView] = useState<{ center: LatLng; zoom: number } | null>(null);
  const [term, setTerm] = useState("");
  const [results, setResults] = useState<Place[] | null>(null);
  const [busy, setBusy] = useState<"loc" | "search" | null>(null);
  const key = `${p.center.lat},${p.center.lng},${p.zoom}`;
  useEffect(() => setView(null), [key]); // parent changed the view (e.g. city filter)

  const goMine = async () => {
    setBusy("loc");
    const r = await locate();
    setBusy(null);
    if (r.loc) setView({ center: r.loc, zoom: 16 });
    else toast(r.state === "blocked" ? "الموقع مرفوض — فعّله من الإعدادات" : "نحتاج إذن الموقع لإظهار مكانك على الخريطة", "error");
  };
  const doSearch = async () => {
    if (term.trim().length < 2) return;
    setBusy("search");
    try {
      setResults(await api<Place[]>(`/geo/search?q=${encodeURIComponent(term.trim())}`));
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setBusy(null);
    }
  };
  const choose = (r: Place) => {
    setResults(null);
    setTerm(r.name.split(",")[0]);
    setView({ center: { lat: r.lat, lng: r.lng }, zoom: 16 });
    if (p.picker) p.onPick?.({ lat: r.lat, lng: r.lng });
  };
  const tid = p.testID ?? "map";
  return (
    <View style={[{ overflow: "hidden" }, p.style]}>
      <LeafletMap {...p} style={StyleSheet.absoluteFill} center={view?.center ?? p.center} zoom={view?.zoom ?? p.zoom} satellite={sat} userLoc={p.userLoc ?? loc} />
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
              placeholder={trAuto("ابحث عن حي أو شارع أو مكان")}
              placeholderTextColor={colors.muted}
              style={s.searchInput}
            />
            {busy === "search" ? <Icon name="dots-horizontal" size={20} color={colors.brand} /> : term ? (
              <Pressable testID={`${tid}-search-go`} onPress={doSearch} hitSlop={8}>
                <Icon name="arrow-left-circle" size={24} color={colors.brand} />
              </Pressable>
            ) : null}
          </View>
          {results && (
            <View style={s.results} testID={`${tid}-search-results`}>
              {results.length === 0 && <Txt size={12} color={colors.muted} style={{ padding: 10 }}>لا توجد نتائج</Txt>}
              {results.slice(0, 5).map((r, i) => (
                <Pressable key={i} testID={`${tid}-search-result-${i}`} onPress={() => choose(r)} style={s.result}>
                  <Icon name="map-marker-outline" size={16} color={colors.brand} />
                  <Txt size={12} numberOfLines={2} style={{ flex: 1 }}>{r.name}</Txt>
                </Pressable>
              ))}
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
