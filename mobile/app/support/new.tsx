import { useQueryClient } from "@tanstack/react-query";
import Constants from "expo-constants";
import { router } from "expo-router";
import { useState } from "react";
import { Platform, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "@/src/api";
import { trAuto } from "@/src/i18n";
import { SUPPORT_CATEGORIES, SupportTicket } from "@/src/support";
import { makeStyles, useTheme } from "@/src/theme";
import { useToast } from "@/src/toast";
import { Button, Chip, Input, ScreenBackground, ScreenHeader, Txt, L } from "@/src/ui";

export default function NewTicket() {
  const { colors } = useTheme();
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const qc = useQueryClient();
  const [category, setCategory] = useState("");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!category) return toast("اختر نوع المشكلة", "error");
    if (subject.trim().length < 3) return toast("اكتب عنواناً واضحاً", "error");
    if (message.trim().length < 5) return toast("اشرح المشكلة بتفصيل أكثر", "error");
    setBusy(true);
    try {
      const t = await api<SupportTicket>("/support/tickets", {
        method: "POST",
        body: { category, subject: subject.trim(), message: message.trim(), app_version: Constants.expoConfig?.version ?? null, platform: Platform.OS },
      });
      qc.invalidateQueries({ queryKey: ["support-tickets"] });
      toast("وصلتنا رسالتك، بنرد عليك هنا وبيوصلك إشعار");
      router.replace(`/support/${t.id}`);
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={s.root}>
      <ScreenBackground variant="silk" />
      <ScreenHeader title="تواصل معنا" onBack={() => router.back()} />
      <KeyboardAwareScrollView bottomOffset={24} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: insets.bottom + 24 }}>
        <Txt weight="semi" size={14}>نوع المشكلة</Txt>
        <View style={{ flexDirection: L.ROW, flexWrap: "wrap", gap: 8 }}>
          {SUPPORT_CATEGORIES.map((c) => (
            <Chip key={c.key} tall testID={`support-cat-${c.key}`} label={c.label} selected={category === c.key} onPress={() => setCategory(c.key)} />
          ))}
        </View>
        <Input testID="support-subject" label="العنوان" value={subject} onChangeText={setSubject} maxLength={120} placeholder={trAuto("مثال: ما وصلني رمز التحقق")} />
        <Input testID="support-message" label="التفاصيل" multiline value={message} onChangeText={setMessage} maxLength={3000} placeholder={trAuto("اشرح وش صار معك")} style={{ minHeight: 120, textAlignVertical: "top" }} />
        <Txt size={12} color={colors.muted}>لا تكتب كلمة المرور أو بيانات البطاقة في الرسالة.</Txt>
        <Button testID="support-submit" title="إرسال" icon="send-outline" loading={busy} onPress={submit} />
      </KeyboardAwareScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({ root: { flex: 1, backgroundColor: c.surface } }));
