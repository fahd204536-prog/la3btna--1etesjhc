import { useQuery } from "@tanstack/react-query";
import { tr } from "@/src/i18n";
import { useState } from "react";
import { Modal, Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "@/src/api";
import { useAuth } from "@/src/auth";
import { makeStyles, useTheme } from "@/src/theme";
import { useToast } from "@/src/toast";
import { Button, Icon, Txt, L } from "@/src/ui";

export function PledgeCheckbox({ checked, onChange, text }: { checked: boolean; onChange: (v: boolean) => void; text?: string }) {
  const { colors } = useTheme();
  const s = useStyles();
  const q = useQuery({ queryKey: ["pledge"], queryFn: () => api<{ text: string }>("/pledge"), enabled: !text });
  return (
    <Pressable testID="pledge-checkbox" onPress={() => onChange(!checked)} style={[s.box, checked && { borderColor: colors.brand }]} accessibilityRole="checkbox" accessibilityState={{ checked }}>
      <Icon name={checked ? "checkbox-marked" : "checkbox-blank-outline"} size={24} color={checked ? colors.brand : colors.muted} />
      <View style={{ flex: 1, gap: 4 }}>
        <Txt weight="bold" size={13} color={colors.brand}>
          التعهد
        </Txt>
        <Txt size={13} testID="pledge-text" style={{ lineHeight: 22 }}>
          {text ?? q.data?.text ?? "..."}
        </Txt>
      </View>
    </Pressable>
  );
}

// Blocks the app until the signed-in user accepts the current pledge version.
export function PledgeGate() {
  const { colors } = useTheme();
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const { user, refresh, logout } = useAuth();
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!user || !user.pledge_required) return null;
  const accept = async () => {
    setBusy(true);
    try {
      await api("/auth/pledge", { method: "POST" });
      await refresh();
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal visible animationType="fade" transparent statusBarTranslucent>
      <View style={[s.scrim, { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 }]}>
        <View style={s.sheet} testID="pledge-gate">
          <Icon name="shield-check-outline" size={40} color={colors.brand} />
          <Txt weight="bold" size={20}>
            تعهد مجتمع لعبتنا
          </Txt>
          <Txt size={13} color={colors.onSurfaceSecondary}>
            للمتابعة، اقرأ التعهد ووافق عليه.
          </Txt>
          <PledgeCheckbox checked={checked} onChange={setChecked} text={tr(user.pledge_text, user.pledge_text_en || user.pledge_text)} />
          <Button testID="pledge-accept" title="أوافق وأتابع" icon="check" disabled={!checked} loading={busy} onPress={accept} style={{ alignSelf: "stretch" }} />
          <Button testID="pledge-logout" title="تسجيل الخروج" variant="ghost" small onPress={logout} />
        </View>
      </View>
    </Modal>
  );
}

const useStyles = makeStyles((c) => ({
  box: { flexDirection: L.ROW, gap: 10, padding: 12, borderRadius: 14, borderWidth: 1, borderColor: c.border, backgroundColor: c.surfaceSecondary, alignItems: "flex-start" },
  scrim: { flex: 1, backgroundColor: c.scrim, justifyContent: "center", paddingHorizontal: 20 },
  sheet: { gap: 12, padding: 20, borderRadius: 20, borderWidth: 1, borderColor: c.borderStrong, backgroundColor: c.surface, alignItems: "center" },
}));
