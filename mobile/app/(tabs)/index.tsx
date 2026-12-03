import { useQuery } from "@tanstack/react-query";
import * as Location from "expo-location";
import { router } from "expo-router";
import { useMemo, useState } from "react";
import { FlatList, Linking, Pressable, RefreshControl, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Activity, api } from "@/src/api";
import { ActivityCard } from "@/src/components/ActivityCard";
import LeafletMap from "@/src/components/LeafletMap";
import { SelectField } from "@/src/components/SelectField";
import { RIYADH, useGames, useRegions } from "@/src/hooks";
import { makeStyles, useTheme } from "@/src/theme";
import { Button, Chip, EmptyState, HScroll, Icon, IconName, Loader, ROW, Segmented, Txt } from "@/src/ui";

type LocState = "unknown" | "granted" | "denied" | "blocked";

export default function Explore() {
  const { colors } = useTheme();
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const [view, setView] = useState<"list" | "map">("list");
  const [game, setGame] = useState("");
  const [region, setRegion] = useState("");
  const [city, setCity] = useState("");
  const [selectedPin, setSelectedPin] = useState<string | null>(null);
  const [userLoc, setUserLoc] = useState<{ lat: number; lng: number } | null>(null);
  const [locState, setLocState] = useState<LocState>("unknown");
  const [locLoading, setLocLoading] = useState(false);

  const { data: games } = useGames();
  const { data: regions } = useRegions();
  const q = useQuery({
    queryKey: ["activities", game, region, city],
    queryFn: () => api<Activity[]>(`/activities?${new URLSearchParams({ ...(game && { game }), ...(region && { region }), ...(city && { city }) })}`),
  });

  const selRegion = regions?.find((r) => r.name === region);
  const regionOptions = useMemo(() => [{ value: "", label: "كل المناطق" }, ...(regions ?? []).map((r) => ({ value: r.name, label: r.name, hint: `${r.cities.length} محافظة` }))], [regions]);
  const cityOptions = useMemo(
    () => [{ value: "", label: "كل المحافظات" }, ...(selRegion?.cities ?? []).map((c) => ({ value: c.name, label: c.name }))],
    [selRegion],
  );
  const cityCenter = useMemo(() => {
    const c = selRegion?.cities.find((x) => x.name === city) ?? (selRegion && !city ? selRegion.cities[0] : undefined);
    return c ? { lat: c.lat, lng: c.lng } : null;
  }, [selRegion, city]);

  const pins = useMemo(
    () => (q.data ?? []).filter((a) => a.mode === "in_person" && a.lat != null).map((a) => ({ id: a.id, lat: a.lat!, lng: a.lng!, label: a.title })),
    [q.data],
  );
  const pinned = q.data?.find((a) => a.id === selectedPin);
  const remoteCount = (q.data ?? []).filter((a) => a.mode === "remote").length;

  const enableLocation = async () => {
    setLocLoading(true);
    try {
      let perm = await Location.getForegroundPermissionsAsync();
      if (perm.status !== "granted" && perm.canAskAgain) perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== "granted") {
        setLocState(perm.canAskAgain ? "denied" : "blocked");
        return;
      }
      setLocState("granted");
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      setUserLoc({ lat: pos.coords.latitude, lng: pos.coords.longitude });
    } catch {
      setLocState("denied");
    } finally {
      setLocLoading(false);
    }
  };

  const openMap = async () => {
    setView("map");
    if (locState === "unknown") {
      const perm = await Location.getForegroundPermissionsAsync().catch(() => null);
      if (perm?.status === "granted") enableLocation();
    }
  };

  const center = cityCenter ?? userLoc ?? RIYADH;

  return (
    <View style={s.root}>
      <View style={[s.header, { paddingTop: insets.top + 8 }]}>
        <View style={s.titleRow}>
          <View style={{ flex: 1 }}>
            <Txt weight="bold" size={26} style={{ lineHeight: 40 }}>
              استكشف
            </Txt>
            <Txt size={13} color={colors.brand}>
              نلقى بعض ونلعب
            </Txt>
          </View>
          <View style={{ width: 150 }}>
            <Segmented
              testID="explore-view-toggle"
              value={view}
              onChange={(v) => (v === "map" ? openMap() : setView("list"))}
              options={[
                { key: "list", label: "قائمة" },
                { key: "map", label: "خريطة" },
              ]}
            />
          </View>
        </View>
        <View style={s.filterRow}>
          <View style={{ flex: 1 }}>
            <SelectField
              testID="explore-region-filter"
              label="المنطقة"
              placeholder="كل المناطق"
              value={region}
              options={regionOptions}
              onChange={(v) => {
                setRegion(v);
                setCity("");
              }}
            />
          </View>
          <View style={{ flex: 1 }}>
            <SelectField
              testID="explore-city-filter"
              label="المحافظة / المدينة"
              placeholder={region ? "كل المحافظات" : "اختر المنطقة أولاً"}
              disabled={!region}
              value={city}
              options={cityOptions}
              onChange={setCity}
            />
          </View>
        </View>
        <HScroll style={s.chipRow} contentContainerStyle={s.chipContent}>
          <Chip testID="game-filter-all" label="الكل" icon="apps" selected={!game} onPress={() => setGame("")} />
          {(games ?? []).map((g) => (
            <Chip key={g.key} testID={`game-filter-${g.key}`} label={g.name} icon={g.icon as IconName} selected={game === g.key} onPress={() => setGame(g.key)} />
          ))}
        </HScroll>
      </View>

      {view === "list" ? (
        q.isLoading ? (
          <Loader />
        ) : q.isError ? (
          <EmptyState
            testID="explore-error"
            icon="wifi-off"
            title="تعذر تحميل الفعاليات"
            subtitle={(q.error as Error).message}
            action={<Button testID="explore-retry-button" title="إعادة المحاولة" small onPress={() => q.refetch()} style={{ marginTop: 8 }} />}
          />
        ) : (
          <FlatList
            testID="activities-list"
            data={q.data}
            keyExtractor={(a) => a.id}
            contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 24 }}
            refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => { q.refetch(); }} tintColor={colors.brandPrimary} colors={[colors.brandPrimary]} />}
            renderItem={({ item }) => <ActivityCard a={item} />}
            ListEmptyComponent={
              <EmptyState
                testID="explore-empty"
                icon="soccer-field"
                title="لا توجد فعاليات حالياً"
                subtitle="كن أول من ينشئ فعالية في هذه اللعبة أو المدينة!"
                action={<Button testID="explore-create-button" title="أنشئ فعالية" small icon="plus" onPress={() => router.push("/(tabs)/create")} style={{ marginTop: 8 }} />}
              />
            }
          />
        )
      ) : (
        <View style={{ flex: 1 }}>
          <LeafletMap testID="explore-map" style={{ flex: 1 }} center={center} zoom={city ? 12 : region ? 9 : 11} pins={pins} userLoc={userLoc} onPinPress={setSelectedPin} />
          <View style={s.mapOverlayTop} pointerEvents="box-none">
            {locState !== "granted" && (
              <View style={s.locCard} testID="location-prompt">
                <Icon name="crosshairs-gps" size={22} color={colors.brand} />
                <Txt size={12} color={colors.onSurfaceSecondary} style={{ flex: 1 }}>
                  {locState === "blocked"
                    ? "الموقع مرفوض. فعّله من الإعدادات لعرض الفعاليات القريبة منك."
                    : "فعّل موقعك لعرض الفعاليات القريبة منك (الافتراضي: الرياض)."}
                </Txt>
                {locState === "blocked" ? (
                  <Button testID="location-open-settings" title="الإعدادات" small onPress={() => Linking.openSettings()} />
                ) : (
                  <Button testID="location-enable-button" title="تفعيل" small loading={locLoading} onPress={enableLocation} />
                )}
              </View>
            )}
            <View style={s.countPill}>
              <Txt weight="semi" size={12} color={colors.onSurfaceSecondary} testID="map-pins-count">
                {pins.length} فعالية على الخريطة{remoteCount ? ` • ${remoteCount} عن بُعد في القائمة` : ""}
              </Txt>
            </View>
          </View>
          {pinned && (
            <View style={s.pinCardWrap}>
              <Pressable testID="map-pin-close" onPress={() => setSelectedPin(null)} style={s.pinClose} hitSlop={8}>
                <Icon name="close" size={18} color={colors.onSurface} />
              </Pressable>
              <ActivityCard a={pinned} testID="map-selected-activity" />
            </View>
          )}
          {!pinned && pins.length === 0 && !q.isLoading && (
            <View style={s.pinCardWrap}>
              <View style={s.locCard}>
                <Txt size={13} color={colors.onSurfaceSecondary} style={{ flex: 1 }}>
                  لا توجد فعاليات حضورية بهذه التصفية
                </Txt>
              </View>
            </View>
          )}
        </View>
      )}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  header: { backgroundColor: c.surface, borderBottomWidth: 1, borderBottomColor: c.border },
  filterRow: { flexDirection: ROW, gap: 8, paddingHorizontal: 16, marginTop: 4 },
  titleRow: { flexDirection: ROW, alignItems: "center", gap: 12, paddingHorizontal: 16 },
  chipRow: { height: 56, flexGrow: 0 },
  chipContent: { gap: 8, paddingHorizontal: 16, alignItems: "center", flexDirection: ROW },
  mapOverlayTop: { position: "absolute", top: 12, left: 12, right: 12, gap: 8 },
  locCard: {
    flexDirection: ROW,
    alignItems: "center",
    gap: 10,
    backgroundColor: c.surfaceSecondary,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: c.border,
    padding: 12,
  },
  countPill: {
    alignSelf: "flex-end",
    backgroundColor: c.surfaceSecondary,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: c.border,
  },
  pinCardWrap: { position: "absolute", bottom: 16, left: 12, right: 12 },
  pinClose: {
    alignSelf: "flex-start",
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: c.surfaceTertiary,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 6,
  },
}));
