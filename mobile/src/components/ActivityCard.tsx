import { Image } from "expo-image";
import { router } from "expo-router";
import { Pressable, View } from "react-native";

import { Activity } from "@/src/api";
import { AUDIENCE_AR } from "@/src/components/ProfileFields";
import { kmLabel } from "@/src/geo";
import { fitBadge } from "@/src/levels";
import { formatWhen, useGames } from "@/src/hooks";
import { makeStyles, useTheme } from "@/src/theme";
import { Badge, Icon, Txt, L } from "@/src/ui";

export function AudienceBadge({ audience, testID }: { audience: Activity["audience"]; testID?: string }) {
  const { colors } = useTheme();
  const color = audience === "men" ? colors.info : audience === "women" ? colors.onBrandTertiary : colors.success;
  const icon = audience === "men" ? "gender-male" : audience === "women" ? "gender-female" : "account-multiple";
  return (
    <View testID={testID} style={{ flexDirection: L.ROW, alignItems: "center", gap: 2, borderWidth: 1, borderColor: color, borderRadius: 999, paddingHorizontal: 6, height: 20 }}>
      <Icon name={icon} size={11} color={color} />
      <Txt weight="bold" size={10} color={color}>
        {AUDIENCE_AR[audience ?? "open"]}
      </Txt>
    </View>
  );
}

export function ActivityCard({ a, testID, km }: { a: Activity; testID?: string; km?: number | null }) {
  const { colors } = useTheme();
  const s = useStyles();
  const { data: games } = useGames();
  const game = games?.find((g) => g.key === a.game_key);
  const remote = a.mode === "remote";
  const id = testID ?? `activity-card-${a.id}`;
  const open = () => router.push(`/activity/${a.id}`);

  return (
    <Pressable testID={id} onPress={open} style={({ pressed }) => [s.card, { transform: [{ scale: pressed ? 0.98 : 1 }] }]}>
      <View style={s.body}>
        <Txt weight="bold" size={16} numberOfLines={1}>
          {a.title}
        </Txt>
        <View style={{ flexDirection: L.ROW, alignItems: "center", gap: 6 }}>
          <AudienceBadge audience={a.audience} testID={`${id}-audience`} />
          {fitBadge(a) ? (
            <View style={{ paddingHorizontal: 8, height: 24, borderRadius: 999, justifyContent: "center", borderWidth: 1, borderColor: colors.borderStrong }} testID={`${id}-fit`}>
              <Txt weight="semi" size={11} color={colors.brand}>{fitBadge(a)}</Txt>
            </View>
          ) : null}
          {a.status === "confirmed" && <Badge label="مؤكدة ✓" color={colors.success} testID={`${id}-confirmed`} />}
          <Txt weight="semi" size={11} color={colors.brand} numberOfLines={1} style={{ flex: 1 }}>
            {game?.name ?? ""} • {remote ? "عن بُعد" : "حضوري"}
          </Txt>
        </View>
        <View style={s.meta}>
          <Icon name={remote ? "monitor" : "map-marker"} size={15} color={colors.brand} />
          <Txt size={12} color={colors.onSurfaceSecondary} numberOfLines={1} style={{ flex: 1 }}>
            {remote ? a.platform || "أونلاين" : [a.district, a.city].filter(Boolean).join("، ")}
          </Txt>
          {km != null && !remote && (
            <Txt weight="semi" size={11} color={colors.brand} testID={`${testID ?? `activity-card-${a.id}`}-distance`}>
              {kmLabel(km)}
            </Txt>
          )}
        </View>
        <View style={s.meta}>
          <Icon name="calendar-month" size={15} color={colors.brand} />
          <Txt size={12} color={colors.onSurfaceSecondary} numberOfLines={1} style={{ flex: 1 }}>
            {formatWhen(a.starts_at)}
          </Txt>
        </View>
        <View style={s.meta}>
          <Icon name="account-group-outline" size={15} color={colors.brand} />
          <Txt weight="semi" size={12} color={a.is_full ? colors.warning : colors.onSurface} testID={`${id}-count`}>
            {a.unlimited ? `${a.participants_count} مشارك • مفتوح العدد` : `${a.participants_count}/${a.max_participants} لاعبين${a.is_full ? " • مكتملة" : ""}`}
          </Txt>
        </View>
      </View>
      <View style={s.media}>
        <Image source={{ uri: game?.image }} style={s.img} contentFit="cover" transition={200} />
        <Pressable testID={`${id}-join`} onPress={open} style={[s.join, a.is_full && { backgroundColor: colors.surfaceTertiary }]}>
          <Txt weight="bold" size={13} color={colors.onBrandPrimary} style={{ textAlign: "center" }}>
            {a.is_full ? "مكتملة" : "انضم"}
          </Txt>
        </Pressable>
      </View>
    </Pressable>
  );
}

const useStyles = makeStyles((c) => ({
  card: {
    flexDirection: L.ROW,
    backgroundColor: c.surfaceSecondary,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: c.border,
    padding: 10,
    gap: 12,
  },
  body: { flex: 1, gap: 4, paddingVertical: 2 },
  meta: { flexDirection: L.ROW, alignItems: "center", gap: 6 },
  media: { width: 128, borderRadius: 12, overflow: "hidden", minHeight: 128 },
  img: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
  join: {
    position: "absolute",
    bottom: 8,
    left: 8,
    right: 8,
    height: 36,
    borderRadius: 999,
    backgroundColor: c.brandPrimary,
    borderWidth: 1,
    borderColor: c.brand,
    justifyContent: "center",
  },
}));
