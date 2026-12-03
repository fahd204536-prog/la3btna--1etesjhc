import { router } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, User } from "@/src/api";
import { useAuth } from "@/src/auth";
import { CodeInput, PasswordChecklist, strongPassword } from "@/src/components/auth/AuthBits";
import { makeStyles, useTheme } from "@/src/theme";
import { useToast } from "@/src/toast";
import { Button, Icon, Input, ScreenBackground, ScreenHeader, Txt, L } from "@/src/ui";

function Card({ title, icon, children, testID }: { title: string; icon: "lock-reset" | "email-edit-outline"; children: React.ReactNode; testID: string }) {
  const { colors } = useTheme();
  const s = useStyles();
  return (
    <View style={s.card} testID={testID}>
      <View style={{ flexDirection: L.ROW, alignItems: "center", gap: 8 }}>
        <Icon name={icon} size={22} color={colors.brand} />
        <Txt weight="bold" size={17}>{title}</Txt>
      </View>
      {children}
    </View>
  );
}

export default function Security() {
  const { colors } = useTheme();
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const { user, setUser } = useAuth();
  const [pw, setPw] = useState({ current: "", next: "" });
  const [em, setEm] = useState({ email: "", password: "", code: "", sent: false });
  const [busy, setBusy] = useState<"" | "pw" | "em">("");
  const [err, setErr] = useState({ pw: "", em: "" });

  const changePw = async () => {
    setBusy("pw");
    setErr((e) => ({ ...e, pw: "" }));
    try {
      await api("/auth/change-password", { method: "POST", body: { current_password: pw.current, new_password: pw.next } });
      toast("تم تغيير كلمة المرور");
      setPw({ current: "", next: "" });
    } catch (e: any) {
      setErr((x) => ({ ...x, pw: e.message }));
    } finally {
      setBusy("");
    }
  };
  const sendEmailCode = async () => {
    setBusy("em");
    setErr((e) => ({ ...e, em: "" }));
    try {
      await api("/auth/email/change", { method: "POST", body: { new_email: em.email.trim(), password: em.password } });
      setEm((x) => ({ ...x, sent: true, code: "" }));
    } catch (e: any) {
      setErr((x) => ({ ...x, em: e.message }));
    } finally {
      setBusy("");
    }
  };
  const verifyEmail = async () => {
    setBusy("em");
    setErr((e) => ({ ...e, em: "" }));
    try {
      const u = await api<User>("/auth/email/verify", { method: "POST", body: { code: em.code } });
      setUser(u);
      toast("تم تحديث بريدك الإلكتروني");
      setEm({ email: "", password: "", code: "", sent: false });
    } catch (e: any) {
      setErr((x) => ({ ...x, em: e.message }));
    } finally {
      setBusy("");
    }
  };
  if (!user) return null;
  return (
    <View style={s.root}>
      <ScreenBackground variant="silk" />
      <ScreenHeader title="الأمان" subtitle={user.email} onBack={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)/profile"))} />
      <KeyboardAwareScrollView bottomOffset={24} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: insets.bottom + 24 }}>
        <Card title="تغيير كلمة المرور" icon="lock-reset" testID="change-password-card">
          <Input testID="current-password-input" label="كلمة المرور الحالية" secureTextEntry value={pw.current} onChangeText={(v) => setPw({ ...pw, current: v })} />
          <Input testID="new-password-input" label="كلمة المرور الجديدة" secureTextEntry value={pw.next} onChangeText={(v) => setPw({ ...pw, next: v })} />
          <PasswordChecklist value={pw.next} testID="change-pw-checklist" />
          {err.pw ? <Txt testID="change-password-error" size={13} color={colors.error}>{err.pw}</Txt> : null}
          <Button testID="change-password-submit" title="حفظ كلمة المرور" loading={busy === "pw"} disabled={!pw.current || !strongPassword(pw.next)} onPress={changePw} />
        </Card>

        <Card title="تغيير البريد الإلكتروني" icon="email-edit-outline" testID="change-email-card">
          {!em.sent ? (
            <>
              <Input testID="new-email-input" label="البريد الجديد" autoCapitalize="none" keyboardType="email-address" value={em.email} onChangeText={(v) => setEm({ ...em, email: v })} />
              <Input testID="email-password-input" label="كلمة المرور الحالية" secureTextEntry value={em.password} onChangeText={(v) => setEm({ ...em, password: v })} />
              {err.em ? <Txt testID="change-email-error" size={13} color={colors.error}>{err.em}</Txt> : null}
              <Button testID="change-email-send" title="أرسل رمز التحقق للبريد الجديد" loading={busy === "em"} disabled={!em.email.includes("@") || !em.password} onPress={sendEmailCode} />
            </>
          ) : (
            <>
              <Txt size={13} color={colors.onSurfaceSecondary}>أرسلنا رمزاً من 6 أرقام إلى {em.email.trim()} — صالح 10 دقائق.</Txt>
              <CodeInput testID="email-code-input" value={em.code} onChange={(v) => setEm({ ...em, code: v })} />
              {err.em ? <Txt testID="change-email-error" size={13} color={colors.error}>{err.em}</Txt> : null}
              <Button testID="change-email-verify" title="تأكيد البريد الجديد" loading={busy === "em"} disabled={em.code.length !== 6} onPress={verifyEmail} />
              <Button testID="change-email-resend" title="إعادة الإرسال" variant="ghost" small onPress={sendEmailCode} />
            </>
          )}
        </Card>
      </KeyboardAwareScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  card: { gap: 12, padding: 16, borderRadius: 18, borderWidth: 1, borderColor: c.border, backgroundColor: c.surfaceSecondary },
}));
