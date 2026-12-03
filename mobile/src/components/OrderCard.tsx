import { useMutation, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import { Image } from "expo-image";
import { useState } from "react";
import { TextInput, View } from "react-native";

import { api, fileUrl, Order, OrderItem } from "@/src/api";
import { ORDER_STATUS, sar } from "@/src/cart";
import { formatAgo } from "@/src/hooks";
import { makeStyles, useTheme } from "@/src/theme";
import { useToast } from "@/src/toast";
import { Badge, Button, FONT, Icon, Txt, L } from "@/src/ui";

type Role = "buyer" | "partner" | "owner";
const STEPS = [
  { key: "new", label: "تم الطلب" },
  { key: "sent", label: "أرسله الشريك" },
  { key: "verified", label: "تم التحقق" },
  { key: "shipped", label: "شُحن" },
  { key: "delivered", label: "تم التسليم" },
];
const STEP_INDEX: Record<string, number> = { pending_payment: -1, new: 0, sent: 1, shortage: 1, verified: 2, shipped: 3, delivered: 4 };

function Timeline({ o }: { o: Order }) {
  const { colors } = useTheme();
  const s = useStyles();
  const cur = STEP_INDEX[o.status] ?? -1;
  if (o.status === "cancelled" || cur < 0) return null;
  const brandOnly = o.items.every((i) => !i.partner_id);
  return (
    <View style={{ gap: 8 }} testID={`order-timeline-${o.id}`}>
      <View style={{ flexDirection: L.ROW, alignItems: "flex-start" }}>
        {STEPS.map((st, i) => {
          if (brandOnly && st.key === "sent") return null;
          const done = i <= cur;
          const warn = o.status === "shortage" && i === 1;
          const c = warn ? colors.warning : done ? colors.brand : colors.surfaceTertiary;
          return (
            <View key={st.key} style={{ flex: 1, alignItems: "center", gap: 4 }} testID={`order-step-${st.key}-${o.id}`}>
              <View style={[s.dot, { backgroundColor: done ? c : colors.surfaceTertiary, borderColor: c }]}>
                {done && <Icon name={warn ? "alert" : "check"} size={12} color={colors.onBrandPrimary} />}
              </View>
              <Txt size={10} weight={done ? "bold" : "regular"} color={done ? colors.onSurface : colors.muted} style={{ textAlign: "center" }}>
                {warn ? "نقص بالكمية" : st.label}
              </Txt>
            </View>
          );
        })}
      </View>
      {(o.timeline ?? [])
        .slice()
        .reverse()
        .slice(0, 4)
        .map((e, i) => (
          <Txt key={i} size={11} color={colors.muted}>
            {dayjs(e.at).format("D MMM h:mm A")} — {e.label}
            {e.note ? `: ${e.note}` : ""}
          </Txt>
        ))}
    </View>
  );
}

function ItemRow({ o, i, role, onDone }: { o: Order; i: OrderItem; role: Role; onDone: () => void }) {
  const { colors } = useTheme();
  const s = useStyles();
  const toast = useToast();
  const [qty, setQty] = useState(String(i.qty));
  const [confirmProceed, setConfirmProceed] = useState(false);
  const awaiting = i.status === "sent" || i.status === "shortage" || (i.status === "new" && !i.partner_id);
  const verify = useMutation({
    mutationFn: () => api(`/admin/orders/${o.id}/verify`, { method: "POST", body: { lines: [{ index: i.index, received_qty: parseInt(qty || "0", 10) }] } }),
    onSuccess: (r: any) => toast(r.status === "shortage" ? "تم تسجيل نقص في الكمية وإشعار الشريك" : "تم التحقق من الكمية", r.status === "shortage" ? "info" : "success"),
    onError: (e: Error) => toast(e.message, "error"),
    onSettled: onDone,
  });
  const proceed = useMutation({
    mutationFn: () => api(`/admin/orders/${o.id}/proceed`, { method: "POST", body: { index: i.index } }),
    onSuccess: () => toast("تمت المتابعة بالكمية المتوفرة"),
    onError: (e: Error) => toast(e.message, "error"),
    onSettled: onDone,
  });
  const result =
    i.received_qty == null ? null : i.shortage_qty > 0 && i.status === "shortage" ? (
      <Txt size={12} color={colors.warning} testID={`order-item-result-${o.id}-${i.index}`}>
        نقص {i.shortage_qty} — استلمت لعبتنا {i.received_qty} من {i.qty}
      </Txt>
    ) : i.refund_amount > 0 ? (
      <Txt size={12} color={colors.warning} testID={`order-item-result-${o.id}-${i.index}`}>
        تمت المتابعة بـ {i.received_qty} من {i.qty} • {o.payment_status === "paid" ? "استرداد" : "خصم"} {sar(i.refund_amount)}
      </Txt>
    ) : (
      <Txt size={12} color={colors.success} testID={`order-item-result-${o.id}-${i.index}`}>
        الكمية مطابقة ({i.received_qty}/{i.qty})
      </Txt>
    );
  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: L.ROW, alignItems: "center", gap: 10 }}>
        <Image source={{ uri: fileUrl(i.image) }} style={s.img} contentFit="cover" />
        <View style={{ flex: 1 }}>
          <Txt weight="semi" size={13} numberOfLines={1}>
            {i.refund_amount > 0 ? `${i.received_qty}/${i.qty}` : i.qty}× {i.name}
            {i.size ? ` (${i.size})` : ""}
          </Txt>
          <Txt size={11} color={colors.brand}>
            {i.partner_name}
            {role !== "buyer" && i.status !== o.status ? ` • ${ORDER_STATUS[i.status] ?? i.status}` : ""}
            {role !== "buyer" && i.commission_percent ? ` • عمولة ${i.commission_percent}% = ${sar(i.commission)}` : ""}
          </Txt>
        </View>
        <Txt size={13}>{sar(i.line_total)}</Txt>
      </View>
      {role !== "buyer" ? result : i.refund_amount > 0 ? <Txt size={12} color={colors.warning}>توفر {i.received_qty} من {i.qty} • {o.payment_status === "paid" ? `يُسترد ${sar(i.refund_amount)}` : `خُصم ${sar(i.refund_amount)} من المبلغ`}</Txt> : null}
      {role === "owner" && awaiting && (
        <View style={{ flexDirection: L.ROW, alignItems: "center", gap: 8 }}>
          <Txt size={12} color={colors.onSurfaceSecondary}>
            الكمية المستلمة
          </Txt>
          <TextInput testID={`order-received-${o.id}-${i.index}`} value={qty} onChangeText={setQty} keyboardType="number-pad" style={s.qty} />
          <Button testID={`order-verify-${o.id}-${i.index}`} title="استلام والتحقق" small style={{ flex: 1 }} loading={verify.isPending} onPress={() => verify.mutate()} />
        </View>
      )}
      {role === "owner" && i.status === "shortage" && (
        <View style={{ gap: 4 }}>
          {confirmProceed ? (
            <View style={{ flexDirection: L.ROW, gap: 8 }}>
              <Button testID={`order-proceed-confirm-${o.id}-${i.index}`} title={`تأكيد: ${i.received_qty} فقط و${o.payment_status === "paid" ? "استرداد" : "خصم"} ${sar(i.unit_price * i.shortage_qty)}`} small style={{ flex: 1 }} loading={proceed.isPending} onPress={() => proceed.mutate()} />
              <Button testID={`order-proceed-cancel-${o.id}-${i.index}`} title="تراجع" small variant="ghost" onPress={() => setConfirmProceed(false)} />
            </View>
          ) : (
            <Button testID={`order-proceed-${o.id}-${i.index}`} title={`متابعة بالكمية المتوفرة (${i.received_qty}) و${o.payment_status === "paid" ? "استرداد" : "خصم"} الباقي`} small variant="secondary" onPress={() => setConfirmProceed(true)} />
          )}
          <Txt size={11} color={colors.muted}>
            أو انتظر وصول الباقي من الشريك ثم أدخل الكمية الكلية المستلمة
          </Txt>
        </View>
      )}
    </View>
  );
}

export function OrderCard({ o, role = "buyer" }: { o: Order; role?: Role }) {
  const { colors } = useTheme();
  const s = useStyles();
  const qc = useQueryClient();
  const toast = useToast();
  const refresh = () => qc.invalidateQueries({ queryKey: [role === "buyer" ? "my-orders" : "manage-orders"] });
  const statusColor =
    o.status === "delivered" || o.status === "verified" ? colors.success : o.status === "cancelled" ? colors.error : o.status === "pending_payment" || o.status === "shortage" ? colors.warning : colors.brand;
  const act = useMutation({
    mutationFn: (v: { path: string; body?: object }) => api(v.path, { method: "POST", body: v.body }),
    onSuccess: () => toast("تم تحديث الطلب"),
    onError: (e: Error) => toast(e.message, "error"),
    onSettled: refresh,
  });
  const items = o.items.map((i, idx) => ({ ...i, index: i.index ?? idx }));
  const canSend = role === "partner" && items.some((i) => i.status === "new" || i.status === "shortage") && o.status !== "pending_payment";

  return (
    <View style={s.card} testID={`order-${o.id}`}>
      <View style={{ flexDirection: L.ROW, alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <Txt weight="bold" size={15}>
          طلب #{o.id.slice(-6)}
        </Txt>
        <Badge label={ORDER_STATUS[o.status] ?? o.status} color={statusColor} testID={`order-status-${o.id}`} />
      </View>
      <Txt size={12} color={colors.muted}>
        {formatAgo(o.created_at)} • {o.payment_method === "stripe" ? "بطاقة" : "الدفع عند الاستلام"} • {o.payment_status === "paid" ? "مدفوع" : "غير مدفوع"}
        {role !== "buyer" ? ` • ${o.user_name}` : ""}
      </Txt>
      {role !== "partner" && <Timeline o={o} />}
      {items.map((i) => (
        <ItemRow key={`${i.index}-${i.product_id}`} o={o} i={i} role={role} onDone={refresh} />
      ))}
      <View style={{ flexDirection: L.ROW, justifyContent: "space-between" }}>
        <Txt weight="bold" size={14}>
          الإجمالي
        </Txt>
        <Txt weight="bold" size={15} color={colors.brand} testID={`order-total-${o.id}`}>
          {sar(o.total)}
        </Txt>
      </View>
      {o.refund_required && (
        <Txt size={12} color={colors.warning} testID={`order-refund-${o.id}`}>
          يلزم استرداد جزء من المبلغ أو كامله
        </Txt>
      )}
      {role === "buyer" && o.status === "pending_payment" && (
        <Button testID={`order-cancel-${o.id}`} title="إلغاء الطلب غير المدفوع" small variant="danger" loading={act.isPending} onPress={() => act.mutate({ path: `/orders/${o.id}/cancel` })} />
      )}
      {role !== "buyer" && (
        <Txt size={12} color={colors.onSurfaceSecondary} testID={`order-commission-${o.id}`}>
          عمولة لعبتنا: {sar(o.commission_total)}
        </Txt>
      )}
      {canSend && (
        <Button testID={`order-mark-sent-${o.id}`} title="أرسلت المنتجات إلى لعبتنا" icon="truck-fast-outline" small loading={act.isPending} onPress={() => act.mutate({ path: `/manage/orders/${o.id}/sent` })} />
      )}
      {role === "owner" && (
        <>
          <Txt size={12} color={colors.onSurfaceSecondary}>
            الشحن: {o.shipping.name} • {o.shipping.phone} • {o.shipping.city}، {o.shipping.address}
          </Txt>
          <View style={{ flexDirection: L.ROW, gap: 8 }}>
            {o.status === "verified" && (
              <Button testID={`order-ship-${o.id}`} title="شُحن للمشتري" icon="truck-delivery-outline" small style={{ flex: 1 }} loading={act.isPending} onPress={() => act.mutate({ path: `/admin/orders/${o.id}/status`, body: { status: "shipped" } })} />
            )}
            {o.status === "shipped" && (
              <Button testID={`order-deliver-${o.id}`} title="تم التسليم" icon="check-all" small style={{ flex: 1 }} loading={act.isPending} onPress={() => act.mutate({ path: `/admin/orders/${o.id}/status`, body: { status: "delivered" } })} />
            )}
            {!["delivered", "cancelled", "pending_payment"].includes(o.status) && (
              <Button testID={`order-admin-cancel-${o.id}`} title="إلغاء" small variant="danger" disabled={act.isPending} onPress={() => act.mutate({ path: `/admin/orders/${o.id}/status`, body: { status: "cancelled" } })} />
            )}
          </View>
        </>
      )}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  card: { gap: 10, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: c.border, backgroundColor: c.surfaceSecondary },
  img: { width: 44, height: 44, borderRadius: 8, backgroundColor: c.surfaceTertiary },
  dot: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  qty: { width: 64, height: 44, borderRadius: 10, borderWidth: 1, borderColor: c.border, backgroundColor: c.surfaceTertiary, color: c.onSurface, textAlign: "center", fontFamily: FONT.bold, fontSize: 16 },
}));
