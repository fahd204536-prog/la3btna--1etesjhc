import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import { Redirect, router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, Partner } from "@/src/api";
import { useAuth } from "@/src/auth";
import { OrdersManager, ProductsManager } from "@/src/components/StoreManagers";
import { formatAgo } from "@/src/hooks";
import { makeStyles, useTheme } from "@/src/theme";
import { useToast } from "@/src/toast";
import { Badge, Button, EmptyState, Input, Loader, ROW, ScreenBackground, ScreenHeader, Segmented, Txt } from "@/src/ui";

function ApplicationCard({ p }: { p: Partner }) {
  const { colors } = useTheme();
  const s = useStyles();
  const toast = useToast();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [c, setC] = useState({ commission: "10", discount: String(p.proposed_discount || 0), start: dayjs().format("YYYY-MM-DD"), notes: "" });
  const m = useMutation({
    mutationFn: (approve: boolean) =>
      api(`/admin/partners/${p.id}/decide`, {
        method: "POST",
        body: approve
          ? { approve, notes: c.notes, contract: { commission_percent: Number(c.commission), discount_percent: Number(c.discount), start_date: c.start, notes: c.notes } }
          : { approve, notes: c.notes },
      }),
    onSuccess: (_d, approve) => toast(approve ? "تم قبول الشريك وإرسال العقد" : "تم رفض الطلب", approve ? "success" : "info"),
    onError: (e: Error) => toast(e.message, "error"),
    onSettled: () => qc.invalidateQueries({ queryKey: ["admin-partners"] }),
  });
  const valid = !isNaN(Number(c.commission)) && !isNaN(Number(c.discount)) && /^\d{4}-\d{2}-\d{2}$/.test(c.start);

  return (
    <View style={s.card} testID={`application-${p.id}`}>
      <View style={{ flexDirection: ROW, justifyContent: "space-between", alignItems: "center", gap: 8 }}>
        <Txt weight="bold" size={15} style={{ flex: 1 }}>
          {p.company_name}
        </Txt>
        <Badge label={p.business_type} color={colors.brand} />
      </View>
      <Txt size={12} color={colors.onSurfaceSecondary}>
        {p.contact_name} • {p.phone} • {p.email} • {p.city}
      </Txt>
      <Txt size={13}>{p.offering}</Txt>
      <Txt size={12} color={colors.muted}>
        خصم مقترح {p.proposed_discount}% • {formatAgo(p.created_at)}
        {p.notes ? ` • ${p.notes}` : ""}
      </Txt>
      {open ? (
        <View style={{ gap: 10 }}>
          <View style={{ flexDirection: ROW, gap: 8 }}>
            <View style={{ flex: 1 }}>
              <Input testID={`contract-commission-${p.id}`} label="العمولة %" keyboardType="numeric" value={c.commission} onChangeText={(v) => setC({ ...c, commission: v })} />
            </View>
            <View style={{ flex: 1 }}>
              <Input testID={`contract-discount-${p.id}`} label="الخصم %" keyboardType="numeric" value={c.discount} onChangeText={(v) => setC({ ...c, discount: v })} />
            </View>
          </View>
          <Input testID={`contract-start-${p.id}`} label="تاريخ البدء (YYYY-MM-DD)" value={c.start} onChangeText={(v) => setC({ ...c, start: v })} />
          <Input testID={`contract-notes-${p.id}`} label="ملاحظات" multiline value={c.notes} onChangeText={(v) => setC({ ...c, notes: v })} />
          <View style={{ flexDirection: ROW, gap: 8 }}>
            <Button testID={`application-approve-${p.id}`} title="قبول العقد" small icon="check" style={{ flex: 1 }} disabled={!valid || m.isPending} loading={m.isPending && m.variables} onPress={() => m.mutate(true)} />
            <Button testID={`application-reject-${p.id}`} title="رفض" small icon="close" variant="danger" style={{ flex: 1 }} disabled={m.isPending} loading={m.isPending && !m.variables} onPress={() => m.mutate(false)} />
          </View>
        </View>
      ) : (
        <Button testID={`application-review-${p.id}`} title="مراجعة واتخاذ قرار" small variant="secondary" onPress={() => setOpen(true)} />
      )}
    </View>
  );
}

function PartnersList({ status }: { status: "pending" | "approved" }) {
  const { colors } = useTheme();
  const s = useStyles();
  const q = useQuery({ queryKey: ["admin-partners", status], queryFn: () => api<Partner[]>(`/admin/partners?status=${status}`) });
  useFocusEffect(
    useCallback(() => {
      q.refetch();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []),
  );
  if (q.isLoading) return <Loader />;
  if (!q.data?.length)
    return <EmptyState testID={`admin-${status}-empty`} icon={status === "pending" ? "inbox-outline" : "handshake-outline"} title={status === "pending" ? "لا توجد طلبات شراكة جديدة" : "لا يوجد شركاء بعد"} />;
  if (status === "pending") return <View style={{ gap: 12 }}>{q.data.map((p) => <ApplicationCard key={p.id} p={p} />)}</View>;
  return (
    <View style={{ gap: 12 }}>
      {q.data.map((p) => (
        <View key={p.id} style={s.card} testID={`partner-${p.id}`}>
          <View style={{ flexDirection: ROW, justifyContent: "space-between", alignItems: "center" }}>
            <Txt weight="bold" size={15}>
              {p.company_name}
            </Txt>
            <Badge label="شريك نشط" color={colors.success} />
          </View>
          <Txt size={12} color={colors.onSurfaceSecondary}>
            {p.business_type} • {p.city} • {p.phone}
          </Txt>
          {p.contract && (
            <Txt size={13} color={colors.brand}>
              عمولة {p.contract.commission_percent}% • خصم {p.contract.discount_percent}% • من {p.contract.start_date}
            </Txt>
          )}
        </View>
      ))}
    </View>
  );
}

export default function Admin() {
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const [tab, setTab] = useState<"applications" | "partners" | "products" | "orders">("applications");
  if (!user) return <Redirect href="/auth" />;
  if (user.role !== "owner") return <Redirect href="/(tabs)/store" />;
  return (
    <View style={s.root}>
      <ScreenBackground variant="silk" />
      <ScreenHeader title="إدارة المتجر" subtitle="الشراكات، منتجات البراند والطلبات" onBack={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)/store"))} />
      <View style={{ paddingHorizontal: 16, paddingBottom: 4 }}>
        <View>
          <Segmented
            testID="admin-tabs"
            value={tab}
            onChange={setTab}
            options={[
              { key: "applications", label: "الشراكات" },
              { key: "partners", label: "الشركاء" },
              { key: "products", label: "البراند" },
              { key: "orders", label: "المبيعات" },
            ]}
          />
        </View>
      </View>
      <KeyboardAwareScrollView bottomOffset={24} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: insets.bottom + 24 }}>
        {tab === "applications" && <PartnersList status="pending" />}
        {tab === "partners" && <PartnersList status="approved" />}
        {tab === "products" && <ProductsManager emptyTitle="لا توجد منتجات براند بعد" />}
        {tab === "orders" && <OrdersManager showCommission />}
      </KeyboardAwareScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  card: { gap: 6, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: c.border, backgroundColor: c.surfaceSecondary },
}));
