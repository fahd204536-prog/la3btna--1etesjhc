import { useMutation, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import { router } from "expo-router";
import { useState } from "react";
import { View } from "react-native";

import { api, Booking } from "@/src/api";
import { AUDIENCE_LABEL, sar } from "@/src/cart";
import { makeStyles, useTheme } from "@/src/theme";
import { useToast } from "@/src/toast";
import { Badge, Button, Icon, Input, Txt, L } from "@/src/ui";

const STATUS = { pending_payment: "بانتظار الدفع", confirmed: "مؤكد", cancelled: "ملغي" };

export function BookingCard({ b, mode }: { b: Booking; mode: "user" | "venue" | "admin" }) {
  const { colors } = useTheme();
  const s = useStyles();
  const toast = useToast();
  const qc = useQueryClient();
  const upcoming = dayjs(b.starts_at).isAfter(dayjs());
  const [confirming, setConfirming] = useState(false);
  const [reason, setReason] = useState("");
  const cancel = useMutation({
    mutationFn: () => api(mode === "venue" ? `/manage/venue/bookings/${b.id}/cancel` : `/bookings/${b.id}/cancel`, { method: "POST", body: { reason: reason.trim() } }),
    onSuccess: () => {
      setConfirming(false);
      toast("تم إلغاء الحجز", "info");
    },
    onError: (e: Error) => toast(e.message, "error"),
    onSettled: () => qc.invalidateQueries({ queryKey: [mode === "venue" ? "venue-bookings" : "my-bookings"] }),
  });
  const color = b.status === "confirmed" ? colors.success : b.status === "cancelled" ? colors.error : colors.warning;

  const createActivity = () => {
    const p = new URLSearchParams({ venue_id: b.venue_id, sport: b.sport, date: b.date, start: b.start, audience: b.gender, booking_id: b.id, title: `${b.court_name} - ${b.venue_name}`, ...(b.capacity ? { max: String(b.capacity) } : {}) });
    router.push(`/(tabs)/create?${p}`);
  };

  return (
    <View style={s.card} testID={`booking-${b.id}`}>
      <View style={{ flexDirection: L.ROW, alignItems: "center", gap: 8 }}>
        <Icon name="stadium-variant" size={22} color={colors.brand} />
        <View style={{ flex: 1 }}>
          <Txt weight="bold" size={15} numberOfLines={1}>
            {mode === "venue" ? b.user_name : b.venue_name}
          </Txt>
          <Txt size={12} color={colors.onSurfaceSecondary} numberOfLines={1}>
            {b.court_name} • {AUDIENCE_LABEL[b.gender]}
            {mode === "admin" ? ` • ${b.user_name}` : ""}
          </Txt>
        </View>
        <Badge label={STATUS[b.status]} color={color} testID={`booking-status-${b.id}`} />
      </View>
      <View style={{ flexDirection: L.ROW, justifyContent: "space-between", alignItems: "center" }}>
        <Txt weight="semi" size={14} testID={`booking-when-${b.id}`}>
          {dayjs(b.date).format("dddd D MMMM")} • {b.start} - {b.end}
        </Txt>
        <Txt weight="bold" size={15} color={colors.brand}>
          {sar(b.price)}
        </Txt>
      </View>
      <Txt size={12} color={colors.muted}>
        {b.payment_method === "stripe" ? "بطاقة" : "نقداً في الملعب"}{b.payment_status === "paid" ? " • مدفوع" : ""}
        {mode !== "user" ? ` • عمولة ${b.commission_percent}% = ${sar(b.commission)}` : ""}
        {b.cancel_reason ? ` • ${b.cancel_reason}` : ""}
      </Txt>
      {b.refund_required && (
        <Txt size={12} color={colors.warning}>
          يلزم استرداد المبلغ
        </Txt>
      )}
      {b.status === "confirmed" && upcoming && mode !== "admin" && (
        <View style={{ flexDirection: L.ROW, gap: 8 }}>
          {mode === "user" && <Button testID={`booking-create-activity-${b.id}`} title="أنشئ نشاطاً لهذا الحجز" small icon="account-group-outline" style={{ flex: 1 }} onPress={createActivity} />}
          {(mode === "venue" || b.payment_status === "unpaid") && !confirming && (
            <Button testID={`booking-cancel-${b.id}`} title="إلغاء الحجز" small variant="danger" onPress={() => setConfirming(true)} />
          )}
        </View>
      )}
      {confirming && b.status === "confirmed" && (
        <View style={{ gap: 8 }}>
          {mode === "venue" && <Input testID={`booking-cancel-reason-${b.id}`} label="سبب الإلغاء (يصل للاعب)" value={reason} onChangeText={setReason} />}
          <View style={{ flexDirection: L.ROW, gap: 8 }}>
            <Button testID={`booking-cancel-confirm-${b.id}`} title="تأكيد الإلغاء" small style={{ flex: 1 }} loading={cancel.isPending} onPress={() => cancel.mutate()} />
            <Button testID={`booking-cancel-back-${b.id}`} title="تراجع" small variant="ghost" onPress={() => setConfirming(false)} />
          </View>
        </View>
      )}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  card: { gap: 8, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: c.border, backgroundColor: c.surfaceSecondary },
}));
