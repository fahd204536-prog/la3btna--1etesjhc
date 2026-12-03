import { router } from "expo-router";
import { useState } from "react";
import { ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, User } from "@/src/api";
import { useAuth } from "@/src/auth";
import { useGames } from "@/src/hooks";
import { LEVELS } from "@/src/levels";
import { makeStyles, useTheme } from "@/src/theme";
import { useToast } from "@/src/toast";
import { Button, Chip, GameIcon, HScroll, ScreenBackground, ScreenHeader, Txt, L } from "@/src/ui";

// «مستوياتي»: optional level per game (shown to organizers on join requests)
export default function Levels() {
  const { colors } = useTheme();
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const { user, setUser } = useAuth();
  const { data: games } = useGames();
  const [lv, setLv] = useState<Record<string, string>>((user && user.levels) || {});
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      setUser(await api<User>("/me/levels", { method: "PUT", body: { levels: lv } }));
      toast("تم حفظ مستوياتك");
      router.back();
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={s.root}>
      <ScreenBackground variant="silk" />
      <ScreenHeader title="مستوياتي" subtitle="اختر مستواك في كل لعبة (اختياري)" onBack={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)/profile"))} />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: insets.bottom + 24 }}>
        {(games ?? []).map((g) => (
          <View key={g.key} style={s.card} testID={`level-row-${g.key}`}>
            <View style={{ flexDirection: L.ROW, alignItems: "center", gap: 10 }}>
              <GameIcon icon={g.icon} size={36} />
              <Txt weight="bold" size={15} style={{ flex: 1 }}>{g.name}</Txt>
            </View>
            <HScroll contentContainerStyle={{ gap: 8 }}>
              <Chip
                testID={`level-${g.key}-none`}
                label="بدون"
                selected={!lv[g.key]}
                onPress={() => setLv(({ [g.key]: _, ...rest }) => rest)}
              />
              {LEVELS.map((l) => (
                <Chip key={l.key} testID={`level-${g.key}-${l.key}`} label={l.label} selected={lv[g.key] === l.key} onPress={() => setLv({ ...lv, [g.key]: l.key })} />
              ))}
            </HScroll>
          </View>
        ))}
        <Txt size={12} color={colors.muted}>يظهر مستواك للمنظم مع طلب الانضمام، والمنظم يقرر القبول.</Txt>
        <Button testID="levels-save" title="حفظ" icon="content-save-outline" loading={busy} onPress={save} />
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  card: { gap: 10, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: c.border, backgroundColor: c.surfaceSecondary },
}));
