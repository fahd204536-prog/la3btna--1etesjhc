import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Image } from "expo-image";
import { Pressable, Switch, View } from "react-native";

import { api, Booking, Category, Contract, fileUrl, Negotiation, Partner, Subscription } from "@/src/api";
import { BookingCard } from "@/src/components/BookingCard";
import { NegotiationRow, SubscriptionCard } from "@/src/components/SubscriptionCards";
import { usePickImage } from "@/src/pickImage";
import { makeStyles, useTheme } from "@/src/theme";
import { useToast } from "@/src/toast";
import { Button, Chip, EmptyState, HScroll, Icon, IconName, Input, Loader, ROW, Segmented, Txt } from "@/src/ui";

const ICONS: IconName[] = ["tshirt-crew", "shoe-cleat", "dumbbell", "trophy", "medal", "palette-outline", "bag-personal-outline", "food-apple-outline", "controller-classic-outline", "watch", "tag-outline", "soccer", "tennis", "basketball", "bottle-tonic-outline", "glasses"];

function CategoryEditor({ c, onDone }: { c?: Category; onDone: () => void }) {
  const { colors } = useTheme();
  const toast = useToast();
  const [f, setF] = useState({ name: c?.name ?? "", icon: c?.icon ?? "tag-outline", image: c?.image ?? "", hidden: c?.hidden ?? false });
  const { pick, uploading } = usePickImage();
  const m = useMutation({
    mutationFn: () => api(c ? `/admin/categories/${c.id}` : "/admin/categories", { method: c ? "PUT" : "POST", body: { ...f, name: f.name.trim() } }),
    onSuccess: () => {
      toast(c ? "تم حفظ التصنيف" : "تمت إضافة التصنيف");
      onDone();
    },
    onError: (e: Error) => toast(e.message, "error"),
  });
  const id = c?.id ?? "new";
  return (
    <View style={{ gap: 10 }}>
      <Input testID={`category-name-${id}`} label="اسم التصنيف" value={f.name} onChangeText={(v) => setF({ ...f, name: v })} />
      <Txt weight="semi" size={13} color={colors.onSurfaceSecondary}>
        الأيقونة
      </Txt>
      <HScroll contentContainerStyle={{ gap: 8 }}>
        {ICONS.map((ic) => (
          <Pressable key={ic} testID={`category-icon-${id}-${ic}`} onPress={() => setF({ ...f, icon: ic })} style={{ width: 44, height: 44, borderRadius: 12, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: f.icon === ic ? colors.brand : colors.border, backgroundColor: f.icon === ic ? colors.brandTertiary : colors.surfaceTertiary }}>
            <Icon name={ic} size={22} color={colors.brand} />
          </Pressable>
        ))}
      </HScroll>
      <View style={{ flexDirection: ROW, alignItems: "center", gap: 10 }}>
        {f.image ? <Image source={{ uri: fileUrl(f.image) }} style={{ width: 44, height: 44, borderRadius: 10 }} /> : null}
        <Button testID={`category-image-${id}`} title={f.image ? "تغيير الصورة" : "صورة (اختياري)"} small variant="secondary" icon="image-outline" loading={uploading} onPress={async () => { const p = await pick([1, 1]); if (p) setF({ ...f, image: p }); }} />
        {f.image ? <Button testID={`category-image-remove-${id}`} title="إزالة" small variant="ghost" onPress={() => setF({ ...f, image: "" })} /> : null}
      </View>
      <View style={{ flexDirection: ROW, alignItems: "center", justifyContent: "space-between" }}>
        <Txt size={14}>مخفي من المتجر</Txt>
        <Switch testID={`category-hidden-${id}`} value={f.hidden} onValueChange={(v) => setF({ ...f, hidden: v })} trackColor={{ true: colors.brandPrimary, false: colors.surfaceTertiary }} thumbColor={colors.brand} />
      </View>
      <Button testID={`category-save-${id}`} title="حفظ" small icon="content-save-outline" disabled={f.name.trim().length < 2} loading={m.isPending} onPress={() => m.mutate()} />
    </View>
  );
}

export function CategoriesManager() {
  const { colors } = useTheme();
  const s = useStyles();
  const qc = useQueryClient();
  const toast = useToast();
  const [editing, setEditing] = useState<string | null>(null);
  const q = useQuery({ queryKey: ["admin-categories"], queryFn: () => api<Category[]>("/admin/categories") });
  const done = () => {
    setEditing(null);
    qc.invalidateQueries({ queryKey: ["admin-categories"] });
    qc.invalidateQueries({ queryKey: ["categories"] });
    qc.invalidateQueries({ queryKey: ["store-home"] });
  };
  const move = async (i: number, dir: -1 | 1) => {
    const list = [...(q.data ?? [])];
    const j = i + dir;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    qc.setQueryData(["admin-categories"], list);
    try {
      await api("/admin/categories/reorder", { method: "POST", body: { ids: list.map((c) => c.id) } });
    } catch (e: any) {
      toast(e.message, "error");
    }
    done();
  };
  if (q.isLoading) return <Loader />;
  return (
    <View style={{ gap: 10 }}>
      {editing === "new" ? (
        <View style={s.card}>
          <CategoryEditor onDone={done} />
        </View>
      ) : (
        <Button testID="category-add" title="إضافة تصنيف" icon="plus" onPress={() => setEditing("new")} />
      )}
      {(q.data ?? []).map((c, i) => (
        <View key={c.id} style={s.card} testID={`category-row-${c.key}`}>
          <View style={{ flexDirection: ROW, alignItems: "center", gap: 10 }}>
            <Icon name={c.icon as IconName} size={24} color={c.hidden ? colors.muted : colors.brand} />
            <View style={{ flex: 1 }}>
              <Txt weight="bold" size={14} color={c.hidden ? colors.muted : colors.onSurface}>
                {c.name}
              </Txt>
              <Txt size={11} color={colors.muted}>
                {c.products_count ?? 0} منتج{c.hidden ? " • مخفي" : ""}
              </Txt>
            </View>
            <Pressable testID={`category-up-${c.key}`} onPress={() => move(i, -1)} style={s.mini} hitSlop={4}>
              <Icon name="arrow-up" size={18} color={colors.onSurface} />
            </Pressable>
            <Pressable testID={`category-down-${c.key}`} onPress={() => move(i, 1)} style={s.mini} hitSlop={4}>
              <Icon name="arrow-down" size={18} color={colors.onSurface} />
            </Pressable>
            <Pressable testID={`category-edit-${c.key}`} onPress={() => setEditing(editing === c.id ? null : c.id)} style={s.mini} hitSlop={4}>
              <Icon name="pencil-outline" size={18} color={colors.brand} />
            </Pressable>
          </View>
          {editing === c.id && <CategoryEditor c={c} onDone={done} />}
        </View>
      ))}
    </View>
  );
}

export function ContractEditor({ p }: { p: Partner }) {
  const { colors } = useTheme();
  const toast = useToast();
  const qc = useQueryClient();
  const c = p.contract as Contract;
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ commission: String(c.commission_percent), discount: String(c.discount_percent), fee: String(c.monthly_fee ?? 0), notes: c.notes });
  const m = useMutation({
    mutationFn: () =>
      api(`/admin/partners/${p.id}/contract`, {
        method: "PUT",
        body: { commission_percent: Number(f.commission), discount_percent: Number(f.discount), monthly_fee: Number(f.fee || 0), start_date: c.start_date, notes: f.notes },
      }),
    onSuccess: () => {
      toast("تم تحديث العقد");
      setOpen(false);
      qc.invalidateQueries({ queryKey: ["admin-partners"] });
    },
    onError: (e: Error) => toast(e.message, "error"),
  });
  if (!open) return <Button testID={`contract-edit-${p.id}`} title="تعديل العقد" small variant="secondary" icon="file-document-edit-outline" onPress={() => setOpen(true)} />;
  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: ROW, gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Input testID={`contract-edit-commission-${p.id}`} label="العمولة %" keyboardType="numeric" value={f.commission} onChangeText={(v) => setF({ ...f, commission: v })} />
        </View>
        <View style={{ flex: 1 }}>
          <Input testID={`contract-edit-discount-${p.id}`} label="الخصم %" keyboardType="numeric" value={f.discount} onChangeText={(v) => setF({ ...f, discount: v })} />
        </View>
        <View style={{ flex: 1 }}>
          <Input testID={`contract-edit-fee-${p.id}`} label="رسوم شهرية" keyboardType="numeric" value={f.fee} onChangeText={(v) => setF({ ...f, fee: v })} />
        </View>
      </View>
      <Txt size={11} color={colors.muted}>
        الرسوم الشهرية للعلم فقط (بدون فوترة). العمولة الجديدة تطبق على الحجوزات والطلبات القادمة.
      </Txt>
      <Input testID={`contract-edit-notes-${p.id}`} label="ملاحظات" value={f.notes} onChangeText={(v) => setF({ ...f, notes: v })} />
      <View style={{ flexDirection: ROW, gap: 8 }}>
        <Button testID={`contract-save-${p.id}`} title="حفظ العقد" small style={{ flex: 1 }} loading={m.isPending} disabled={isNaN(Number(f.commission)) || isNaN(Number(f.discount)) || isNaN(Number(f.fee))} onPress={() => m.mutate()} />
        <Button testID={`contract-cancel-${p.id}`} title="إلغاء" small variant="ghost" onPress={() => setOpen(false)} />
      </View>
    </View>
  );
}

export function VenuesActivity() {
  const [tab, setTab] = useState<"bookings" | "subscriptions" | "negotiations">("bookings");
  const q = useQuery({
    queryKey: ["admin-venues-activity"],
    queryFn: () => api<{ bookings: Booking[]; subscriptions: Subscription[]; negotiations: Negotiation[] }>("/admin/venues-activity"),
  });
  useFocusEffect(
    useCallback(() => {
      q.refetch();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []),
  );
  if (q.isLoading) return <Loader />;
  const d = q.data;
  return (
    <View style={{ gap: 12 }}>
      <Segmented
        testID="admin-venues-tabs"
        value={tab}
        onChange={setTab}
        options={[
          { key: "bookings", label: "الحجوزات", badge: d?.bookings.length },
          { key: "subscriptions", label: "الاشتراكات", badge: d?.subscriptions.length },
          { key: "negotiations", label: "التفاوض", badge: d?.negotiations.length },
        ]}
      />
      {tab === "bookings" &&
        (d?.bookings.length ? d.bookings.map((b) => <BookingCard key={b.id} b={b} mode="admin" />) : <EmptyState testID="admin-bookings-empty" icon="calendar-blank-outline" title="لا توجد حجوزات بعد" />)}
      {tab === "subscriptions" &&
        (d?.subscriptions.length ? d.subscriptions.map((x) => <SubscriptionCard key={x.id} s={x} showUser />) : <EmptyState testID="admin-subs-empty" icon="card-account-details-outline" title="لا توجد اشتراكات بعد" />)}
      {tab === "negotiations" &&
        (d?.negotiations.length ? d.negotiations.map((n) => <NegotiationRow key={n.id} n={n} side="admin" />) : <EmptyState testID="admin-negs-empty" icon="handshake-outline" title="لا توجد مفاوضات بعد" />)}
    </View>
  );
}

export function AdminTabs<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { key: T; label: string; icon: IconName }[] }) {
  return (
    <HScroll style={{ height: 56, flexGrow: 0 }} contentContainerStyle={{ gap: 8, paddingHorizontal: 16, alignItems: "center" }} testID="admin-tabs">
      {options.map((o) => (
        <Chip key={o.key} testID={`admin-tabs-${o.key}`} label={o.label} icon={o.icon} selected={value === o.key} onPress={() => onChange(o.key)} />
      ))}
    </HScroll>
  );
}

const useStyles = makeStyles((c) => ({
  card: { gap: 10, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: c.border, backgroundColor: c.surfaceSecondary },
  mini: { width: 36, height: 36, borderRadius: 10, backgroundColor: c.surfaceTertiary, alignItems: "center", justifyContent: "center" },
}));
