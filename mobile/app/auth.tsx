import { Image } from "expo-image";
import { Redirect } from "expo-router";
import { useState } from "react";
import { Pressable, TextInput, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useAuth } from "@/src/auth";
import { PledgeCheckbox } from "@/src/components/Pledge";
import { ageFromIso, DobField, dobToIso, GenderField } from "@/src/components/ProfileFields";
import { makeStyles, useTheme } from "@/src/theme";
import { Button, FONT, Icon, IconName, ROW, ScreenBackground, Segmented, Txt } from "@/src/ui";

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
  const { user, login, register } = useAuth();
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

  if (user) return <Redirect href="/(tabs)" />;

  const submit = async () => {
    setError("");
    if (mode === "signup" && name.trim().length < 2) return setError("أدخل اسمك");
    if (!email.includes("@")) return setError("أدخل بريداً إلكترونياً صحيحاً");
    if (password.length < 6) return setError("كلمة المرور 6 أحرف على الأقل");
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
      if (mode === "login") await login(email, password);
      else await register(name.trim(), email, password, dobIso!, gender as "male" | "female", pledge);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={s.root}>
      <ScreenBackground />
      <KeyboardAwareScrollView
        bottomOffset={24}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24, paddingHorizontal: 24, flexGrow: 1 }}
      >
        <View style={s.logoCard} testID="app-logo">
          <Image source={require("../assets/images/logo-wide.png")} style={s.logoImg} contentFit="contain" accessibilityLabel="لعبتنا - نلقى بعض ونلعب" />
        </View>
        <View style={s.divider}>
          <View style={s.line} />
          <Txt weight="semi" size={12} color={colors.brand}>
            منصّة اللاعبين في المملكة
          </Txt>
          <View style={s.line} />
        </View>

        <Segmented
          testID="auth-mode"
          value={mode}
          onChange={(m) => {
            setMode(m);
            setError("");
          }}
          options={[
            { key: "login", label: "تسجيل الدخول" },
            { key: "signup", label: "حساب جديد" },
          ]}
        />

        <View style={{ gap: 12, marginTop: 24 }}>
          {mode === "signup" && <Field icon="account-outline" testID="auth-name-input" placeholder="الاسم" value={name} onChangeText={setName} />}
          <Field
            icon="email-outline"
            testID="auth-email-input"
            placeholder="البريد الإلكتروني"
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
              placeholder="كلمة المرور"
              value={password}
              onChangeText={setPassword}
              secureTextEntry={!showPw}
              onSubmitEditing={submit}
            />
            <Pressable testID="auth-toggle-password" onPress={() => setShowPw((v) => !v)} style={s.eye} hitSlop={8}>
              <Icon name={showPw ? "eye-off-outline" : "eye-outline"} size={20} color={colors.muted} />
            </Pressable>
          </View>
          {mode === "signup" && (
            <>
              <DobField testID="auth-dob" value={dob} onChange={setDob} />
              <GenderField testID="auth-gender" value={gender} onChange={setGender} />
              <PledgeCheckbox checked={pledge} onChange={setPledge} />
            </>
          )}
          {error ? (
            <Txt testID="auth-error" size={13} color={colors.error}>
              {error}
            </Txt>
          ) : null}
          <Button
            testID="auth-submit-button"
            title={mode === "login" ? "دخول" : "إنشاء الحساب"}
            loading={loading}
            onPress={submit}
            style={{ marginTop: 8 }}
          />
        </View>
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
  divider: { flexDirection: ROW, alignItems: "center", gap: 12, marginVertical: 24 },
  line: { flex: 1, height: 1, backgroundColor: c.border },
  field: {
    height: 54,
    borderRadius: 12,
    backgroundColor: c.surfaceSecondary,
    borderWidth: 1,
    borderColor: c.border,
    flexDirection: ROW,
    alignItems: "center",
    paddingHorizontal: 14,
    gap: 10,
  },
  input: { flex: 1, height: "100%", color: c.onSurface, fontFamily: FONT.regular, fontSize: 15, textAlign: "right" },
  eye: { position: "absolute", left: 14, top: 17 },
}));
