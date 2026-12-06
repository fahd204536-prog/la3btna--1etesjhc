import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, User } from "@/src/api";
import { useAuth } from "@/src/auth";
import { Avatar } from "@/src/components/Avatar";
import { tr } from "@/src/i18n";
import { CodeInput, PasswordChecklist, strongPassword } from "@/src/components/auth/AuthBits";
import { makeStyles, useTheme } from "@/src/theme";
import { useToast } from "@/src/toast";
import { Button, Icon, IconName, Input, ScreenBackground, ScreenHeader, Txt, L } from "@/src/ui";

function Card({ title, icon, children, testID }: { title: string; icon: IconName; children: React.ReactNode; testID: string }) {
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
  const { user, setUser, logout, replaceToken } = useAuth();
  const qc = useQueryClient();
  const blocks = useQuery({ queryKey: ["blocks"], queryFn: () => api<{ id: string; name: string; photo: string }[]>("/me/blocks") });
  const [del, setDel] = useState({ password: "", sure: false, busy: false, err: "" });
  const unblock = async (id: string) => {
    try {
      await api(`/users/${id}/block`, { method: "DELETE" });
      qc.invalidateQueries({ queryKey: ["blocks"] });
      qc.invalidateQueries({ queryKey: ["user-profile", id] });
    } catch (e: any) {
      toast(e.message, "error");
    }
  };
  const deleteAccount = async () => {
    setDel((d) => ({ ...d, busy: true, err: "" }));
    try {
      await api("/me/delete", { method: "POST", body: { password: del.password } });
      toast(tr("تم حذف حسابك", "Your account was deleted"));
      await logout();
    } catch (e: any) {
      setDel((d) => ({ ...d, busy: false, err: e.message }));
    }
  };
  const [pw, setPw] = useState({ current: "", next: "" });
  const [em, setEm] = useState({ email: "", password: "", code: "", sent: false });
  const [busy, setBusy] = useState<"" | "pw" | "em">("");
  const [err, setErr] = useState({ pw: "", em: "" });

  const changePw = async () => {
    setBusy("pw");
    setErr((e) => ({ ...e, pw: "" }));
    try {
      const r = await api<{ ok: boolean; token?: string }>("/auth/change-password", { method: "POST", body: { current_password: pw.current, new_password: pw.next } });
      if (r.token) await replaceToken(r.token); // other devices are signed out; this one stays signed in
      toast(tr("تم تغيير كلمة المرور — سُجّل خروج أجهزتك الأخرى", "Password changed — your other devices were signed out"));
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

        <Card title={tr("المستخدمون المحظورون", "Blocked users")} icon="account-cancel-outline" testID="blocked-users-card">
          {!blocks.data?.length ? (
            <Txt size={13} color={colors.onSurfaceSecondary}>{tr("ما حظرت أحد. تقدر تحظر أي مستخدم من صفحة ملفه.", "You haven't blocked anyone. Block a user from their profile.")}</Txt>
          ) : (
            blocks.data.map((b) => (
              <View key={b.id} style={{ flexDirection: L.ROW, alignItems: "center", gap: 10 }} testID={`blocked-${b.id}`}>
                <Avatar name={b.name} photo={b.photo} size={36} />
                <Txt weight="semi" style={{ flex: 1 }}>{b.name}</Txt>
                <Button testID={`unblock-${b.id}`} title={tr("إلغاء الحظر", "Unblock")} variant="ghost" small onPress={() => unblock(b.id)} />
              </View>
            ))
          )}
        </Card>

        <Card title={tr("حذف الحساب", "Delete account")} icon="delete-forever-outline" testID="delete-account-card">
          <Txt size={13} color={colors.onSurfaceSecondary}>
            {tr(
              "يُحذف اسمك وبريدك وصورتك وبياناتك الشخصية نهائياً، وتُلغى أنشطتك القادمة وتخرج من الأنشطة اللي انضممت لها. رصيدك يضيع، ورسوم الجدية غير المسددة تبقى مرتبطة ببريدك إذا سجلت فيه مرة ثانية. لا يمكن التراجع عن الحذف.",
              "Your name, email, photo and personal data are permanently removed, your upcoming activities are cancelled and you leave the ones you joined. Your credit is lost, and unpaid confirmation fees stay linked to your email if you sign up with it again. This cannot be undone.",
            )}
          </Txt>
          <Input testID="delete-password-input" label={tr("كلمة المرور الحالية", "Current password")} secureTextEntry value={del.password} onChangeText={(v) => setDel({ ...del, password: v })} />
          <Pressable testID="delete-confirm-toggle" onPress={() => setDel({ ...del, sure: !del.sure })} style={{ flexDirection: L.ROW, alignItems: "center", gap: 8 }}>
            <Icon name={del.sure ? "checkbox-marked" : "checkbox-blank-outline"} size={22} color={del.sure ? colors.error : colors.muted} />
            <Txt size={14} style={{ flex: 1 }}>{tr("أفهم أن حذف الحساب نهائي", "I understand deletion is permanent")}</Txt>
          </Pressable>
          {del.err ? <Txt testID="delete-account-error" size={13} color={colors.error}>{del.err}</Txt> : null}
          <Button testID="delete-account-submit" title={tr("حذف حسابي نهائياً", "Delete my account")} icon="delete-forever-outline" variant="danger" loading={del.busy} disabled={!del.password || !del.sure} onPress={deleteAccount} />
        </Card>
      </KeyboardAwareScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  card: { gap: 12, padding: 16, borderRadius: 18, borderWidth: 1, borderColor: c.border, backgroundColor: c.surfaceSecondary },
}));
