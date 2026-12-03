import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { router } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";

import { fileUrl, Venue } from "@/src/api";
import { AUDIENCE_LABEL, sar } from "@/src/cart";
import { kmLabel } from "@/src/geo";
import { useGames } from "@/src/hooks";
import { makeStyles, useTheme } from "@/src/theme";
import { Badge, Icon, Txt, L } from "@/src/ui";

export function VenueCard({ v, km }: { v: Venue; km?: number | null }) {
  const { colors } = useTheme();
  const s = useStyles();
  const { data: games } = useGames();
  const sports = v.sports.map((k) => games?.find((g) => g.key === k)?.name ?? k).join(" • ");
  return (
    <Pressable testID={`venue-card-${v.id}`} onPress={() => router.push(`/venue/${v.id}`)} style={({ pressed }) => [s.card, { transform: [{ scale: pressed ? 0.98 : 1 }] }]}>
      <View style={s.cover}>
        <Image source={{ uri: fileUrl(v.image) }} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} />
        <LinearGradient colors={["transparent", "rgba(14,12,13,0.92)"]} style={StyleSheet.absoluteFill} />
        {v.is_featured && (
          <View style={s.featured} testID={`venue-featured-${v.id}`}>
            <Icon name="crown" size={12} color={colors.onBrandPrimary} />
            <Txt weight="bold" size={11} color={colors.onBrandPrimary}>
              مميز
            </Txt>
          </View>
        )}
        {v.is_demo && (
          <View style={s.demo}>
            <Txt weight="bold" size={11} color={colors.onBrandPrimary}>
              تجريبي
            </Txt>
          </View>
        )}
        <View style={s.coverText}>
          <Txt weight="bold" size={18} numberOfLines={1}>
            {v.name}
          </Txt>
          <View style={{ flexDirection: L.ROW, alignItems: "center", gap: 4 }}>
            <Icon name="map-marker-outline" size={14} color={colors.brand} />
            <Txt size={12} color={colors.onSurfaceSecondary} numberOfLines={1}>
              {v.city}
              {v.district ? ` - ${v.district}` : ""}
              {km != null ? ` • ${kmLabel(km)}` : ""}
            </Txt>
          </View>
        </View>
      </View>
      <View style={s.body}>
        <View style={{ flex: 1, gap: 6 }}>
          <Txt weight="semi" size={13} color={colors.brand} numberOfLines={1}>
            {sports}
          </Txt>
          <View style={{ flexDirection: L.ROW, gap: 6 }}>
            {v.genders.map((g) => (
              <Badge key={g} label={AUDIENCE_LABEL[g]} color={g === "open" ? colors.success : colors.brand} />
            ))}
            <Badge label={`${v.courts.length} ملاعب`} color={colors.onSurfaceSecondary} />
          </View>
        </View>
        {v.min_price != null && (
          <View style={{ alignItems: "flex-start" }}>
            <Txt size={11} color={colors.muted}>
              يبدأ من
            </Txt>
            <Txt weight="bold" size={16} color={colors.brand} testID={`venue-price-${v.id}`}>
              {sar(v.min_price)}
            </Txt>
            <Txt size={11} color={colors.muted}>
              للساعة
            </Txt>
          </View>
        )}
      </View>
    </Pressable>
  );
}

const useStyles = makeStyles((c) => ({
  card: { borderRadius: 20, overflow: "hidden", borderWidth: 1, borderColor: c.borderStrong, backgroundColor: c.surfaceSecondary },
  cover: { height: 150, justifyContent: "flex-end" },
  coverText: { padding: 14, gap: 2 },
  featured: { position: "absolute", top: 10, left: 10, flexDirection: L.ROW, alignItems: "center", gap: 4, backgroundColor: c.brand, borderRadius: 999, paddingHorizontal: 10, height: 24 },
  demo: { position: "absolute", top: 10, right: 10, backgroundColor: c.brandPrimary, borderRadius: 999, paddingHorizontal: 10, height: 24, justifyContent: "center", borderWidth: 1, borderColor: c.brand },
  body: { flexDirection: L.ROW, alignItems: "center", gap: 12, padding: 14 },
}));
