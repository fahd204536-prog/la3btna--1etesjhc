import { useQuery } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { Image } from "expo-image";
import { FlatList, Linking, Pressable, RefreshControl, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Academy, Activity, api, Venue } from "@/src/api";
import { AcademyCard, FeaturedAnnouncements, HomeBanners } from "@/src/components/academy/AcademyBits";
import { VenueCard } from "@/src/components/VenueCard";
import { WomenFeatured } from "@/src/components/WomenFeatured";
import { ActivityCard } from "@/src/components/ActivityCard";
import { SmartMap } from "@/src/components/MapTools";
import { AdSlot } from "@/src/components/Ads";
import { kmTo, useUserLocation } from "@/src/geo";
import { ageOk, levelOk } from "@/src/levels";
import { SelectField } from "@/src/components/SelectField";
import { useAuth } from "@/src/auth";
import { GameCard } from "@/src/components/GameCard";
import { RIYADH, useGames, useRegions, useUnread } from "@/src/hooks";
import { makeStyles, useTheme } from "@/src/theme";
import { Button, Chip, EmptyState, HScroll, Icon, Loader, ROW, ScreenBackground, Segmented, Txt } from "@/src/ui";

const AGES = [6, 8, 10, 12, 14, 16, 18];
type Mode = "activities" | "venues" | "academies";

const RADII = [5, 10, 25, 50];

export default function Explore() {
  const { colors } = useTheme();
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const [view, setView] = useState<"list" | "map">("list");
  const params = useLocalSearchParams<{ mode?: string }>();
  const [mode, setMode] = useState<Mode>(params.mode === "venues" || params.mode === "academies" ? params.mode : "activities");
  useEffect(() => {
    if (params.mode === "venues" || params.mode === "academies") setMode(params.mode);
  }, [params.mode]);
  const [acGender, setAcGender] = useState("");
  const [age, setAge] = useState<number | null>(null);
  const [game, setGame] = useState("");
  const [region, setRegion] = useState("");
  const [city, setCity] = useState("");
  const [selectedPin, setSelectedPin] = useState<string | null>(null);
  const { loc: userLoc, state: locState, locate } = useUserLocation();
  const [locLoading, setLocLoading] = useState(false);
  const [near, setNear] = useState(false);
  const [radius, setRadius] = useState<number | null>(null);
  const [fitLevel, setFitLevel] = useState(false);
  const [fitAge, setFitAge] = useState(false);

  const { data: games } = useGames();
  const unread = useUnread();
  const { user } = useAuth();
  const gender = user && user.gender ? user.gender : "";
  const { data: regions } = useRegions();
  const q = useQuery({
    queryKey: ["activities", game, region, city, gender],
    queryFn: () =>
      api<Activity[]>(`/activities?${new URLSearchParams({ ...(game && { game }), ...(region && { region }), ...(city && { city }), ...(gender && { for_gender: gender }) })}`),
  });

  const venues = useQuery({
    queryKey: ["venues", game, region, city],
    queryFn: () => api<Venue[]>(`/venues?${new URLSearchParams({ ...(game && { sport: game }), ...(region && { region }), ...(city && { city }) })}`),
    enabled: mode === "venues",
  });
  const academies = useQuery({
    queryKey: ["academies", game, region, city, acGender, age],
    queryFn: () =>
      api<Academy[]>(`/academies?${new URLSearchParams({ ...(game && { sport: game }), ...(region && { region }), ...(city && { city }), ...(acGender && { gender: acGender }), ...(age != null && { age: String(age) }) })}`),
    enabled: mode === "academies",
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
    await locate();
    setLocLoading(false);
  };
  const openMap = () => setView("map");
  // distance origin: GPS if allowed, else the selected city/region center
  const origin = userLoc ?? cityCenter;
  function arrange<T extends { lat?: number | null; lng?: number | null }>(items: T[] | undefined) {
    let out = (items ?? []).map((it) => ({ it, km: kmTo(origin, it) }));
    if (radius != null && origin) out = out.filter((x) => x.km != null && x.km <= radius);
    if (near && origin) out = [...out].sort((x, y) => (x.km ?? 1e9) - (y.km ?? 1e9));
    return out;
  }
  const actList = arrange((q.data ?? []).filter((a) => (!fitLevel || levelOk(a, user)) && (!fitAge || ageOk(a, user))));
  const venueList = arrange(venues.data);
  const academyList = arrange(academies.data);

  const center = cityCenter ?? userLoc ?? RIYADH;

  return (
    <View style={s.root}>
      <ScreenBackground />
      <View style={[s.header, { paddingTop: insets.top + 6 }]}>
        <View style={s.titleRow}>
          <View style={s.logoBox}>
            <Image source={require("../../assets/images/logo-emblem.png")} style={{ width: 44, height: 44 }} contentFit="cover" />
          </View>
          <Txt weight="bold" size={22} color={colors.brand} style={{ lineHeight: 34 }} testID="explore-brand">
            لعبتنا
          </Txt>
          <View style={{ flex: 1 }} />
          {mode === "activities" && (
            <Pressable testID="explore-view-toggle" onPress={() => (view === "map" ? setView("list") : openMap())} style={s.iconBtn}>
              <Icon name={view === "map" ? "format-list-bulleted" : "map-outline"} size={22} color={colors.brand} />
            </Pressable>
          )}
          <Pressable testID="explore-bell-button" onPress={() => router.push("/(tabs)/notifications")} style={s.iconBtn}>
            <Icon name="bell-outline" size={22} color={colors.brand} />
            {unread.data?.count ? <View style={s.dot} /> : null}
          </Pressable>
        </View>
        <View style={{ paddingHorizontal: 16, paddingTop: 8 }}>
          <Segmented
            testID="explore-mode"
            value={mode}
            onChange={setMode}
            options={[
              { key: "activities", label: "الأنشطة" },
              { key: "venues", label: "الملاعب" },
              { key: "academies", label: "الأكاديميات" },
            ]}
          />
        </View>
        <HScroll style={s.chipRow} contentContainerStyle={s.chipContent}>
          <GameCard testID="game-filter-all" selected={!game} onPress={() => setGame("")} width={84} height={96} />
          {(games ?? []).map((g) => (
            <GameCard key={g.key} testID={`game-filter-${g.key}`} game={g} selected={game === g.key} onPress={() => setGame(g.key)} width={84} height={96} />
          ))}
        </HScroll>
        <View style={s.filterRow}>
          <View style={{ flex: 1 }}>
            <SelectField
              compact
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
              compact
              testID="explore-city-filter"
              label="المحافظة / المدينة"
              placeholder={region ? "كل المحافظات" : "المحافظة"}
              disabled={!region}
              value={city}
              options={cityOptions}
              onChange={setCity}
            />
          </View>
        </View>
        {view === "list" && (
          <HScroll style={s.subChips} contentContainerStyle={s.chipContent} testID="explore-filters">
            <Chip
              tall
              testID="sort-nearest"
              icon="map-marker-distance"
              label="الأقرب"
              selected={near}
              onPress={() => {
                if (!origin) enableLocation();
                setNear((v) => !v);
              }}
            />
            <Chip tall testID="radius-all" label="كل المسافات" selected={radius == null} onPress={() => setRadius(null)} />
            {RADII.map((k) => (
              <Chip
                tall
                key={k}
                testID={`radius-${k}`}
                label={`${k} كم`}
                selected={radius === k}
                onPress={() => {
                  if (!origin) enableLocation();
                  setRadius(k);
                }}
              />
            ))}
            {mode === "activities" && (
              <>
                <Chip tall testID="filter-fit-level" icon="medal-outline" label="مناسب لمستواي" selected={fitLevel} onPress={() => setFitLevel((v) => !v)} />
                <Chip tall testID="filter-fit-age" icon="cake-variant-outline" label="مناسب لعمري" selected={fitAge} onPress={() => setFitAge((v) => !v)} />
              </>
            )}
            {mode === "academies" && (
              <>
                {[
              { k: "", l: "بنين وبنات" },
              { k: "boys", l: "بنين" },
              { k: "girls", l: "بنات" },
            ].map((o) => (
              <Chip key={o.k || "all"} testID={`academy-gender-filter-${o.k || "all"}`} label={o.l} selected={acGender === o.k} onPress={() => setAcGender(o.k)} />
            ))}
            <Chip testID="academy-age-all" label="كل الأعمار" selected={age == null} onPress={() => setAge(null)} />
            {AGES.map((a) => (
              <Chip key={a} testID={`academy-age-${a}`} label={`عمر ${a}`} selected={age === a} onPress={() => setAge(a)} />
            ))}
              </>
            )}
          </HScroll>
        )}
      </View>

      {mode === "academies" ? (
        academies.isLoading ? (
          <Loader />
        ) : (
          <FlatList
            testID="academies-list"
            data={academyList}
            keyExtractor={(x) => x.it.id}
            contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 24 }}
            refreshControl={<RefreshControl refreshing={academies.isRefetching} onRefresh={() => { academies.refetch(); }} tintColor={colors.brand} colors={[colors.brand]} />}
            ListHeaderComponent={
              <View style={{ gap: 12 }}>
                <AdSlot placement="academies" region={region} city={city} game={game} />
                <Txt weight="bold" size={18} color={colors.brand}>
                  أكاديميات التدريب
                </Txt>
              </View>
            }
            renderItem={({ item }) => <AcademyCard a={item.it} km={item.km} />}
            ListEmptyComponent={<EmptyState testID="academies-empty" icon="school-outline" title="لا توجد أكاديميات بهذه التصفية" subtitle="جرّب رياضة أو مدينة أو عمراً آخر" />}
          />
        )
      ) : mode === "venues" ? (
        venues.isLoading ? (
          <Loader />
        ) : (
          <FlatList
            testID="venues-list"
            data={venueList}
            keyExtractor={(x) => x.it.id}
            contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 24 }}
            refreshControl={<RefreshControl refreshing={venues.isRefetching} onRefresh={() => { venues.refetch(); }} tintColor={colors.brand} colors={[colors.brand]} />}
            ListHeaderComponent={
              <Txt weight="bold" size={18} color={colors.brand}>
                احجز ملعبك بالساعة
              </Txt>
            }
            renderItem={({ item }) => <VenueCard v={item.it} km={item.km} />}
            ListEmptyComponent={<EmptyState testID="venues-empty" icon="stadium-variant" title="لا توجد ملاعب بهذه التصفية" subtitle="جرّب رياضة أو مدينة أخرى" />}
          />
        )
      ) : view === "list" ? (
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
            data={actList}
            keyExtractor={(x) => x.it.id}
            contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 24 }}
            ListHeaderComponent={
              <View style={{ gap: 16 }}>
                <WomenFeatured />
                <HomeBanners />
                <FeaturedAnnouncements region={region} city={city} loc={userLoc} />
                <AdSlot placement="home" region={region} city={city} game={game} />
                <Txt weight="bold" size={18} color={colors.brand}>
                  الأنشطة المقترحة
                </Txt>
              </View>
            }
            refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => { q.refetch(); }} tintColor={colors.brand} colors={[colors.brand]} />}
            renderItem={({ item, index }) =>
              index % 5 === 4 ? (
                <View style={{ gap: 12 }}>
                  <ActivityCard a={item.it} km={item.km} />
                  <AdSlot placement="feed" slot={Math.floor(index / 5)} region={region} city={city} game={game} />
                </View>
              ) : (
                <ActivityCard a={item.it} km={item.km} />
              )
            }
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
          <SmartMap testID="explore-map" style={{ flex: 1 }} center={center} zoom={city ? 12 : region ? 9 : 11} pins={pins} userLoc={userLoc} onPinPress={setSelectedPin}>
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
          </SmartMap>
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
  header: { backgroundColor: c.header, borderBottomWidth: 1, borderBottomColor: c.border, paddingBottom: 10 },
  titleRow: { flexDirection: ROW, alignItems: "center", gap: 8, paddingHorizontal: 16 },
  logoBox: { backgroundColor: c.logoSurface, borderRadius: 22, borderWidth: 1, borderColor: c.border, overflow: "hidden" },
  iconBtn: { width: 44, height: 44, borderRadius: 12, backgroundColor: c.surfaceSecondary, borderWidth: 1, borderColor: c.border, alignItems: "center", justifyContent: "center" },
  dot: { position: "absolute", top: 9, right: 10, width: 9, height: 9, borderRadius: 5, backgroundColor: c.brandPrimary, borderWidth: 1, borderColor: c.brand },
  chipRow: { height: 112, flexGrow: 0 },
  chipContent: { gap: 8, paddingHorizontal: 16, alignItems: "center" },
  subChips: { height: 56, flexGrow: 0 },
  filterRow: { flexDirection: ROW, gap: 8, paddingHorizontal: 16 },
  mapOverlayTop: { position: "absolute", top: 62, left: 12, right: 12, gap: 8 },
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
