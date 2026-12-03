import { useEffect, useState } from "react";
import { tr } from "@/src/i18n";
import { Pressable, TextInput, View } from "react-native";

import { api } from "@/src/api";
import { makeStyles, useTheme } from "@/src/theme";
import { FONT, Icon, Txt, L } from "@/src/ui";

export const PW_RULES = [
  { key: "len", label: tr("8 أحرف على الأقل", "At least 8 characters"), test: (p: string) => p.length >= 8 },
  { key: "letter", label: tr("تحتوي على حروف", "Contains letters"), test: (p: string) => /[A-Za-z\u0600-\u06FF]/.test(p) },
  { key: "digit", label: tr("تحتوي على أرقام", "Contains numbers"), test: (p: string) => /\d/.test(p) },
];
export const strongPassword = (p: string) => PW_RULES.every((r) => r.test(p));

// Live Arabic checklist for the strong-password rule.
export function PasswordChecklist({ value, testID = "pw-checklist" }: { value: string; testID?: string }) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: 4 }} testID={testID}>
      {PW_RULES.map((r) => {
        const ok = r.test(value);
        return (
          <View key={r.key} style={{ flexDirection: L.ROW, alignItems: "center", gap: 6 }} testID={`${testID}-${r.key}-${ok ? "ok" : "no"}`}>
            <Icon name={ok ? "check-circle" : "circle-outline"} size={16} color={ok ? colors.success : colors.muted} />
            <Txt size={12} color={ok ? colors.success : colors.muted}>{r.label}</Txt>
          </View>
        );
      })}
    </View>
  );
}

export function CodeInput({ value, onChange, testID }: { value: string; onChange: (v: string) => void; testID: string }) {
  const s = useStyles();
  const { colors } = useTheme();
  return (
    <TextInput
      testID={testID}
      value={value}
      onChangeText={(v) => onChange(v.replace(/\D/g, "").slice(0, 6))}
      keyboardType="number-pad"
      textContentType="oneTimeCode"
      autoComplete="one-time-code"
      maxLength={6}
      placeholder="••••••"
      placeholderTextColor={colors.muted}
      style={s.code}
    />
  );
}

// Countdown + «إعادة الإرسال» (server enforces 60s too).
export function ResendCode({ email, purpose, initial = 60, testID = "otp-resend" }: { email: string; purpose: "signup" | "login" | "reset"; initial?: number; testID?: string }) {
  const { colors } = useTheme();
  const [left, setLeft] = useState(initial);
  const [msg, setMsg] = useState("");
  useEffect(() => {
    if (left <= 0) return;
    const t = setTimeout(() => setLeft((x) => x - 1), 1000);
    return () => clearTimeout(t);
  }, [left]);
  const resend = async () => {
    setMsg("");
    try {
      await api(purpose === "reset" ? "/auth/forgot" : "/auth/otp/resend", { method: "POST", body: purpose === "reset" ? { email } : { email, purpose } });
      setLeft(60);
      setMsg("أرسلنا رمزاً جديداً");
    } catch (e: any) {
      setMsg(e.message);
    }
  };
  return (
    <View style={{ alignItems: "center", gap: 4 }}>
      {left > 0 ? (
        <Txt size={13} color={colors.muted} testID={`${testID}-timer`}>{tr(`إعادة الإرسال بعد ${left} ث`, `Resend in ${left}s`)}</Txt>
      ) : (
        <Pressable testID={testID} onPress={resend} hitSlop={8}>
          <Txt weight="bold" size={14} color={colors.brand}>{tr("إعادة إرسال الرمز", "Resend code")}</Txt>
        </Pressable>
      )}
      {msg ? <Txt size={12} color={colors.onSurfaceSecondary}>{msg}</Txt> : null}
    </View>
  );
}

export function OtpHeader({ email, title }: { email: string; title: string }) {
  const { colors } = useTheme();
  return (
    <View style={{ alignItems: "center", gap: 6 }}>
      <Icon name="email-lock-outline" size={40} color={colors.brand} />
      <Txt weight="bold" size={20}>{title}</Txt>
      <Txt size={13} color={colors.onSurfaceSecondary} style={{ textAlign: "center" }}>
        {tr(`أرسلنا رمزاً من 6 أرقام إلى ${email} — صالح لمدة 10 دقائق`, `We sent a 6-digit code to ${email} — valid for 10 minutes`)}
      </Txt>
    </View>
  );
}

export function RememberDevice({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  const { colors } = useTheme();
  return (
    <Pressable testID="otp-remember-device" onPress={() => onChange(!value)} style={{ flexDirection: L.ROW, alignItems: "center", gap: 8, minHeight: 44 }}>
      <Icon name={value ? "checkbox-marked" : "checkbox-blank-outline"} size={22} color={colors.brand} />
      <Txt size={14}>{tr("تذكّر هذا الجهاز 30 يوماً", "Remember this device for 30 days")}</Txt>
    </Pressable>
  );
}

const useStyles = makeStyles((c) => ({
  code: {
    height: 60,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: c.borderStrong,
    backgroundColor: c.surfaceSecondary,
    color: c.brand,
    fontFamily: FONT.bold,
    fontSize: 28,
    letterSpacing: 10,
    textAlign: "center",
    writingDirection: "ltr",
  },
}));
