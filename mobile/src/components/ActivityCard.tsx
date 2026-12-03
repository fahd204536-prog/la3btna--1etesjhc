import { Image } from "expo-image";
import { router } from "expo-router";
import { Pressable, View } from "react-native";

import { Activity } from "@/src/api";
import { formatWhen, useGames } from "@/src/hooks";
import { makeStyles, useTheme } from "@/src/theme";
import { Icon, ROW, Txt } from "@/src/ui";

export function ActivityCard({ a, testID }: { a: Activity; testID?: string }) {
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
        <Txt weight="semi" size={11} color={colors.brand} numberOfLines={1}>
          {game?.name ?? ""} • {remote ? "عن بُعد" : "حضوري"}
        </Txt>
        <View style={s.meta}>
          <Icon name={remote ? "monitor" : "map-marker"} size={15} color={colors.brand} />
          <Txt size={12} color={colors.onSurfaceSecondary} numberOfLines={1} style={{ flex: 1 }}>
            {remote ? a.platform || "أونلاين" : [a.district, a.city].filter(Boolean).join("، ")}
          </Txt>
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
            {a.participants_count}/{a.max_participants} لاعبين{a.is_full ? " • مكتملة" : ""}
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
    flexDirection: ROW,
    backgroundColor: c.surfaceSecondary,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: c.border,
    padding: 10,
    gap: 12,
  },
  body: { flex: 1, gap: 4, paddingVertical: 2 },
  meta: { flexDirection: ROW, alignItems: "center", gap: 6 },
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
