import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "@/src/api";
import { useAuth } from "@/src/auth";
import { ageFromIso, DobField, dobToIso, GenderField, parseDob } from "@/src/components/ProfileFields";
import { makeStyles, useTheme } from "@/src/theme";
import { useToast } from "@/src/toast";
import { Button, Icon, Input, ROW, ScreenBackground, ScreenHeader, Txt } from "@/src/ui";

export default function ProfileEdit() {
  const { complete } = useLocalSearchParams<{ complete?: string }>();
  const { user, refresh } = useAuth();
  const { colors } = useTheme();
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const [name, setName] = useState(user ? user.name : "");
  const [dob, setDob] = useState(parseDob(user ? user.dob : null));
  const [gender, setGender] = useState<"" | "male" | "female">(user && user.gender ? user.gender : "");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const done = () => (router.canGoBack() ? router.back() : router.replace("/(tabs)/profile"));

  const save = async () => {
    const e: Record<string, string> = {};
    if (name.trim().length < 2) e.name = "أدخل الاسم";
    const iso = dobToIso(dob);
    const age = ageFromIso(iso);
    if (!iso) e.dob = "اختر تاريخ ميلاد صحيح";
    else if (age === null || age < 6 || age > 100) e.dob = "العمر يجب أن يكون بين 6 و 100 سنة";
    if (!gender) e.gender = "اختر الجنس";
    setErrors(e);
    if (Object.keys(e).length) return;
    setSaving(true);
    try {
      await api("/auth/me", { method: "PATCH", body: { name: name.trim(), dob: iso, gender } });
      await refresh();
      toast("تم حفظ الملف");
      done();
    } catch (err: any) {
      toast(err.message, "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={s.root}>
      <ScreenBackground variant="silk" />
      <ScreenHeader title={complete ? "أكمل ملفك" : "تعديل الملف"} onBack={done} />
      <KeyboardAwareScrollView bottomOffset={24} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: insets.bottom + 24 }}>
        {complete ? (
          <View style={s.note} testID="profile-complete-note">
            <Icon name="account-alert-outline" size={24} color={colors.brand} />
            <Txt size={13} color={colors.onSurfaceSecondary} style={{ flex: 1 }}>
              نحتاج تاريخ ميلادك وجنسك لعرض الفعاليات المناسبة لك (رجال / نساء / مفتوح).
            </Txt>
          </View>
        ) : null}
        <Input testID="profile-edit-name" label="الاسم" value={name} onChangeText={setName} error={errors.name} />
        <DobField testID="profile-edit-dob" value={dob} onChange={setDob} error={errors.dob} />
        <GenderField testID="profile-edit-gender" value={gender} onChange={setGender} error={errors.gender} locked={!!(user && user.gender)} />
        <Button testID="profile-edit-save" title="حفظ" icon="content-save-outline" loading={saving} onPress={save} />
        {complete ? <Button testID="profile-edit-later" title="لاحقاً" variant="secondary" onPress={done} /> : null}
      </KeyboardAwareScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  note: { flexDirection: ROW, gap: 10, alignItems: "center", padding: 14, borderRadius: 14, backgroundColor: c.brandTertiary, borderWidth: 1, borderColor: c.border },
}));
