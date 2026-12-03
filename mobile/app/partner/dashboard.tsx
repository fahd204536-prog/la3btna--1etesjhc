import { useQuery, useQueryClient } from "@tanstack/react-query";
import { isEn } from "@/src/i18n";
import { Image } from "expo-image";
import { Redirect, router } from "expo-router";
import { useEffect, useState } from "react";
import { Linking, Pressable, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, fileUrl, Partner } from "@/src/api";
import { useAuth } from "@/src/auth";
import { VENUE_TYPES } from "@/src/cart";
import { OrdersManager, ProductsManager } from "@/src/components/StoreManagers";
import { usePickImage } from "@/src/pickImage";
import { makeStyles, useTheme } from "@/src/theme";
import { useToast } from "@/src/toast";
import { Button, Icon, Input, ScreenBackground, ScreenHeader, Segmented, Txt, L } from "@/src/ui";

function StorefrontEditor({ p }: { p: Partner }) {
  const { colors } = useTheme();
  const s = useStyles();
  const toast = useToast();
  const qc = useQueryClient();
  const [f, setF] = useState({ logo: p.logo, cover: p.cover, description: p.description });
  const [saving, setSaving] = useState(false);
  const { pick, uploading, blocked } = usePickImage();
  useEffect(() => setF({ logo: p.logo, cover: p.cover, description: p.description }), [p]);
  const save = async () => {
    setSaving(true);
    try {
      await api("/partners/me/storefront", { method: "PUT", body: { ...f, description: f.description.trim() } });
      qc.invalidateQueries({ queryKey: ["partner-me"] });
      toast("تم حفظ واجهة المتجر");
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setSaving(false);
    }
  };
  return (
    <View style={{ gap: 12 }}>
      <Txt size={12} color={colors.muted}>
        هذه الواجهة تظهر للمشترين في قسم «الشركات» بالمتجر.
      </Txt>
      <Pressable testID="storefront-cover-pick" onPress={async () => { const x = await pick([16, 9]); if (x) setF({ ...f, cover: x }); }} style={s.coverPick}>
        {f.cover ? <Image source={{ uri: fileUrl(f.cover) }} style={{ width: "100%", height: "100%" }} contentFit="cover" /> : <Txt color={colors.brand}>اختر صورة الغلاف</Txt>}
      </Pressable>
      <View style={{ flexDirection: L.ROW, alignItems: "center", gap: 12 }}>
        <Pressable testID="storefront-logo-pick" onPress={async () => { const x = await pick([1, 1]); if (x) setF({ ...f, logo: x }); }} style={s.logoPick}>
          {f.logo ? <Image source={{ uri: fileUrl(f.logo) }} style={{ width: "100%", height: "100%" }} contentFit="cover" /> : <Icon name="image-plus" size={24} color={colors.brand} />}
        </Pressable>
        <Txt size={13} color={colors.onSurfaceSecondary} style={{ flex: 1 }}>
          {uploading ? "جارٍ رفع الصورة..." : "اضغط لاختيار الشعار"}
        </Txt>
      </View>
      {blocked && <Button testID="storefront-open-settings" title="فتح الإعدادات لإذن الصور" small variant="secondary" onPress={() => Linking.openSettings()} />}
      <Input testID="storefront-description-input" label="وصف المتجر" multiline value={f.description} onChangeText={(v) => setF({ ...f, description: v })} />
      <Button testID="storefront-save" title="حفظ الواجهة" icon="content-save-outline" loading={saving} disabled={uploading} onPress={save} />
    </View>
  );
}

export default function PartnerDashboard() {
  const { colors } = useTheme();
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const [tab, setTab] = useState<"products" | "orders" | "storefront">("products");
  const mine = useQuery({ queryKey: ["partner-me"], queryFn: () => api<Partner | null>("/partners/me") });
  if (!user) return <Redirect href="/auth" />;
  if (user.role !== "partner") return <Redirect href="/partner/apply" />;
  const c = mine.data?.contract;

  return (
    <View style={s.root}>
      <ScreenBackground variant="silk" />
      <ScreenHeader title="لوحة الشريك" subtitle={mine.data?.company_name} onBack={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)/profile"))} />
      <KeyboardAwareScrollView bottomOffset={24} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: insets.bottom + 24 }}>
        {mine.data && VENUE_TYPES.includes(mine.data.business_type) && (
          <Pressable testID="partner-venue-manage" onPress={() => router.push("/venue/manage")} style={s.venueCard}>
            <Icon name="stadium-variant" size={28} color={colors.brand} />
            <View style={{ flex: 1 }}>
              <Txt weight="bold" size={16}>
                إدارة الملعب
              </Txt>
              <Txt size={12} color={colors.onSurfaceSecondary}>
                الملاعب، الأسعار، الحجوزات، الباقات والتفاوض
              </Txt>
            </View>
            <Icon name={isEn() ? "chevron-right" : "chevron-left"} size={22} color={colors.brand} />
          </Pressable>
        )}
        {mine.data?.business_type === "أكاديمية" && (
          <Pressable testID="partner-academy-manage" onPress={() => router.push("/academy/manage")} style={s.venueCard}>
            <Icon name="school-outline" size={28} color={colors.brand} />
            <View style={{ flex: 1 }}>
              <Txt weight="bold" size={16}>
                لوحة الأكاديمية
              </Txt>
              <Txt size={12} color={colors.onSurfaceSecondary}>
                الملف، البرامج، الإعلانات وطلبات التسجيل
              </Txt>
            </View>
            <Icon name={isEn() ? "chevron-right" : "chevron-left"} size={22} color={colors.brand} />
          </Pressable>
        )}
        {c && (
          <View style={s.contract} testID="partner-contract">
            <Txt weight="bold" size={14} color={colors.brand}>
              شروط العقد
            </Txt>
            <Txt size={13} color={colors.onSurfaceSecondary}>
              عمولة لعبتنا {c.commission_percent}% • الخصم المتفق عليه {c.discount_percent}%{c.monthly_fee ? ` • رسوم شهرية ${c.monthly_fee} ر.س` : ""} • يبدأ {c.start_date}
            </Txt>
            {c.notes ? <Txt size={12} color={colors.muted}>{c.notes}</Txt> : null}
          </View>
        )}
        <Segmented
          testID="partner-tabs"
          value={tab}
          onChange={setTab}
          options={[
            { key: "products", label: "منتجاتي" },
            { key: "orders", label: "الطلبات" },
            { key: "storefront", label: "الواجهة" },
          ]}
        />
        {tab === "products" && <ProductsManager emptyTitle="لم تضف منتجات بعد" />}
        {tab === "orders" && (
          <>
            <Txt size={12} color={colors.muted}>
              أرسل المنتجات إلى لعبتنا للتحقق ثم اضغط «أرسلت المنتجات». الشحن والتسليم للمشتري تتولاه لعبتنا.
            </Txt>
            <OrdersManager role="partner" />
          </>
        )}
        {tab === "storefront" && mine.data && <StorefrontEditor p={mine.data} />}
      </KeyboardAwareScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  venueCard: { flexDirection: L.ROW, alignItems: "center", gap: 12, padding: 16, borderRadius: 16, borderWidth: 1, borderColor: c.brand, backgroundColor: c.brandTertiary },
  coverPick: { height: 140, borderRadius: 14, overflow: "hidden", borderWidth: 1, borderStyle: "dashed", borderColor: c.borderStrong, backgroundColor: c.surfaceTertiary, alignItems: "center", justifyContent: "center" },
  logoPick: { width: 72, height: 72, borderRadius: 36, overflow: "hidden", borderWidth: 1, borderColor: c.brand, backgroundColor: c.surfaceTertiary, alignItems: "center", justifyContent: "center" },
  contract: { gap: 4, padding: 14, borderRadius: 14, borderWidth: 1, borderColor: c.borderStrong, backgroundColor: c.brandTertiary },
}));
