import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import { View } from "react-native";

import { api, fileUrl, Order } from "@/src/api";
import { ORDER_STATUS, sar } from "@/src/cart";
import { formatAgo } from "@/src/hooks";
import { makeStyles, useTheme } from "@/src/theme";
import { useToast } from "@/src/toast";
import { Badge, Button, Chip, HScroll, ROW, Txt } from "@/src/ui";

const MANAGEABLE = ["pending", "processing", "shipped", "delivered", "cancelled"];

export function OrderCard({ o, manage, showCommission }: { o: Order; manage?: boolean; showCommission?: boolean }) {
  const { colors } = useTheme();
  const s = useStyles();
  const qc = useQueryClient();
  const toast = useToast();
  const statusColor =
    o.status === "delivered" ? colors.success : o.status === "cancelled" ? colors.error : o.status === "pending_payment" ? colors.warning : colors.brand;
  const m = useMutation({
    mutationFn: (status: string) => api(`/manage/orders/${o.id}`, { method: "PATCH", body: { status } }),
    onSuccess: () => toast("تم تحديث حالة الطلب"),
    onError: (e: Error) => toast(e.message, "error"),
    onSettled: () => qc.invalidateQueries({ queryKey: ["manage-orders"] }),
  });

  const cancel = useMutation({
    mutationFn: () => api(`/orders/${o.id}/cancel`, { method: "POST" }),
    onSuccess: () => toast("تم إلغاء الطلب", "info"),
    onError: (e: Error) => toast(e.message, "error"),
    onSettled: () => qc.invalidateQueries({ queryKey: ["my-orders"] }),
  });

  return (
    <View style={s.card} testID={`order-${o.id}`}>
      <View style={{ flexDirection: ROW, alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <Txt weight="bold" size={15}>
          طلب #{o.id.slice(-6)}
        </Txt>
        <Badge label={ORDER_STATUS[o.status] ?? o.status} color={statusColor} testID={`order-status-${o.id}`} />
      </View>
      <Txt size={12} color={colors.muted}>
        {formatAgo(o.created_at)} • {o.payment_method === "stripe" ? "بطاقة" : "الدفع عند الاستلام"} • {o.payment_status === "paid" ? "مدفوع" : "غير مدفوع"}
        {manage ? ` • ${o.user_name}` : ""}
      </Txt>
      {o.items.map((i, idx) => (
        <View key={idx} style={{ flexDirection: ROW, alignItems: "center", gap: 10 }}>
          <Image source={{ uri: fileUrl(i.image) }} style={s.img} contentFit="cover" />
          <View style={{ flex: 1 }}>
            <Txt weight="semi" size={13} numberOfLines={1}>
              {i.qty}× {i.name}
              {i.size ? ` (${i.size})` : ""}
            </Txt>
            <Txt size={11} color={colors.brand}>
              {i.partner_name}
              {i.status && i.status !== o.status ? ` • ${ORDER_STATUS[i.status] ?? i.status}` : ""}
              {showCommission && i.commission_percent ? ` • عمولة ${i.commission_percent}% = ${sar(i.commission)}` : ""}
            </Txt>
          </View>
          <Txt size={13}>{sar(i.line_total)}</Txt>
        </View>
      ))}
      <View style={{ flexDirection: ROW, justifyContent: "space-between" }}>
        <Txt weight="bold" size={14}>
          الإجمالي
        </Txt>
        <Txt weight="bold" size={15} color={colors.brand} testID={`order-total-${o.id}`}>
          {sar(o.total)}
        </Txt>
      </View>
      {o.refund_required && (
        <Txt size={12} color={colors.warning} testID={`order-refund-${o.id}`}>
          مدفوع ونفدت الكمية — يلزم استرداد المبلغ
        </Txt>
      )}
      {!manage && o.status === "pending_payment" && (
        <Button testID={`order-cancel-${o.id}`} title="إلغاء الطلب غير المدفوع" small variant="danger" loading={cancel.isPending} onPress={() => cancel.mutate()} />
      )}
      {showCommission && (
        <Txt size={12} color={colors.onSurfaceSecondary} testID={`order-commission-${o.id}`}>
          عمولة لعبتنا: {sar(o.commission_total)}
        </Txt>
      )}
      {manage && (
        <>
          <Txt size={12} color={colors.onSurfaceSecondary}>
            الشحن: {o.shipping.name} • {o.shipping.phone} • {o.shipping.city}، {o.shipping.address}
          </Txt>
          <HScroll contentContainerStyle={{ gap: 8 }}>
            {MANAGEABLE.map((st) => (
              <Chip key={st} tall testID={`order-set-${st}-${o.id}`} label={ORDER_STATUS[st]} selected={o.status === st} onPress={() => o.status !== st && m.mutate(st)} />
            ))}
          </HScroll>
        </>
      )}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  card: { gap: 8, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: c.border, backgroundColor: c.surfaceSecondary },
  img: { width: 44, height: 44, borderRadius: 8, backgroundColor: c.surfaceTertiary },
}));
