import { useQuery } from "@tanstack/react-query";
import dayjs from "dayjs";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { FlatList, RefreshControl, View } from "react-native";

import { api } from "@/src/api";
import { sar } from "@/src/cart";
import { payDues } from "@/src/components/FeePrompt";
import { makeStyles, useTheme } from "@/src/theme";
import { useToast } from "@/src/toast";
import { Button, EmptyState, Loader, ScreenBackground, ScreenHeader, Txt, L } from "@/src/ui";

type Dues = {
  dues: number;
  credit: number;
  fee: number;
  limit: number;
  blocked: boolean;
  min_charge: number;
  pay_amount: number;
  history: { kind: "fee" | "payment" | "refund"; amount: number; reason: string; from_credit: number; to_dues: number; credit_added: number; created_at: string }[];
};

export default function MyDues() {
  const { colors } = useTheme();
  const s = useStyles();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const q = useQuery({ queryKey: ["my-dues"], queryFn: () => api<Dues>("/me/dues") });
  useFocusEffect(
    useCallback(() => {
      q.refetch();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []),
  );
  const pay = async () => {
    setBusy(true);
    try {
      await payDues();
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setBusy(false);
    }
  };
  const d = q.data;
  return (
    <View style={s.root}>
      <ScreenBackground variant="silk" />
      <ScreenHeader title="مستحقاتي" subtitle="رسوم تأكيد الحجز (الجدية)" onBack={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)/profile"))} />
      {q.isLoading || !d ? (
        <Loader />
      ) : (
        <FlatList
          testID="dues-history"
          data={d.history}
          keyExtractor={(_, i) => String(i)}
          contentContainerStyle={{ padding: 16, gap: 10, paddingBottom: 32 }}
          refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => { q.refetch(); }} tintColor={colors.brand} />}
          ListHeaderComponent={
            <View style={{ gap: 12, marginBottom: 6 }}>
              <View style={{ flexDirection: L.ROW, gap: 8 }}>
                <View style={[s.stat, d.blocked && { borderColor: colors.error }]} testID="dues-amount">
                  <Txt weight="bold" size={22} color={d.dues > 0 ? colors.warning : colors.success}>
                    {sar(d.dues)}
                  </Txt>
                  <Txt size={12} color={colors.onSurfaceSecondary}>
                    المستحقات
                  </Txt>
                </View>
                <View style={s.stat} testID="dues-credit">
                  <Txt weight="bold" size={22} color={colors.brand}>
                    {sar(d.credit)}
                  </Txt>
                  <Txt size={12} color={colors.onSurfaceSecondary}>
                    الرصيد
                  </Txt>
                </View>
              </View>
              {d.blocked && (
                <Txt size={13} color={colors.error} testID="dues-blocked">
                  وصلت مستحقاتك للحد ({sar(d.limit)}) — لا يمكنك حجز ملعب أو الانضمام لفعالية مرتبطة بحجز حتى السداد.
                </Txt>
              )}
              <Txt size={12} color={colors.muted}>
                رسوم الجدية {sar(d.fee)} لكل تأكيد حجز أو مشاركة. أقل مبلغ للدفع بالبطاقة {sar(d.min_charge)}، والزيادة تُضاف لرصيدك وتُستخدم تلقائياً.
              </Txt>
              <Button testID="dues-pay" title={d.dues > 0 ? `ادفع ${sar(d.pay_amount)}` : "لا توجد مستحقات"} icon="credit-card-outline" disabled={d.dues <= 0} loading={busy} onPress={pay} />
              <Txt weight="bold" size={16} color={colors.brand}>
                السجل
              </Txt>
            </View>
          }
          renderItem={({ item: h }) => (
            <View style={s.row}>
              <View style={{ flex: 1 }}>
                <Txt weight="semi" size={14}>
                  {h.kind === "payment" ? "سداد" : h.kind === "refund" ? `استرداد: ${h.reason}` : h.reason}
                </Txt>
                <Txt size={11} color={colors.muted}>
                  {dayjs(h.created_at).format("D MMM h:mm A")}
                  {h.kind === "fee" && h.from_credit ? ` • من الرصيد ${sar(h.from_credit)}` : ""}
                  {h.kind !== "fee" && h.credit_added ? ` • أُضيف للرصيد ${sar(h.credit_added)}` : ""}
                </Txt>
              </View>
              <Txt weight="bold" size={15} color={h.kind !== "fee" ? colors.success : colors.onSurface}>
                {h.kind !== "fee" ? "+" : "-"}
                {sar(h.amount)}
              </Txt>
            </View>
          )}
          ListEmptyComponent={<EmptyState testID="dues-empty" icon="receipt-text-outline" title="لا يوجد سجل بعد" />}
        />
      )}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  stat: { flex: 1, alignItems: "center", gap: 2, paddingVertical: 14, borderRadius: 14, borderWidth: 1, borderColor: c.border, backgroundColor: c.surfaceSecondary },
  row: { flexDirection: L.ROW, alignItems: "center", gap: 10, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: c.border, backgroundColor: c.surfaceSecondary },
}));
