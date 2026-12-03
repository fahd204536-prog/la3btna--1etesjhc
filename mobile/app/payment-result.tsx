import { useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, View } from "react-native";

import { api } from "@/src/api";
import { useCart } from "@/src/cart";
import { makeStyles, useTheme } from "@/src/theme";
import { Button, Icon, ScreenBackground, Txt } from "@/src/ui";

type State = "checking" | "paid" | "failed" | "cancelled" | "timeout" | "refund";

export default function PaymentResult() {
  const { session_id, cancelled, kind = "order" } = useLocalSearchParams<{ session_id?: string; cancelled?: string; kind?: string }>();
  const { colors } = useTheme();
  const s = useStyles();
  const cart = useCart();
  const qc = useQueryClient();
  const [state, setState] = useState<State>(cancelled || !session_id ? "cancelled" : "checking");
  const [activityId, setActivityId] = useState<string | null>(null);

  useEffect(() => {
    if (state !== "checking" || !session_id) return;
    let tries = 0;
    let stop = false;
    const poll = async () => {
      if (stop) return;
      tries += 1;
      try {
        const r = await api<{ payment_status: string; status: string; order_status: string | null; activity_id: string | null }>(`/payments/status/${session_id}`);
        if (r.activity_id) setActivityId(r.activity_id);
        if (r.payment_status === "paid") {
          if (kind === "order") cart.clear();
          qc.invalidateQueries({ queryKey: ["my-orders"] });
          qc.invalidateQueries({ queryKey: ["my-bookings"] });
          qc.invalidateQueries({ queryKey: ["my-dues"] });
          qc.invalidateQueries({ queryKey: ["venue-packages"] });
          qc.invalidateQueries({ queryKey: ["manage-academy"] });
          qc.invalidateQueries({ queryKey: ["venue-owed"] });
          qc.invalidateQueries({ queryKey: ["my-subscriptions"] });
          qc.invalidateQueries({ queryKey: ["my-negotiations"] });
          return setState(r.order_status === "cancelled" ? "refund" : "paid");
        }
        if (r.status === "expired") return setState("failed");
      } catch {}
      if (tries >= 10) return setState("timeout");
      setTimeout(poll, 2000);
    };
    poll();
    return () => {
      stop = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session_id]);

  const cfg = {
    checking: { icon: "timer-sand" as const, title: "جارٍ التحقق من الدفع...", color: colors.brand },
    paid: { icon: "check-decagram" as const, title: kind === "booking" ? "تم الدفع وتأكيد حجزك" : kind === "subscription" ? "تم الدفع وتفعيل اشتراكك" : kind === "share" ? "تم دفع نصيبك للملعب" : kind === "dues" ? "تم سداد مستحقاتك" : kind === "featured" ? "تم تفعيل باقة التمييز لملعبك" : kind === "ann_feature" ? "تم تمييز إعلان أكاديميتك" : "تم الدفع بنجاح", color: colors.success },
    failed: { icon: "close-octagon" as const, title: "فشل الدفع أو انتهت الجلسة", color: colors.error },
    cancelled: { icon: "cancel" as const, title: "تم إلغاء الدفع", color: colors.warning },
    refund: { icon: "package-variant-remove" as const, title: kind === "booking" ? "تم الدفع لكن الموعد حُجز — سيتم استرداد المبلغ" : "تم الدفع لكن نفدت الكمية — سيتم استرداد المبلغ", color: colors.warning },
    timeout: { icon: "clock-alert-outline" as const, title: "لم يتأكد الدفع بعد — تحقق من طلباتي لاحقاً", color: colors.warning },
  }[state];

  return (
    <View style={s.root}>
      <ScreenBackground />
      <View style={s.card} testID="payment-result">
        {state === "checking" ? <ActivityIndicator color={colors.brand} size="large" /> : <Icon name={cfg.icon} size={64} color={cfg.color} />}
        <Txt weight="bold" size={20} style={{ textAlign: "center", lineHeight: 32 }} testID="payment-result-title">
          {cfg.title}
        </Txt>
        {state !== "checking" && (
          <View style={{ alignSelf: "stretch", gap: 10, marginTop: 8 }}>
            {kind === "booking" ? (
              <Button testID="payment-result-bookings-button" title="حجوزاتي" icon="calendar-check" onPress={() => router.replace("/bookings")} />
            ) : kind === "ann_feature" ? (
              <Button testID="payment-result-academy-button" title="لوحة الأكاديمية" icon="school-outline" onPress={() => router.replace("/academy/manage")} />
            ) : kind === "featured" ? (
              <Button testID="payment-result-venue-button" title="لوحة الملعب" icon="stadium-variant" onPress={() => router.replace("/venue/manage")} />
            ) : kind === "dues" ? (
              <Button testID="payment-result-dues-button" title="مستحقاتي" icon="receipt-text-outline" onPress={() => router.replace("/dues")} />
            ) : kind === "share" ? (
              <Button testID="payment-result-activity-button" title="العودة للنشاط" icon="account-group-outline" onPress={() => (activityId ? router.replace(`/activity/${activityId}`) : router.replace("/(tabs)/profile"))} />
            ) : kind === "subscription" ? (
              <Button testID="payment-result-subscriptions-button" title="اشتراكاتي" icon="card-account-details-star-outline" onPress={() => router.replace("/subscriptions")} />
            ) : (
              <Button testID="payment-result-orders-button" title="طلباتي" icon="package-variant" onPress={() => router.replace("/orders")} />
            )}
            {state !== "paid" && kind === "order" && <Button testID="payment-result-cart-button" title="العودة للسلة" variant="secondary" onPress={() => router.replace("/cart")} />}
          </View>
        )}
      </View>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface, justifyContent: "center", padding: 24 },
  card: { alignItems: "center", gap: 12, padding: 24, borderRadius: 20, borderWidth: 1, borderColor: c.borderStrong, backgroundColor: c.surfaceSecondary },
}));
