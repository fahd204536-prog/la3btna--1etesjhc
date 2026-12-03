import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "@/src/api";
import { useAuth } from "@/src/auth";
import { sar } from "@/src/cart";
import { ImageField } from "@/src/components/AdminControl";
import { tr } from "@/src/i18n";
import { makeStyles, useTheme } from "@/src/theme";
import { Button, Icon, Input, Loader, ScreenBackground, ScreenHeader, Txt, L } from "@/src/ui";

type AdPackage = { id: string; name: string; name_en: string; label: string; placements: string[]; days: number; region: string; city: string; price: number; active: boolean; estimated: number; expected_views: number; expected_manual: boolean; expected_override: number | null };
const placementLabel = (p: string) =>
  ({ home: tr("بانر الرئيسية", "Home banner"), feed: tr("بين بطاقات الأنشطة", "Activity feed"), store: tr("المتجر", "Store"), academies: tr("الأكاديميات", "Academies") })[p] ?? p;

// «أعلن معنا» — public: packages + request form (payment happens outside the app)
export default function Advertise() {
  const { colors } = useTheme();
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const q = useQuery({ queryKey: ["ad-packages-public"], queryFn: () => api<AdPackage[]>("/ad-packages") });
  const [f, setF] = useState({ business: "", contact: user ? user.name : "", phone: "", email: user ? user.email : "", city: "", package_id: "", notes: "", image: "" });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ t: string; err?: boolean } | null>(null);
  const valid = f.business.length >= 2 && f.contact.length >= 2 && f.phone.length >= 8 && f.email.includes("@") && f.city.length >= 2;
  const submit = async () => {
    setBusy(true);
    setMsg(null);
    try {
      await api("/ad-requests", { method: "POST", body: { ...f, package_id: f.package_id || null } });
      setMsg({ t: tr("تم إرسال طلبك — سيتواصل معك فريق لعبتنا قريباً", "Request sent — the Leabatna team will contact you soon") });
      setF({ ...f, business: "", phone: "", notes: "", image: "", package_id: "" });
    } catch (e: any) {
      setMsg({ t: e.message, err: true });
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={s.root}>
      <ScreenBackground variant="silk" />
      <ScreenHeader title={tr("أعلن معنا", "Advertise with us")} subtitle={tr("وصّل علامتك لمجتمع الرياضة في السعودية", "Reach Saudi Arabia's sports community")} onBack={() => (router.canGoBack() ? router.back() : router.replace("/"))} />
      <KeyboardAwareScrollView bottomOffset={24} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: insets.bottom + 24 }} testID="advertise-screen">
        <Txt weight="bold" size={17} color={colors.brand}>{tr("الباقات", "Packages")}</Txt>
        {!q.data ? <Loader /> : null}
        {q.data?.map((p) => {
          const sel = f.package_id === p.id;
          return (
            <Pressable key={p.id} testID={`ad-package-${p.id}`} onPress={() => setF({ ...f, package_id: sel ? "" : p.id })} style={[s.pkg, sel && { borderColor: colors.brand, backgroundColor: colors.brandTertiary }]}>
              <View style={{ flexDirection: L.ROW, alignItems: "center", gap: 8 }}>
                <Icon name={sel ? "check-circle" : "bullhorn-outline"} size={22} color={colors.brand} />
                <Txt weight="bold" size={16} style={{ flex: 1 }}>{p.label}</Txt>
                <Txt weight="bold" size={16} color={colors.brand}>{sar(p.price)}</Txt>
              </View>
              <Txt size={12} color={colors.onSurfaceSecondary}>
                {p.placements.map(placementLabel).join(" • ")} • {p.days} {tr("يوم", "days")} • {p.region || tr("كل المملكة", "All KSA")}
              </Txt>
              <Txt size={12} color={colors.success} testID={`ad-package-views-${p.id}`}>
                {tr("المشاهدات المتوقعة", "Expected views")}: {p.expected_views > 0 ? p.expected_views.toLocaleString() : tr("لا توجد بيانات بعد", "No data yet")}
              </Txt>
            </Pressable>
          );
        })}
        <Txt weight="bold" size={17} color={colors.brand} style={{ marginTop: 8 }}>{tr("طلب إعلان", "Ad request")}</Txt>
        <Input testID="adreq-business" label={tr("اسم النشاط التجاري", "Business name")} value={f.business} onChangeText={(v) => setF({ ...f, business: v })} />
        <Input testID="adreq-contact" label={tr("الشخص المسؤول", "Contact person")} value={f.contact} onChangeText={(v) => setF({ ...f, contact: v })} />
        <View style={{ flexDirection: L.ROW, gap: 8 }}>
          <View style={{ flex: 1 }}><Input testID="adreq-phone" label={tr("الجوال", "Phone")} keyboardType="phone-pad" value={f.phone} onChangeText={(v) => setF({ ...f, phone: v })} /></View>
          <View style={{ flex: 1 }}><Input testID="adreq-city" label={tr("المدينة", "City")} value={f.city} onChangeText={(v) => setF({ ...f, city: v })} /></View>
        </View>
        <Input testID="adreq-email" label={tr("البريد الإلكتروني", "Email")} autoCapitalize="none" keyboardType="email-address" value={f.email} onChangeText={(v) => setF({ ...f, email: v })} />
        <Input testID="adreq-notes" label={tr("ملاحظات", "Notes")} multiline value={f.notes} onChangeText={(v) => setF({ ...f, notes: v })} />
        {user ? <ImageField testID="adreq-image" value={f.image} onChange={(v) => setF({ ...f, image: v })} /> : null}
        {msg && <Txt testID="adreq-message" size={13} color={msg.err ? colors.error : colors.success}>{msg.t}</Txt>}
        <Button testID="adreq-submit" title={tr("إرسال الطلب", "Send request")} icon="send-outline" loading={busy} disabled={!valid} onPress={submit} />
        <Txt size={11} color={colors.muted}>{tr("الدفع يتم مباشرة مع فريق لعبتنا خارج التطبيق.", "Payment is arranged directly with the Leabatna team outside the app.")}</Txt>
      </KeyboardAwareScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  pkg: { gap: 6, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: c.border, backgroundColor: c.surfaceSecondary },
}));
