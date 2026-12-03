import { router } from "expo-router";
import { Pressable, View } from "react-native";

import { Activity } from "@/src/api";
import { formatWhen, useGames } from "@/src/hooks";
import { makeStyles, useTheme } from "@/src/theme";
import { GameIcon, Icon, ROW, Txt } from "@/src/ui";

export function ActivityCard({ a, testID }: { a: Activity; testID?: string }) {
  const { colors } = useTheme();
  const s = useStyles();
  const { data: games } = useGames();
  const game = games?.find((g) => g.key === a.game_key);
  const remote = a.mode === "remote";
  const pct = Math.min(1, a.participants_count / a.max_participants);

  return (
    <Pressable
      testID={testID ?? `activity-card-${a.id}`}
      onPress={() => router.push(`/activity/${a.id}`)}
      style={({ pressed }) => [s.card, { transform: [{ scale: pressed ? 0.98 : 1 }] }]}
    >
      <View style={s.top}>
        <GameIcon icon={game?.icon} />
        <View style={{ flex: 1, gap: 2 }}>
          <Txt weight="bold" size={16} numberOfLines={1}>
            {a.title}
          </Txt>
          <Txt size={12} color={colors.brand} numberOfLines={1}>
            {game?.name ?? ""}
          </Txt>
        </View>
        <View style={[s.badge, remote && { borderColor: colors.info }]}>
          <Icon name={remote ? "wifi" : "map-marker"} size={12} color={remote ? colors.info : colors.brand} />
          <Txt weight="semi" size={11} color={remote ? colors.info : colors.brand}>
            {remote ? "عن بُعد" : "حضوري"}
          </Txt>
        </View>
      </View>

      <View style={s.meta}>
        <Icon name="calendar-clock" size={16} color={colors.onSurfaceSecondary} />
        <Txt size={13} color={colors.onSurfaceSecondary}>
          {formatWhen(a.starts_at)}
        </Txt>
      </View>
      <View style={s.meta}>
        <Icon name={remote ? "monitor" : "map-marker-outline"} size={16} color={colors.onSurfaceSecondary} />
        <Txt size={13} color={colors.onSurfaceSecondary} numberOfLines={1} style={{ flex: 1 }}>
          {remote ? a.platform || "أونلاين" : [a.city, a.district].filter(Boolean).join(" • ")}
        </Txt>
      </View>

      <View style={s.footer}>
        <View style={s.track}>
          <View style={[s.fill, { width: `${pct * 100}%`, backgroundColor: a.is_full ? colors.warning : colors.brandPrimary }]} />
        </View>
        <Txt weight="bold" size={13} color={a.is_full ? colors.warning : colors.onSurface} testID={`${testID ?? `activity-card-${a.id}`}-count`}>
          {a.participants_count}/{a.max_participants} {a.is_full ? "• مكتملة" : ""}
        </Txt>
      </View>
    </Pressable>
  );
}

const useStyles = makeStyles((c) => ({
  card: {
    backgroundColor: c.surfaceSecondary,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: c.border,
    padding: 16,
    gap: 8,
  },
  top: { flexDirection: ROW, alignItems: "center", gap: 12, marginBottom: 4 },
  badge: {
    flexDirection: ROW,
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    height: 24,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: c.brandSecondary,
  },
  meta: { flexDirection: ROW, alignItems: "center", gap: 8 },
  footer: { flexDirection: ROW, alignItems: "center", gap: 12, marginTop: 4 },
  track: { flex: 1, height: 6, borderRadius: 3, backgroundColor: c.surfaceTertiary, overflow: "hidden", flexDirection: ROW },
  fill: { height: 6, borderRadius: 3 },
}));
