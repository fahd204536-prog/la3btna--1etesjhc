import { Image } from "expo-image";
import { isEn, tr } from "@/src/i18n";
import { Redirect, router } from "expo-router";
import { useEffect, useState } from "react";
import { storage } from "@/src/utils/storage";
import { Pressable, TextInput, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "@/src/api";
import { OtpChallenge, REF_KEY, useAuth } from "@/src/auth";
import { CodeInput, OtpHeader, PasswordChecklist, RememberDevice, ResendCode, strongPassword } from "@/src/components/auth/AuthBits";
import { PledgeCheckbox } from "@/src/components/Pledge";
import { openLegal } from "@/src/legal";
import { ageFromIso, DobField, dobToIso, GenderField } from "@/src/components/ProfileFields";
import { makeStyles, useTheme } from "@/src/theme";
import { Button, FONT, Icon, IconName, ScreenBackground, Segmented, Txt, L } from "@/src/ui";

function Field({ icon, testID, ...p }: { icon: IconName; testID: string } & React.ComponentProps<typeof TextInput>) {
  const { colors } = useTheme();
  const s = useStyles();
  return (
    <View style={s.field}>
      <Icon name={icon} size={20} color={colors.muted} />
      <TextInput testID={testID} placeholderTextColor={colors.muted} style={s.input} {...p} />
    </View>
  );
}

export default function AuthScreen() {
  const { user, login, register, verifyOtp } = useAuth();
  const { colors } = useTheme();
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [dob, setDob] = useState({ y: "", m: "", d: "" });
  const [gender, setGender] = useState<"" | "male" | "female">("");
  const [pledge, setPledge] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  // email-code steps
  const [otp, setOtp] = useState<OtpChallenge | null>(null);
  const [code, setCode] = useState("");
  const [remember, setRemember] = useState(true);
  const [forgot, setForgot] = useState<"" | "email" | "code">("");
  const [newPw, setNewPw] = useState("");
  const [info, setInfo] = useState("");
  const [refCode, setRefCode] = useState("");
  useEffect(() => {
    storage.getItem<string | null>(REF_KEY, null).then((r) => {
      if (r) {
        setRefCode(r);
        setMode("signup");
      }
    });
  }, []);

  if (user) return <Redirect href="/(tabs)" />;

  const submit = async () => {
    setError("");
    if (mode === "signup" && name.trim().length < 2) return setError("أدخل اسمك");
    if (!email.includes("@")) return setError("أدخل بريداً إلكترونياً صحيحاً");
    if (mode === "signup" && !strongPassword(password)) return setError("كلمة المرور يجب أن تكون 8 أحرف على الأقل وتحتوي على حروف وأرقام");
    if (!password) return setError("أدخل كلمة المرور");
    const dobIso = dobToIso(dob);
    if (mode === "signup") {
      const age = ageFromIso(dobIso);
      if (!dobIso) return setError("اختر تاريخ ميلاد صحيح");
      if (age === null || age < 6 || age > 100) return setError("العمر يجب أن يكون بين 6 و 100 سنة");
      if (!gender) return setError("اختر الجنس");
      if (!pledge) return setError("يجب الموافقة على التعهد لإنشاء الحساب");
    }
    setLoading(true);
    try {
      const ch = mode === "login" ? await login(email, password) : await register(name.trim(), email, password, dobIso!, gender as "male" | "female", pledge, refCode.trim());
      if (ch) {
        setOtp(ch);
        setCode("");
      }
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  const run = async (fn: () => Promise<void>) => {
    setError("");
    setLoading(true);
    try {
      await fn();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };
  const verify = () => run(() => verifyOtp(otp!.email, otp!.purpose, code, otp!.purpose === "login" && remember));
  const sendReset = () =>
    run(async () => {
      if (!email.includes("@")) throw new Error("أدخل بريداً إلكترونياً صحيحاً");
      await api("/auth/forgot", { method: "POST", body: { email: email.trim() } });
      setForgot("code");
      setCode("");
    });
  const doReset = () =>
    run(async () => {
      await api("/auth/reset", { method: "POST", body: { email: email.trim(), code, new_password: newPw } });
      setForgot("");
      setPassword("");
      setInfo("تم تغيير كلمة المرور — سجّل الدخول بكلمة المرور الجديدة");
    });
  const back = () => {
    setOtp(null);
    setForgot("");
    setError("");
  };
  const errorEl = error ? (
    <Txt testID="auth-error" size={13} color={colors.error}>
      {error}
    </Txt>
  ) : null;

  const step = otp ? (
    <View style={{ gap: 16, marginTop: 24 }} testID="otp-step">
      <OtpHeader email={otp.email} title={otp.purpose === "signup" ? tr("تأكيد البريد الإلكتروني", "Confirm your email") : tr("رمز الدخول", "Sign-in code")} />
      <CodeInput testID="otp-code-input" value={code} onChange={setCode} />
      {otp.purpose === "login" && <RememberDevice value={remember} onChange={setRemember} />}
      {errorEl}
      <Button testID="otp-verify-button" title={tr("تأكيد", "Confirm")} loading={loading} disabled={code.length !== 6} onPress={verify} />
      <ResendCode email={otp.email} purpose={otp.purpose} initial={otp.resend_in} />
      <Button testID="otp-back-button" title={tr("رجوع", "Back")} variant="ghost" small onPress={back} />
    </View>
  ) : forgot ? (
    <View style={{ gap: 14, marginTop: 24 }} testID="forgot-step">
      <Txt weight="bold" size={20} style={{ textAlign: "center" }}>{tr("نسيت كلمة المرور", "Forgot password")}</Txt>
      {forgot === "email" ? (
        <>
          <Field icon="email-outline" testID="forgot-email-input" placeholder={tr("البريد الإلكتروني", "Email")} value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" />
          {errorEl}
          <Button testID="forgot-send-button" title={tr("أرسل رمز التحقق", "Send verification code")} loading={loading} onPress={sendReset} />
        </>
      ) : (
        <>
          <OtpHeader email={email.trim()} title={tr("أدخل الرمز وكلمة المرور الجديدة", "Enter the code and your new password")} />
          <CodeInput testID="reset-code-input" value={code} onChange={setCode} />
          <Field icon="lock-outline" testID="reset-password-input" placeholder={tr("كلمة المرور الجديدة", "New password")} value={newPw} onChangeText={setNewPw} secureTextEntry />
          <PasswordChecklist value={newPw} testID="reset-pw-checklist" />
          {errorEl}
          <Button testID="reset-submit-button" title={tr("تغيير كلمة المرور", "Change password")} loading={loading} disabled={code.length !== 6 || !strongPassword(newPw)} onPress={doReset} />
          <ResendCode email={email.trim()} purpose="reset" testID="reset-resend" />
        </>
      )}
      <Button testID="forgot-back-button" title={tr("رجوع لتسجيل الدخول", "Back to sign in")} variant="ghost" small onPress={back} />
    </View>
  ) : null;

  return (
    <View style={s.root}>
      <ScreenBackground />
      <KeyboardAwareScrollView
        bottomOffset={24}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24, paddingHorizontal: 24, flexGrow: 1 }}
      >
        <View style={s.logoCard} testID="app-logo">
          <Image source={require("../assets/images/logo-wide.png")} style={s.logoImg} contentFit="contain" accessibilityLabel={tr("لعبتنا - نلقى بعض ونلعب", "Leabatna - meet up and play")} />
        </View>
        <View style={s.divider}>
          <View style={s.line} />
          <Txt weight="semi" size={12} color={colors.brand}>
            {tr("منصّة اللاعبين في المملكة", "The players' platform in Saudi Arabia")}
          </Txt>
          <View style={s.line} />
        </View>

        {step ?? (
        <>
        <Segmented
          testID="auth-mode"
          value={mode}
          onChange={(m) => {
            setMode(m);
            setError("");
          }}
          options={[
            { key: "login", label: tr("تسجيل الدخول", "Sign in") },
            { key: "signup", label: tr("حساب جديد", "New account") },
          ]}
        />

        <View style={{ gap: 12, marginTop: 24 }}>
          {mode === "signup" && <Field icon="account-outline" testID="auth-name-input" placeholder={tr("الاسم", "Name")} value={name} onChangeText={setName} />}
          <Field
            icon="email-outline"
            testID="auth-email-input"
            placeholder={tr("البريد الإلكتروني", "Email")}
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            keyboardType="email-address"
            autoComplete="email"
          />
          <View>
            <Field
              icon="lock-outline"
              testID="auth-password-input"
              placeholder={tr("كلمة المرور", "Password")}
              value={password}
              onChangeText={setPassword}
              secureTextEntry={!showPw}
              onSubmitEditing={submit}
            />
            <Pressable testID="auth-toggle-password" onPress={() => setShowPw((v) => !v)} style={[s.eye, isEn() ? { right: 14 } : { left: 14 }]} hitSlop={8}>
              <Icon name={showPw ? "eye-off-outline" : "eye-outline"} size={20} color={colors.muted} />
            </Pressable>
          </View>
          {mode === "signup" && <PasswordChecklist value={password} testID="signup-pw-checklist" />}
          {mode === "login" && (
            <Pressable testID="auth-forgot-link" onPress={() => { setForgot("email"); setError(""); setInfo(""); }} hitSlop={8} style={{ alignSelf: "flex-start" }}>
              <Txt size={13} weight="semi" color={colors.brand}>{tr("نسيت كلمة المرور؟", "Forgot password?")}</Txt>
            </Pressable>
          )}
          <Pressable testID="auth-advertise-link" onPress={() => router.push("/advertise")} hitSlop={8} style={{ alignSelf: "center" }}>
            <Txt size={12} color={colors.muted}>{tr("أعلن معنا", "Advertise with us")}</Txt>
          </Pressable>
          {info ? <Txt testID="auth-info" size={13} color={colors.success}>{info}</Txt> : null}
          {mode === "signup" && (
            <>
              <DobField testID="auth-dob" value={dob} onChange={setDob} />
              <GenderField testID="auth-gender" value={gender} onChange={setGender} />
              <Field icon="gift-outline" testID="auth-ref-input" placeholder={tr("كود الدعوة (اختياري)", "Invite code (optional)")} value={refCode} onChangeText={setRefCode} autoCapitalize="characters" />
              <PledgeCheckbox checked={pledge} onChange={setPledge} />
              <Txt size={12} color={colors.muted} style={{ textAlign: "center" }}>
                {tr("بإنشاء الحساب توافق على ", "By creating an account you agree to the ")}
                <Txt testID="auth-terms-link" size={12} weight="semi" color={colors.brand} onPress={() => openLegal("terms")}>{tr("شروط الاستخدام", "Terms of use")}</Txt>
                {tr(" و", " and ")}
                <Txt testID="auth-privacy-link" size={12} weight="semi" color={colors.brand} onPress={() => openLegal("privacy")}>{tr("سياسة الخصوصية", "Privacy policy")}</Txt>
              </Txt>
            </>
          )}
          {error ? (
            <Txt testID="auth-error" size={13} color={colors.error}>
              {error}
            </Txt>
          ) : null}
          <Button
            testID="auth-submit-button"
            title={mode === "login" ? tr("دخول", "Sign in") : tr("إنشاء الحساب", "Create account")}
            loading={loading}
            onPress={submit}
            style={{ marginTop: 8 }}
          />
        </View>
        </>
        )}
      </KeyboardAwareScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  logoCard: {
    backgroundColor: c.logoSurface,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: c.borderStrong,
    paddingVertical: 8,
    alignItems: "center",
  },
  logoImg: { width: "48%", aspectRatio: 544 / 690 },
  divider: { flexDirection: L.ROW, alignItems: "center", gap: 12, marginVertical: 24 },
  line: { flex: 1, height: 1, backgroundColor: c.border },
  field: {
    height: 54,
    borderRadius: 12,
    backgroundColor: c.surfaceSecondary,
    borderWidth: 1,
    borderColor: c.border,
    flexDirection: L.ROW,
    alignItems: "center",
    paddingHorizontal: 14,
    gap: 10,
  },
  input: { flex: 1, height: "100%", color: c.onSurface, fontFamily: FONT.regular, fontSize: 15, textAlign: L.ALIGN },
  eye: { position: "absolute", top: 17 },
}));
