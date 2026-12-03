import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, Partner } from "@/src/api";
import { useAuth } from "@/src/auth";
import { BUSINESS_TYPES } from "@/src/cart";
import { formatAgo } from "@/src/hooks";
import { makeStyles, useTheme } from "@/src/theme";
import { useToast } from "@/src/toast";
import { Badge, Button, Chip, Icon, Input, Loader, ScreenBackground, ScreenHeader, Txt, L } from "@/src/ui";

const empty = { company_name: "", contact_name: "", phone: "", email: "", city: "", business_type: "", offering: "", proposed_discount: "", notes: "" };

export default function PartnerApply() {
  const { colors } = useTheme();
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const qc = useQueryClient();
  const { user } = useAuth();
  const mine = useQuery({ queryKey: ["partner-me"], queryFn: () => api<Partner | null>("/partners/me") });
  const [f, setF] = useState({ ...empty, contact_name: user ? user.name : "", email: user ? user.email : "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const set = (k: keyof typeof empty, v: string) => {
    setF((p) => ({ ...p, [k]: v }));
    setErrors(({ [k]: _, ...rest }) => rest);
  };
  const back = () => (router.canGoBack() ? router.back() : router.replace("/(tabs)/store"));

  const submit = async () => {
    const e: Record<string, string> = {};
    if (f.company_name.trim().length < 2) e.company_name = "أدخل اسم الشركة / المتجر";
    if (f.contact_name.trim().length < 2) e.contact_name = "أدخل اسم المسؤول";
    if (!/^[0-9+\s]{9,15}$/.test(f.phone.trim())) e.phone = "أدخل رقم جوال صحيح";
    if (!f.email.includes("@")) e.email = "أدخل بريداً صحيحاً";
    if (f.city.trim().length < 2) e.city = "أدخل المدينة";
    if (!f.business_type) e.business_type = "اختر نوع النشاط";
    if (f.offering.trim().length < 3) e.offering = "صف ما تريد بيعه أو تقديمه";
    const disc = Number(f.proposed_discount || 0);
    if (isNaN(disc) || disc < 0 || disc > 90) e.proposed_discount = "الخصم بين 0 و 90";
    setErrors(e);
    if (Object.keys(e).length) return;
    setLoading(true);
    try {
      await api("/partners/apply", { method: "POST", body: { ...f, proposed_discount: disc } });
      toast("تم إرسال طلب الشراكة، سيتم إشعارك بالقرار");
      qc.invalidateQueries({ queryKey: ["partner-me"] });
    } catch (err: any) {
      toast(err.message, "error");
    } finally {
      setLoading(false);
    }
  };

  const app = mine.data;
  const showStatus = app && app.status !== "rejected";
  const statusColor = app?.status === "approved" ? colors.success : app?.status === "rejected" ? colors.error : colors.warning;
  const statusLabel = app?.status === "approved" ? "مقبول" : app?.status === "rejected" ? "مرفوض" : "قيد المراجعة";

  return (
    <View style={s.root}>
      <ScreenBackground variant="silk" />
      <ScreenHeader title="انضم كشريك" subtitle="متجر، نادي، ملعب، مصنع أو مستثمر" onBack={back} />
      {mine.isLoading ? (
        <Loader />
      ) : (
        <KeyboardAwareScrollView bottomOffset={24} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: insets.bottom + 24 }}>
          {app && (
            <View style={s.status} testID="partner-application-status">
              <View style={{ flexDirection: L.ROW, alignItems: "center", justifyContent: "space-between" }}>
                <Txt weight="bold" size={16}>
                  {app.company_name}
                </Txt>
                <Badge label={statusLabel} color={statusColor} testID="partner-status-badge" />
              </View>
              <Txt size={12} color={colors.muted}>
                قُدم {formatAgo(app.created_at)}
              </Txt>
              {app.contract && (
                <Txt size={13} color={colors.onSurfaceSecondary}>
                  العقد: عمولة {app.contract.commission_percent}% • خصم {app.contract.discount_percent}% • يبدأ {app.contract.start_date}
                </Txt>
              )}
              {app.decision_notes ? <Txt size={13} color={colors.onSurfaceSecondary}>{app.decision_notes}</Txt> : null}
              {app.status === "approved" && <Button testID="partner-open-dashboard" title="فتح لوحة الشريك" icon="view-dashboard-outline" onPress={() => router.replace("/partner/dashboard")} />}
              {app.status === "rejected" && (
                <Txt size={12} color={colors.muted}>
                  يمكنك تقديم طلب جديد أدناه.
                </Txt>
              )}
            </View>
          )}
          {!showStatus && (
            <>
              <View style={s.intro}>
                <Icon name="handshake-outline" size={28} color={colors.brand} />
                <Txt size={13} color={colors.onSurfaceSecondary} style={{ flex: 1 }}>
                  اعرض منتجاتك وخدماتك لمجتمع لعبتنا. بعد مراجعة طلبك نرسل لك شروط العقد (العمولة والخصم).
                </Txt>
              </View>
              <Input testID="partner-company-input" label="اسم الشركة / المتجر" value={f.company_name} onChangeText={(v) => set("company_name", v)} error={errors.company_name} />
              <Input testID="partner-contact-input" label="اسم المسؤول" value={f.contact_name} onChangeText={(v) => set("contact_name", v)} error={errors.contact_name} />
              <Input testID="partner-phone-input" label="رقم الجوال" keyboardType="phone-pad" placeholder="05xxxxxxxx" value={f.phone} onChangeText={(v) => set("phone", v)} error={errors.phone} />
              <Input testID="partner-email-input" label="البريد الإلكتروني" autoCapitalize="none" keyboardType="email-address" value={f.email} onChangeText={(v) => set("email", v)} error={errors.email} />
              <Input testID="partner-city-input" label="المدينة" value={f.city} onChangeText={(v) => set("city", v)} error={errors.city} />
              <View style={{ gap: 8 }}>
                <Txt weight="semi" size={13} color={colors.onSurfaceSecondary}>
                  نوع النشاط
                </Txt>
                <View style={{ flexDirection: L.ROW, flexWrap: "wrap", gap: 8 }}>
                  {BUSINESS_TYPES.map((t, i) => (
                    <Chip key={t} tall testID={`partner-type-${i}`} label={t} selected={f.business_type === t} onPress={() => set("business_type", t)} />
                  ))}
                </View>
                {errors.business_type ? <Txt size={12} color={colors.error}>{errors.business_type}</Txt> : null}
              </View>
              <Input testID="partner-offering-input" label="ماذا تريد أن تبيع أو تقدم؟" multiline value={f.offering} onChangeText={(v) => set("offering", v)} error={errors.offering} />
              <Input testID="partner-discount-input" label="الخصم المقترح لمستخدمي التطبيق (%)" keyboardType="numeric" value={f.proposed_discount} onChangeText={(v) => set("proposed_discount", v)} error={errors.proposed_discount} />
              <Input testID="partner-notes-input" label="ملاحظات (اختياري)" multiline value={f.notes} onChangeText={(v) => set("notes", v)} />
              <Button testID="partner-submit-button" title="إرسال طلب الشراكة" icon="send" loading={loading} onPress={submit} />
            </>
          )}
        </KeyboardAwareScrollView>
      )}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  status: { gap: 8, padding: 16, borderRadius: 16, borderWidth: 1, borderColor: c.borderStrong, backgroundColor: c.surfaceSecondary },
  intro: { flexDirection: L.ROW, gap: 12, alignItems: "center", padding: 14, borderRadius: 14, backgroundColor: c.brandTertiary, borderWidth: 1, borderColor: c.border },
}));
