import { useQuery } from "@tanstack/react-query";
import { tr } from "@/src/i18n";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { router } from "expo-router";
import { useState } from "react";
import { Linking, Pressable, ScrollView, StyleSheet, View } from "react-native";

import { Academy, Announcement, api, fileUrl } from "@/src/api";
import { useAuth } from "@/src/auth";
import { kmLabel, LatLng } from "@/src/geo";
import { useGames } from "@/src/hooks";
import { makeStyles, useTheme } from "@/src/theme";
import { Badge, HScroll, Icon, Txt, L } from "@/src/ui";

type Banner = { id: string; image: string; title: string; subtitle: string; link: string };
const HERO = "https://static.prod-images.emergentagent.com/jobs/7bd86eab-e6cb-4c81-80fb-5fe6b2359c26/images/d750cb44179428679ac7f8b665aa97a6cc599068558307b498573a7e0b996b3a.jpeg";
const fallback = (): Banner => ({ id: "default", image: HERO, title: tr("مرحباً بك في لعبتنا!", "Welcome to Leabatna!"), subtitle: tr("اكتشف وتحدّى وكن جزءاً من مجتمع الرياضة والألعاب", "Discover, challenge and join the sports & games community"), link: "" });

const openLink = (link: string) => {
  if (!link) return;
  if (link.startsWith("/")) router.push(link as any);
  else Linking.openURL(link);
};

// Owner-managed hero carousel on Explore (falls back to the default welcome hero).
export function HomeBanners() {
  const { colors } = useTheme();
  const s = useStyles();
  const q = useQuery({ queryKey: ["banners"], queryFn: () => api<Banner[]>("/banners") });
  const list = q.data?.length ? q.data : [fallback()];
  const [w, setW] = useState(0);
  const [idx, setIdx] = useState(0);
  return (
    <View testID="explore-hero" onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      <ScrollView
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={(e) => w && setIdx(Math.round(e.nativeEvent.contentOffset.x / w))}
        style={s.hero}
      >
        {list.map((b) => (
          <Pressable key={b.id} testID={`home-banner-${b.id}`} onPress={() => openLink(b.link)} style={{ width: w || 1, height: 190, justifyContent: "flex-end" }}>
            <Image source={{ uri: fileUrl(b.image) }} style={StyleSheet.absoluteFill} contentFit="cover" transition={250} />
            <LinearGradient colors={["transparent", "rgba(14,12,13,0.55)", "rgba(14,12,13,0.95)"]} locations={[0.2, 0.6, 1]} style={StyleSheet.absoluteFill} />
            <View style={{ padding: 16, gap: 2 }}>
              {b.title ? (
                <Txt weight="bold" size={22} style={{ lineHeight: 34 }}>
                  {b.title}
                </Txt>
              ) : null}
              {b.subtitle ? (
                <Txt size={13} color={colors.onSurfaceSecondary}>
                  {b.subtitle}
                </Txt>
              ) : null}
            </View>
          </Pressable>
        ))}
      </ScrollView>
      {list.length > 1 && (
        <View style={s.dots}>
          {list.map((b, i) => (
            <View key={b.id} style={[s.dot, i === idx && { backgroundColor: colors.brand, width: 18 }]} />
          ))}
        </View>
      )}
    </View>
  );
}

// Owner-featured academy announcements (user's own gender section only — server filtered).
export function FeaturedAnnouncements({ region, city, loc }: { region: string; city: string; loc: LatLng | null }) {
  const { colors } = useTheme();
  const s = useStyles();
  const { user } = useAuth();
  const params = new URLSearchParams({ ...(region && { region }), ...(city && { city }), ...(!region && !city && loc && { lat: String(loc.lat), lng: String(loc.lng) }) }).toString();
  const q = useQuery({ queryKey: ["featured-announcements", params], queryFn: () => api<Announcement[]>(`/featured/announcements?${params}`), enabled: !!user });
  if (!q.data?.length) return null;
  return (
    <View style={{ gap: 10 }} testID="featured-announcements">
      <View style={{ flexDirection: L.ROW, alignItems: "center", gap: 6 }}>
        <Icon name="school-outline" size={20} color={colors.brand} />
        <Txt weight="bold" size={17} color={colors.brand}>
          {tr("إعلانات الأكاديميات", "Academy announcements")}
        </Txt>
      </View>
      <HScroll contentContainerStyle={{ gap: 12 }}>
        {q.data.map((a) => (
          <Pressable key={a.id} testID={`featured-ann-card-${a.id}`} onPress={() => router.push(`/academy/${a.academy_id}`)} style={s.ann}>
            <View style={{ flexDirection: L.ROW, gap: 6 }}>
              <View style={s.goldTag} testID={`featured-ann-tag-${a.id}`}>
                <Icon name="crown" size={11} color={colors.onBrand} />
                <Txt weight="bold" size={11} color={colors.onBrand}>{tr("مميز", "Featured")}</Txt>
              </View>
              <Badge label={a.kind_label} color={colors.brand} />
              <Badge label={a.gender_label} color={colors.onSurfaceSecondary} />
            </View>
            <Txt weight="bold" size={15} numberOfLines={2}>
              {a.title}
            </Txt>
            <Txt size={12} color={colors.onSurfaceSecondary} numberOfLines={2}>
              {a.body}
            </Txt>
            <Txt size={11} color={colors.muted} numberOfLines={1}>
              {a.academy_name} • {a.city}
            </Txt>
          </Pressable>
        ))}
      </HScroll>
    </View>
  );
}

export function AcademyCard({ a, km }: { a: Academy; km?: number | null }) {
  const { colors } = useTheme();
  const s = useStyles();
  const { data: games } = useGames();
  const sports = a.sports.map((k) => games?.find((g) => g.key === k)?.name ?? k).join(" • ");
  return (
    <Pressable testID={`academy-card-${a.id}`} onPress={() => router.push(`/academy/${a.id}`)} style={({ pressed }) => [s.card, { transform: [{ scale: pressed ? 0.98 : 1 }] }]}>
      <View style={s.cover}>
        <Image source={{ uri: fileUrl(a.cover) }} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} />
        <LinearGradient colors={["transparent", "rgba(14,12,13,0.92)"]} style={StyleSheet.absoluteFill} />
        <View style={s.coverText}>
          <View style={{ flexDirection: L.ROW, alignItems: "center", gap: 8 }}>
            {a.logo ? <Image source={{ uri: fileUrl(a.logo) }} style={s.logo} contentFit="cover" /> : null}
            <Txt weight="bold" size={18} numberOfLines={1} style={{ flex: 1 }}>
              {a.name}
            </Txt>
          </View>
          <View style={{ flexDirection: L.ROW, alignItems: "center", gap: 4 }}>
            <Icon name="map-marker-outline" size={14} color={colors.brand} />
            <Txt size={12} color={colors.onSurfaceSecondary}>
              {a.city}
              {a.district ? ` - ${a.district}` : ""}
              {km != null ? ` • ${kmLabel(km)}` : ""}
            </Txt>
          </View>
        </View>
      </View>
      <View style={s.body}>
        <Txt size={13} color={colors.brand} style={{ flex: 1 }} numberOfLines={1}>
          {sports}
        </Txt>
        <Badge label={a.gender_label} color={colors.brand} testID={`academy-gender-${a.id}`} />
        <Badge label={`${a.age_min}-${a.age_max} سنة`} color={colors.onSurfaceSecondary} />
      </View>
    </Pressable>
  );
}

const useStyles = makeStyles((c) => ({
  hero: { height: 190, borderRadius: 20, overflow: "hidden", borderWidth: 1, borderColor: c.borderStrong },
  goldTag: { flexDirection: L.ROW, alignItems: "center", gap: 3, height: 24, paddingHorizontal: 8, borderRadius: 999, backgroundColor: c.brand },
  dots: { flexDirection: "row", justifyContent: "center", gap: 6, marginTop: 8 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: c.border },
  ann: { width: 250, gap: 6, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: c.borderStrong, backgroundColor: c.brandTertiary },
  card: { borderRadius: 20, overflow: "hidden", borderWidth: 1, borderColor: c.borderStrong, backgroundColor: c.surfaceSecondary },
  cover: { height: 150, justifyContent: "flex-end" },
  coverText: { padding: 14, gap: 2 },
  logo: { width: 36, height: 36, borderRadius: 10, borderWidth: 1, borderColor: c.brand },
  body: { flexDirection: L.ROW, alignItems: "center", gap: 8, padding: 14 },
}));
