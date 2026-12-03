import { router, useLocalSearchParams } from "expo-router";
import { trAuto } from "@/src/i18n";
import { useState } from "react";
import { View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "@/src/api";
import { makeStyles, useTheme } from "@/src/theme";
import { useToast } from "@/src/toast";
import { Button, Chip, Input, ScreenBackground, ScreenHeader, Txt, L } from "@/src/ui";

const REASONS = [
  { key: "no_show", label: "لم يحضر" },
  { key: "behavior", label: "سلوك سيء" },
  { key: "late", label: "تأخر" },
  { key: "other", label: "أخرى" },
];

export default function Report() {
  const { user_id, activity_id, name } = useLocalSearchParams<{ user_id: string; activity_id?: string; name?: string }>();
  const { colors } = useTheme();
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const [reason, setReason] = useState("");
  const [desc, setDesc] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!reason) return toast("اختر سبب الشكوى", "error");
    setBusy(true);
    try {
      await api("/complaints", { method: "POST", body: { target_id: user_id, reason, description: desc.trim(), activity_id: activity_id || null } });
      toast("تم إرسال الشكوى لإدارة لعبتنا");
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
      <ScreenHeader title="إبلاغ / شكوى" subtitle={name} onBack={() => router.back()} />
      <KeyboardAwareScrollView bottomOffset={24} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: insets.bottom + 24 }}>
        <Txt weight="semi" size={14}>
          سبب الشكوى
        </Txt>
        <View style={{ flexDirection: L.ROW, flexWrap: "wrap", gap: 8 }}>
          {REASONS.map((r) => (
            <Chip key={r.key} tall testID={`report-reason-${r.key}`} label={r.label} selected={reason === r.key} onPress={() => setReason(r.key)} />
          ))}
        </View>
        <Input testID="report-description" label="الوصف" multiline value={desc} onChangeText={setDesc} maxLength={1000} placeholder={trAuto("اشرح ما حدث")} />
        {activity_id ? (
          <Txt size={12} color={colors.muted}>
            ستُربط الشكوى بالفعالية الحالية.
          </Txt>
        ) : null}
        <Txt size={12} color={colors.muted}>
          تُراجع الإدارة الشكاوى وتتخذ القرار المناسب. لا يتم أي إيقاف تلقائي.
        </Txt>
        <Button testID="report-submit" title="إرسال الشكوى" icon="send-outline" loading={busy} onPress={submit} />
      </KeyboardAwareScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({ root: { flex: 1, backgroundColor: c.surface } }));
