import { useQueryClient } from "@tanstack/react-query";
import { trAuto } from "@/src/i18n";
import * as Linking from "expo-linking";
import { router } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { useState } from "react";
import { Platform, Pressable, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, Order } from "@/src/api";
import { useAuth } from "@/src/auth";
import { sar, useCart } from "@/src/cart";
import { SelectField } from "@/src/components/SelectField";
import { useRegions } from "@/src/hooks";
import { makeStyles, useTheme } from "@/src/theme";
import { useToast } from "@/src/toast";
import { Button, Icon, IconName, Input, ScreenBackground, ScreenHeader, Txt, L } from "@/src/ui";

export default function Checkout() {
  const { colors } = useTheme();
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const qc = useQueryClient();
  const { user } = useAuth();
  const cart = useCart();
  const { data: regions } = useRegions();
  const [f, setF] = useState({ name: user ? user.name : "", phone: "", region: "", city: "", address: "" });
  const [method, setMethod] = useState<"stripe" | "cod">("stripe");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const region = regions?.find((r) => r.name === f.region);
  const set = (k: keyof typeof f, v: string) => {
    setF((p) => ({ ...p, [k]: v, ...(k === "region" ? { city: "" } : {}) }));
    setErrors(({ [k]: _, ...rest }) => rest);
  };

  const submit = async () => {
    const e: Record<string, string> = {};
    if (f.name.trim().length < 2) e.name = "أدخل الاسم";
    if (!/^[0-9+\s]{9,15}$/.test(f.phone.trim())) e.phone = "أدخل رقم جوال صحيح";
    if (!f.region) e.region = "اختر المنطقة";
    if (!f.city) e.city = "اختر المحافظة";
    if (f.address.trim().length < 5) e.address = "أدخل العنوان بالتفصيل";
    setErrors(e);
    if (Object.keys(e).length) return;
    setLoading(true);
    try {
      const returnUrl = Platform.OS === "web" ? `${window.location.origin}/payment-result` : Linking.createURL("payment-result");
      const res = await api<{ order: Order; checkout_url: string | null; session_id?: string }>("/orders", {
        method: "POST",
        body: {
          items: cart.items.map((i) => ({ product_id: i.product_id, size: i.size, qty: i.qty })),
          shipping: { ...f, name: f.name.trim(), phone: f.phone.trim(), address: f.address.trim() },
          payment_method: method,
          return_url: returnUrl,
        },
      });
      qc.invalidateQueries({ queryKey: ["my-orders"] });
      qc.invalidateQueries({ queryKey: ["products"] });
      if (!res.checkout_url) {
        cart.clear();
        toast("تم إنشاء طلبك — الدفع عند الاستلام");
        router.replace("/orders");
        return;
      }
      if (Platform.OS === "web") {
        window.location.href = res.checkout_url;
        return;
      }
      await WebBrowser.openAuthSessionAsync(res.checkout_url, returnUrl);
      router.replace(`/payment-result?session_id=${res.session_id}&order_id=${res.order.id}`);
    } catch (err: any) {
      toast(err.message, "error");
    } finally {
      setLoading(false);
    }
  };

  const methods: { key: "stripe" | "cod"; title: string; sub: string; icon: IconName }[] = [
    { key: "stripe", title: "بطاقة ائتمانية", sub: "مدى، فيزا، ماستركارد — دفع آمن", icon: "credit-card-outline" },
    { key: "cod", title: "الدفع عند الاستلام", sub: "ادفع نقداً عند وصول الطلب", icon: "cash" },
  ];

  return (
    <View style={s.root}>
      <ScreenBackground variant="silk" />
      <ScreenHeader title="إتمام الطلب" onBack={() => router.back()} />
      <KeyboardAwareScrollView bottomOffset={24} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: insets.bottom + 24 }}>
        <Txt weight="bold" size={16} color={colors.brand}>
          معلومات الشحن
        </Txt>
        <Input testID="checkout-name-input" label="الاسم" value={f.name} onChangeText={(v) => set("name", v)} error={errors.name} />
        <Input testID="checkout-phone-input" label="رقم الجوال" placeholder="05xxxxxxxx" keyboardType="phone-pad" value={f.phone} onChangeText={(v) => set("phone", v)} error={errors.phone} />
        <SelectField testID="checkout-region-select" label="المنطقة" placeholder={trAuto("اختر المنطقة")} value={f.region} options={(regions ?? []).map((r) => ({ value: r.name, label: r.name }))} onChange={(v) => set("region", v)} />
        {errors.region ? <Txt size={12} color={colors.error}>{errors.region}</Txt> : null}
        <SelectField
          testID="checkout-city-select"
          label="المحافظة / المدينة"
          placeholder={region ? "اختر المحافظة" : "اختر المنطقة أولاً"}
          disabled={!region}
          value={f.city}
          options={(region?.cities ?? []).map((c) => ({ value: c.name, label: c.name }))}
          onChange={(v) => set("city", v)}
        />
        {errors.city ? <Txt size={12} color={colors.error}>{errors.city}</Txt> : null}
        <Input testID="checkout-address-input" label="العنوان" placeholder={trAuto("الحي، الشارع، رقم المبنى")} multiline value={f.address} onChangeText={(v) => set("address", v)} error={errors.address} />

        <Txt weight="bold" size={16} color={colors.brand} style={{ marginTop: 8 }}>
          طريقة الدفع
        </Txt>
        {methods.map((m) => {
          const active = method === m.key;
          return (
            <Pressable key={m.key} testID={`checkout-method-${m.key}`} onPress={() => setMethod(m.key)} style={[s.method, active && { borderColor: colors.brand, backgroundColor: colors.brandTertiary }]}>
              <Icon name={m.icon} size={26} color={colors.brand} />
              <View style={{ flex: 1 }}>
                <Txt weight="bold" size={15}>
                  {m.title}
                </Txt>
                <Txt size={12} color={colors.onSurfaceSecondary}>
                  {m.sub}
                </Txt>
              </View>
              <Icon name={active ? "radiobox-marked" : "radiobox-blank"} size={22} color={active ? colors.brand : colors.muted} />
            </Pressable>
          );
        })}

        <View style={s.summary}>
          {cart.items.map((i) => (
            <View key={i.key} style={{ flexDirection: L.ROW, justifyContent: "space-between", gap: 8 }}>
              <Txt size={13} color={colors.onSurfaceSecondary} numberOfLines={1} style={{ flex: 1 }}>
                {i.qty}× {i.name}
                {i.size ? ` (${i.size})` : ""}
              </Txt>
              <Txt size={13}>{sar(i.unit_price * i.qty)}</Txt>
            </View>
          ))}
          <View style={{ height: 1, backgroundColor: colors.divider, marginVertical: 4 }} />
          <View style={{ flexDirection: L.ROW, justifyContent: "space-between" }}>
            <Txt weight="bold" size={15}>
              الإجمالي
            </Txt>
            <Txt weight="bold" size={17} color={colors.brand} testID="checkout-total">
              {sar(cart.total)}
            </Txt>
          </View>
        </View>
        <Button testID="checkout-submit-button" title={method === "stripe" ? "ادفع الآن" : "تأكيد الطلب"} icon="lock-outline" loading={loading} disabled={!cart.items.length} onPress={submit} />
      </KeyboardAwareScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  method: { flexDirection: L.ROW, alignItems: "center", gap: 12, padding: 14, borderRadius: 14, borderWidth: 1, borderColor: c.border, backgroundColor: c.surfaceSecondary, minHeight: 64 },
  summary: { gap: 6, padding: 14, borderRadius: 14, borderWidth: 1, borderColor: c.border, backgroundColor: c.surfaceSecondary },
}));
