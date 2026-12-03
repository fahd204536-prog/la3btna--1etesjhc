import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Image } from "expo-image";
import { Pressable, ScrollView, Switch, View } from "react-native";

import {
  Announcement,
  api,
  Booking,
  Category,
  Contract,
  fileUrl,
  Negotiation,
  Partner,
  Subscription,
} from "@/src/api";
import { sar } from "@/src/cart";
import { BookingCard } from "@/src/components/BookingCard";
import {
  NegotiationRow,
  SubscriptionCard,
} from "@/src/components/SubscriptionCards";
import { SUBSCRIPTIONS_ENABLED } from "@/src/flags";
import { usePickImage } from "@/src/pickImage";
import { makeStyles, useTheme } from "@/src/theme";
import { useToast } from "@/src/toast";
import { Button, Chip, EmptyState, HScroll, Icon, IconName, Input, Loader, Segmented, Txt, L } from "@/src/ui";

const ICONS: IconName[] = [
  "tshirt-crew",
  "shoe-cleat",
  "dumbbell",
  "trophy",
  "medal",
  "palette-outline",
  "bag-personal-outline",
  "food-apple-outline",
  "controller-classic-outline",
  "watch",
  "tag-outline",
  "soccer",
  "tennis",
  "basketball",
  "bottle-tonic-outline",
  "glasses",
];

function CategoryEditor({ c, onDone }: { c?: Category; onDone: () => void }) {
  const { colors } = useTheme();
  const toast = useToast();
  const [f, setF] = useState({
    name: c?.name ?? "",
    icon: c?.icon ?? "tag-outline",
    image: c?.image ?? "",
    hidden: c?.hidden ?? false,
  });
  const { pick, uploading } = usePickImage();
  const m = useMutation({
    mutationFn: () =>
      api(c ? `/admin/categories/${c.id}` : "/admin/categories", {
        method: c ? "PUT" : "POST",
        body: { ...f, name: f.name.trim() },
      }),
    onSuccess: () => {
      toast(c ? "تم حفظ التصنيف" : "تمت إضافة التصنيف");
      onDone();
    },
    onError: (e: Error) => toast(e.message, "error"),
  });
  const id = c?.id ?? "new";
  return (
    <View style={{ gap: 10 }}>
      <Input
        testID={`category-name-${id}`}
        label="اسم التصنيف"
        value={f.name}
        onChangeText={(v) => setF({ ...f, name: v })}
      />
      <Txt weight="semi" size={13} color={colors.onSurfaceSecondary}>
        الأيقونة
      </Txt>
      <HScroll contentContainerStyle={{ gap: 8 }}>
        {ICONS.map((ic) => (
          <Pressable
            key={ic}
            testID={`category-icon-${id}-${ic}`}
            onPress={() => setF({ ...f, icon: ic })}
            style={{
              width: 44,
              height: 44,
              borderRadius: 12,
              alignItems: "center",
              justifyContent: "center",
              borderWidth: 1,
              borderColor: f.icon === ic ? colors.brand : colors.border,
              backgroundColor:
                f.icon === ic ? colors.brandTertiary : colors.surfaceTertiary,
            }}
          >
            <Icon name={ic} size={22} color={colors.brand} />
          </Pressable>
        ))}
      </HScroll>
      <View style={{ flexDirection: L.ROW, alignItems: "center", gap: 10 }}>
        {f.image ? (
          <Image
            source={{ uri: fileUrl(f.image) }}
            style={{ width: 44, height: 44, borderRadius: 10 }}
          />
        ) : null}
        <Button
          testID={`category-image-${id}`}
          title={f.image ? "تغيير الصورة" : "صورة (اختياري)"}
          small
          variant="secondary"
          icon="image-outline"
          loading={uploading}
          onPress={async () => {
            const p = await pick([1, 1]);
            if (p) setF({ ...f, image: p });
          }}
        />
        {f.image ? (
          <Button
            testID={`category-image-remove-${id}`}
            title="إزالة"
            small
            variant="ghost"
            onPress={() => setF({ ...f, image: "" })}
          />
        ) : null}
      </View>
      <View
        style={{
          flexDirection: L.ROW,
          alignItems: "center",
          justifyContent: "space-between",
        }}
      >
        <Txt size={14}>مخفي من المتجر</Txt>
        <Switch
          testID={`category-hidden-${id}`}
          value={f.hidden}
          onValueChange={(v) => setF({ ...f, hidden: v })}
          trackColor={{
            true: colors.brandPrimary,
            false: colors.surfaceTertiary,
          }}
          thumbColor={colors.brand}
        />
      </View>
      <Button
        testID={`category-save-${id}`}
        title="حفظ"
        small
        icon="content-save-outline"
        disabled={f.name.trim().length < 2}
        loading={m.isPending}
        onPress={() => m.mutate()}
      />
    </View>
  );
}

export function CategoriesManager() {
  const { colors } = useTheme();
  const s = useStyles();
  const qc = useQueryClient();
  const toast = useToast();
  const [editing, setEditing] = useState<string | null>(null);
  const q = useQuery({
    queryKey: ["admin-categories"],
    queryFn: () => api<Category[]>("/admin/categories"),
  });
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
      await api("/admin/categories/reorder", {
        method: "POST",
        body: { ids: list.map((c) => c.id) },
      });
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
        <Button
          testID="category-add"
          title="إضافة تصنيف"
          icon="plus"
          onPress={() => setEditing("new")}
        />
      )}
      {(q.data ?? []).map((c, i) => (
        <View key={c.id} style={s.card} testID={`category-row-${c.key}`}>
          <View style={{ flexDirection: L.ROW, alignItems: "center", gap: 10 }}>
            <Icon
              name={c.icon as IconName}
              size={24}
              color={c.hidden ? colors.muted : colors.brand}
            />
            <View style={{ flex: 1 }}>
              <Txt
                weight="bold"
                size={14}
                color={c.hidden ? colors.muted : colors.onSurface}
              >
                {c.name}
              </Txt>
              <Txt size={11} color={colors.muted}>
                {c.products_count ?? 0} منتج{c.hidden ? " • مخفي" : ""}
              </Txt>
            </View>
            <Pressable
              testID={`category-up-${c.key}`}
              onPress={() => move(i, -1)}
              style={s.mini}
              hitSlop={4}
            >
              <Icon name="arrow-up" size={18} color={colors.onSurface} />
            </Pressable>
            <Pressable
              testID={`category-down-${c.key}`}
              onPress={() => move(i, 1)}
              style={s.mini}
              hitSlop={4}
            >
              <Icon name="arrow-down" size={18} color={colors.onSurface} />
            </Pressable>
            <Pressable
              testID={`category-edit-${c.key}`}
              onPress={() => setEditing(editing === c.id ? null : c.id)}
              style={s.mini}
              hitSlop={4}
            >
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
  const [f, setF] = useState({
    commission: String(c.commission_percent),
    discount: String(c.discount_percent),
    fee: String(c.monthly_fee ?? 0),
    notes: c.notes,
  });
  const m = useMutation({
    mutationFn: () =>
      api(`/admin/partners/${p.id}/contract`, {
        method: "PUT",
        body: {
          commission_percent: Number(f.commission),
          discount_percent: Number(f.discount),
          monthly_fee: Number(f.fee || 0),
          start_date: c.start_date,
          notes: f.notes,
        },
      }),
    onSuccess: () => {
      toast("تم تحديث العقد");
      setOpen(false);
      qc.invalidateQueries({ queryKey: ["admin-partners"] });
    },
    onError: (e: Error) => toast(e.message, "error"),
  });
  if (!open)
    return (
      <Button
        testID={`contract-edit-${p.id}`}
        title="تعديل العقد"
        small
        variant="secondary"
        icon="file-document-edit-outline"
        onPress={() => setOpen(true)}
      />
    );
  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: L.ROW, gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Input
            testID={`contract-edit-commission-${p.id}`}
            label="العمولة %"
            keyboardType="numeric"
            value={f.commission}
            onChangeText={(v) => setF({ ...f, commission: v })}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Input
            testID={`contract-edit-discount-${p.id}`}
            label="الخصم %"
            keyboardType="numeric"
            value={f.discount}
            onChangeText={(v) => setF({ ...f, discount: v })}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Input
            testID={`contract-edit-fee-${p.id}`}
            label="رسوم شهرية"
            keyboardType="numeric"
            value={f.fee}
            onChangeText={(v) => setF({ ...f, fee: v })}
          />
        </View>
      </View>
      <Txt size={11} color={colors.muted}>
        الرسوم الشهرية للعلم فقط (بدون فوترة). العمولة الجديدة تطبق على الحجوزات
        والطلبات القادمة.
      </Txt>
      <Input
        testID={`contract-edit-notes-${p.id}`}
        label="ملاحظات"
        value={f.notes}
        onChangeText={(v) => setF({ ...f, notes: v })}
      />
      <View style={{ flexDirection: L.ROW, gap: 8 }}>
        <Button
          testID={`contract-save-${p.id}`}
          title="حفظ العقد"
          small
          style={{ flex: 1 }}
          loading={m.isPending}
          disabled={
            isNaN(Number(f.commission)) ||
            isNaN(Number(f.discount)) ||
            isNaN(Number(f.fee))
          }
          onPress={() => m.mutate()}
        />
        <Button
          testID={`contract-cancel-${p.id}`}
          title="إلغاء"
          small
          variant="ghost"
          onPress={() => setOpen(false)}
        />
      </View>
    </View>
  );
}

export function VenuesActivity() {
  const [tab, setTab] = useState<"bookings" | "subscriptions" | "negotiations">(
    "bookings",
  );
  const q = useQuery({
    queryKey: ["admin-venues-activity"],
    queryFn: () =>
      api<{
        bookings: Booking[];
        subscriptions: Subscription[];
        negotiations: Negotiation[];
      }>("/admin/venues-activity"),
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
      {SUBSCRIPTIONS_ENABLED && (
        <Segmented
          testID="admin-venues-tabs"
          value={tab}
          onChange={setTab}
          options={[
            { key: "bookings", label: "الحجوزات", badge: d?.bookings.length },
            {
              key: "subscriptions",
              label: "الاشتراكات",
              badge: d?.subscriptions.length,
            },
            {
              key: "negotiations",
              label: "التفاوض",
              badge: d?.negotiations.length,
            },
          ]}
        />
      )}
      {tab === "bookings" &&
        (d?.bookings.length ? (
          d.bookings.map((b) => <BookingCard key={b.id} b={b} mode="admin" />)
        ) : (
          <EmptyState
            testID="admin-bookings-empty"
            icon="calendar-blank-outline"
            title="لا توجد حجوزات بعد"
          />
        ))}
      {tab === "subscriptions" &&
        (d?.subscriptions.length ? (
          d.subscriptions.map((x) => (
            <SubscriptionCard key={x.id} s={x} showUser />
          ))
        ) : (
          <EmptyState
            testID="admin-subs-empty"
            icon="card-account-details-outline"
            title="لا توجد اشتراكات بعد"
          />
        ))}
      {tab === "negotiations" &&
        (d?.negotiations.length ? (
          d.negotiations.map((n) => (
            <NegotiationRow key={n.id} n={n} side="admin" />
          ))
        ) : (
          <EmptyState
            testID="admin-negs-empty"
            icon="handshake-outline"
            title="لا توجد مفاوضات بعد"
          />
        ))}
    </View>
  );
}

export function AdminTabs<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { key: T; label: string; icon: IconName }[];
}) {
  // keep the selected chip visible: remember each chip's x and scroll it into view
  const ref = useRef<any>(null);
  const pos = useRef<Record<string, { x: number; w: number }>>({});
  const [vw, setVw] = useState(0);
  const reveal = useCallback(
    (k: string, animated = true) => {
      const p = pos.current[k];
      if (p && vw) ref.current?.scrollTo({ x: Math.max(0, p.x - (vw - p.w) / 2), animated });
    },
    [vw],
  );
  useEffect(() => {
    reveal(value);
  }, [value, reveal]);
  return (
    <ScrollView
      ref={ref}
      horizontal
      showsHorizontalScrollIndicator={false}
      onLayout={(e) => setVw(e.nativeEvent.layout.width)}
      style={{ height: 56, minHeight: 56, flexGrow: 0, flexShrink: 0 }}
      contentContainerStyle={{ flexDirection: L.ROW, flexGrow: 1, gap: 8, paddingHorizontal: 16, alignItems: "center" }}
      testID="admin-tabs"
    >
      {options.map((o) => (
        <View
          key={o.key}
          onLayout={(e) => {
            pos.current[o.key] = { x: e.nativeEvent.layout.x, w: e.nativeEvent.layout.width };
            if (o.key === value) reveal(o.key, false);
          }}
        >
          <Chip testID={`admin-tabs-${o.key}`} label={o.label} icon={o.icon} selected={value === o.key} onPress={() => onChange(o.key)} />
        </View>
      ))}
    </ScrollView>
  );
}

const useStyles = makeStyles((c) => ({
  card: {
    gap: 10,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.surfaceSecondary,
  },
  mini: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: c.surfaceTertiary,
    alignItems: "center",
    justifyContent: "center",
  },
}));

type ComplaintGroup = {
  target_id: string;
  target_name: string;
  email: string;
  status: "active" | "suspended" | "banned";
  suspended_until: string | null;
  distinct_open: number;
  over_threshold: boolean;
  complaints: {
    id: string;
    complainant_name: string;
    reason_ar: string;
    description: string;
    activity_title: string;
    status: string;
    created_at: string;
  }[];
};

function ComplaintCard({
  g,
  threshold,
}: {
  g: ComplaintGroup;
  threshold: number;
}) {
  const { colors } = useTheme();
  const s = useStyles();
  const toast = useToast();
  const qc = useQueryClient();
  const [days, setDays] = useState("7");
  const [confirm, setConfirm] = useState<string | null>(null);
  const act = useMutation({
    mutationFn: (action: string) =>
      api(`/admin/users/${g.target_id}/action`, {
        method: "POST",
        body: { action, days: parseInt(days || "7", 10) },
      }),
    onSuccess: () => {
      toast("تم تنفيذ القرار");
      setConfirm(null);
    },
    onError: (e: Error) => toast(e.message, "error"),
    onSettled: () => qc.invalidateQueries({ queryKey: ["admin-complaints"] }),
  });
  const statusLabel =
    g.status === "banned"
      ? "مشطوب"
      : g.status === "suspended"
        ? `موقوف حتى ${(g.suspended_until ?? "").slice(0, 10)}`
        : "نشط";
  const ACTIONS = [
    { key: "dismiss", label: "رفض الشكوى", variant: "ghost" as const },
    { key: "warn", label: "إنذار", variant: "secondary" as const },
    {
      key: "suspend",
      label: `إيقاف ${days} يوم`,
      variant: "secondary" as const,
    },
    { key: "ban", label: "شطب نهائي", variant: "danger" as const },
  ];
  return (
    <View
      style={[s.card, g.over_threshold && { borderColor: colors.error }]}
      testID={`complaint-group-${g.target_id}`}
    >
      <View style={{ flexDirection: L.ROW, alignItems: "center", gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Txt weight="bold" size={15}>
            {g.target_name}
          </Txt>
          <Txt size={11} color={colors.muted}>
            {g.email} • {statusLabel}
          </Txt>
        </View>
        <Txt
          weight="bold"
          size={14}
          color={g.over_threshold ? colors.error : colors.brand}
          testID={`complaint-count-${g.target_id}`}
        >
          {g.distinct_open}/{threshold} مشتكين
        </Txt>
      </View>
      {g.complaints.slice(0, 5).map((c) => (
        <Txt
          key={c.id}
          size={12}
          color={c.status === "open" ? colors.onSurface : colors.muted}
        >
          • {c.reason_ar} — {c.complainant_name}
          {c.activity_title ? ` • ${c.activity_title}` : ""}
          {c.description ? `: ${c.description}` : ""}
          {c.status !== "open"
            ? c.status === "dismissed"
              ? " (مرفوضة)"
              : " (تم اتخاذ قرار)"
            : ""}
        </Txt>
      ))}
      {g.status !== "active" ? (
        <Button
          testID={`complaint-reactivate-${g.target_id}`}
          title="إعادة تفعيل الحساب"
          small
          variant="secondary"
          loading={act.isPending}
          onPress={() => act.mutate("reactivate")}
        />
      ) : confirm ? (
        <View style={{ flexDirection: L.ROW, gap: 8 }}>
          <Button
            testID={`complaint-confirm-${g.target_id}`}
            title={`تأكيد: ${ACTIONS.find((a) => a.key === confirm)?.label}`}
            small
            style={{ flex: 1 }}
            loading={act.isPending}
            onPress={() => act.mutate(confirm)}
          />
          <Button
            testID={`complaint-confirm-cancel-${g.target_id}`}
            title="تراجع"
            small
            variant="ghost"
            onPress={() => setConfirm(null)}
          />
        </View>
      ) : (
        <>
          <View style={{ flexDirection: L.ROW, alignItems: "flex-end", gap: 8 }}>
            <View style={{ width: 120 }}>
              <Input
                testID={`complaint-days-${g.target_id}`}
                label="أيام الإيقاف"
                keyboardType="number-pad"
                value={days}
                onChangeText={setDays}
              />
            </View>
          </View>
          <View style={{ flexDirection: L.ROW, flexWrap: "wrap", gap: 8 }}>
            {ACTIONS.map((a) => (
              <Button
                key={a.key}
                testID={`complaint-${a.key}-${g.target_id}`}
                title={a.label}
                small
                variant={a.variant}
                onPress={() => setConfirm(a.key)}
              />
            ))}
          </View>
        </>
      )}
    </View>
  );
}

export function ComplaintsPanel() {
  const q = useQuery({
    queryKey: ["admin-complaints"],
    queryFn: () =>
      api<{ threshold: number; users: ComplaintGroup[] }>("/admin/complaints"),
  });
  if (q.isLoading) return <Loader />;
  if (!q.data?.users.length)
    return (
      <EmptyState
        testID="complaints-empty"
        icon="shield-check-outline"
        title="لا توجد شكاوى"
      />
    );
  return (
    <View style={{ gap: 10 }}>
      {q.data.users.map((g) => (
        <ComplaintCard key={g.target_id} g={g} threshold={q.data!.threshold} />
      ))}
    </View>
  );
}

export function SettingsPanel() {
  const { colors } = useTheme();
  const toast = useToast();
  const q = useQuery({
    queryKey: ["admin-settings"],
    queryFn: () =>
      api<{
        complaint_threshold: number;
        pledge_text: string;
        pledge_text_en: string;
        pledge_version: number;
        confirm_fee: number;
        debt_limit: number;
      }>("/admin/settings"),
  });
  const [f, setF] = useState<{
    t: string;
    p: string;
    pe: string;
    fee: string;
    limit: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  if (q.isLoading || !q.data) return <Loader />;
  const v = f ?? {
    t: String(q.data.complaint_threshold),
    p: q.data.pledge_text,
    pe: q.data.pledge_text_en,
    fee: String(q.data.confirm_fee),
    limit: String(q.data.debt_limit),
  };
  const save = async () => {
    setBusy(true);
    try {
      await api("/admin/settings", {
        method: "PUT",
        body: {
          complaint_threshold: parseInt(v.t, 10),
          pledge_text: v.p,
          pledge_text_en: v.pe,
          confirm_fee: Number(v.fee),
          debt_limit: Number(v.limit),
        },
      });
      toast(
        v.p.trim() !== q.data!.pledge_text
          ? "تم الحفظ — سيُطلب من الجميع قبول التعهد الجديد"
          : "تم حفظ الإعدادات",
      );
      setF(null);
      q.refetch();
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={{ gap: 12 }}>
      <View style={{ flexDirection: L.ROW, gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Input
            testID="settings-fee"
            label="رسوم الجدية (ريال)"
            keyboardType="decimal-pad"
            value={v.fee}
            onChangeText={(fee) => setF({ ...v, fee })}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Input
            testID="settings-debt-limit"
            label="حد المستحقات (ريال)"
            keyboardType="decimal-pad"
            value={v.limit}
            onChangeText={(limit) => setF({ ...v, limit })}
          />
        </View>
      </View>
      <Input
        testID="settings-threshold"
        label="حد التنبيه (عدد المشتكين المختلفين)"
        keyboardType="number-pad"
        value={v.t}
        onChangeText={(t) => setF({ ...v, t })}
      />
      <Input
        testID="settings-pledge"
        label={`نص التعهد (الإصدار ${q.data.pledge_version})`}
        multiline
        value={v.p}
        onChangeText={(p) => setF({ ...v, p })}
      />
      <Input testID="settings-pledge-en" label="Pledge text (English)" multiline value={v.pe} onChangeText={(pe) => setF({ ...v, pe })} />
      <Txt size={11} color={colors.muted}>
        تعديل نص التعهد ينشئ إصداراً جديداً ويطلب من جميع المستخدمين الموافقة عليه
        مرة أخرى.
      </Txt>
      <Button
        testID="settings-save"
        title="حفظ الإعدادات"
        icon="content-save-outline"
        loading={busy}
        disabled={!(parseInt(v.t, 10) >= 1) || v.p.trim().length < 10}
        onPress={save}
      />
    </View>
  );
}

type FeesData = {
  fee: number;
  limit: number;
  collected: number;
  payments: number;
  outstanding: number;
  credit_total: number;
  users: {
    id: string;
    name: string;
    email: string;
    dues: number;
    credit: number;
    blocked: boolean;
  }[];
};

export function FeesPanel() {
  const { colors } = useTheme();
  const s = useStyles();
  const q = useQuery({
    queryKey: ["admin-fees"],
    queryFn: () => api<FeesData>("/admin/fees"),
  });
  if (q.isLoading || !q.data) return <Loader />;
  const d = q.data;
  const stats = [
    { id: "fees-collected", label: "رسوم محصّلة", value: sar(d.collected) },
    {
      id: "fees-outstanding",
      label: "مستحقات غير مدفوعة",
      value: sar(d.outstanding),
    },
    {
      id: "fees-credit",
      label: "أرصدة اللاعبين",
      value: sar(d.credit_total),
    },
  ];
  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: L.ROW, gap: 8 }}>
        {stats.map((x) => (
          <View
            key={x.id}
            style={[s.card, { flex: 1, alignItems: "center", gap: 2 }]}
            testID={x.id}
          >
            <Txt weight="bold" size={16} color={colors.brand}>
              {x.value}
            </Txt>
            <Txt
              size={11}
              color={colors.onSurfaceSecondary}
              style={{ textAlign: "center" }}
            >
              {x.label}
            </Txt>
          </View>
        ))}
      </View>
      <Txt size={12} color={colors.muted}>
        الرسوم {sar(d.fee)} لكل تأكيد • حد المستحقات {sar(d.limit)} (عدّلها من
        الإعدادات)
      </Txt>
      {d.users.length === 0 ? (
        <EmptyState
          testID="fees-empty"
          icon="cash-check"
          title="لا توجد مستحقات"
        />
      ) : (
        d.users.map((u) => (
          <View
            key={u.id}
            style={[s.card, { flexDirection: L.ROW, alignItems: "center" }]}
            testID={`fees-user-${u.id}`}
          >
            <View style={{ flex: 1 }}>
              <Txt weight="bold" size={14}>
                {u.name}
              </Txt>
              <Txt size={11} color={colors.muted}>
                {u.email}
                {u.blocked ? " • محظور حتى السداد" : ""}
              </Txt>
            </View>
            <Txt
              weight="bold"
              size={15}
              color={u.blocked ? colors.error : colors.warning}
            >
              {sar(u.dues)}
            </Txt>
          </View>
        ))
      )}
    </View>
  );
}

type FeaturedData = {
  featured_fee: number;
  packages: Record<string, number>;
  venues: { id: string; name: string; city: string; is_featured: boolean; featured_until: string | null; featured_women: boolean; months: { month: string; amount: number; players: number; paid: boolean; paid_amount: number; remaining: number }[] }[];
  women_activities: { id: string; title: string; city: string; starts_at: string; featured_women: boolean }[];
};

export function FeaturedPanel() {
  const { colors } = useTheme();
  const s = useStyles();
  const toast = useToast();
  const q = useQuery({ queryKey: ["admin-featured"], queryFn: () => api<FeaturedData>("/admin/featured") });
  const [fee, setFee] = useState("");
  const [pk, setPk] = useState<Record<string, string> | null>(null);
  const anns = useQuery({ queryKey: ["admin-announcements"], queryFn: () => api<Announcement[]>("/admin/announcements") });
  const wp = useQuery({ queryKey: ["admin-ann-week-price"], queryFn: () => api<{ price: number }>("/admin/ann-week-price") });
  const [week, setWeek] = useState("");
  const run = async (path: string, method: "PUT" | "POST", body?: object, msg = "تم الحفظ") => {
    try {
      await api(path, { method, body });
      toast(msg);
      q.refetch();
    } catch (e: any) {
      toast(e.message, "error");
    }
  };
  if (q.isLoading || !q.data) return <Loader />;
  const d = q.data;
  return (
    <View style={{ gap: 12 }}>
      <Txt weight="bold" size={16} color={colors.brand}>
        الملاعب المميزة
      </Txt>
      <View style={{ flexDirection: L.ROW, gap: 8, alignItems: "flex-end" }}>
        <View style={{ flex: 1 }}>
          <Input testID="featured-fee-input" label={`رسوم التمييز لكل لاعب لكل حجز (حالياً ${sar(d.featured_fee)})`} keyboardType="decimal-pad" value={fee} onChangeText={setFee} />
        </View>
        <Button testID="featured-fee-save" title="حفظ" small style={{ height: 50 }} disabled={!(Number(fee) >= 0) || fee === ""} onPress={() => run("/admin/featured-fee", "PUT", { featured_fee: Number(fee) })} />
      </View>
      <View style={s.card} testID="featured-packages">
        <Txt weight="bold" size={14}>باقات التمييز (يشتريها الملعب من لوحته)</Txt>
        <View style={{ flexDirection: L.ROW, gap: 8 }}>
          {["7", "30", "90"].map((k) => (
            <View key={k} style={{ flex: 1 }}>
              <Input testID={`package-price-${k}`} label={`${k} يوم (ر.س)`} keyboardType="decimal-pad" value={pk ? pk[k] : String(d.packages[k] ?? "")} onChangeText={(v) => setPk({ ...(pk ?? Object.fromEntries(Object.entries(d.packages).map(([a, b]) => [a, String(b)]))), [k]: v })} />
            </View>
          ))}
        </View>
        <Button
          testID="packages-save"
          title="حفظ أسعار الباقات"
          small
          disabled={!pk || ["7", "30", "90"].some((k) => !(Number(pk[k]) > 0))}
          onPress={() => pk && run("/admin/featured-packages", "PUT", { p7: Number(pk["7"]), p30: Number(pk["30"]), p90: Number(pk["90"]) }).then(() => setPk(null))}
        />
      </View>
      {d.venues.map((v) => (
        <View key={v.id} style={s.card} testID={`featured-venue-${v.id}`}>
          <View style={{ flexDirection: L.ROW, alignItems: "center", gap: 8 }}>
            <View style={{ flex: 1 }}>
              <Txt weight="bold" size={15}>
                {v.name}
              </Txt>
              <Txt size={11} color={v.is_featured ? colors.brand : colors.muted}>
                {v.is_featured ? `مميز حتى ${(v.featured_until ?? "").slice(0, 10)}` : "غير مميز"} • {v.city}
              </Txt>
            </View>
            <Switch testID={`featured-venue-women-${v.id}`} value={v.featured_women} onValueChange={(on) => run(`/admin/venues/${v.id}/featured`, "PUT", { women: on })} trackColor={{ true: colors.brandPrimary, false: colors.surfaceTertiary }} thumbColor={colors.brand} />
          </View>
          <Txt size={11} color={colors.muted}>
            المفتاح: مميز للنساء
          </Txt>
          <View style={{ flexDirection: L.ROW, gap: 8 }}>
            <Button testID={`featured-venue-30-${v.id}`} title="تمييز 30 يوماً" small icon="crown-outline" style={{ flex: 1 }} onPress={() => run(`/admin/venues/${v.id}/featured`, "PUT", { days: 30 })} />
            {v.is_featured && <Button testID={`featured-venue-remove-${v.id}`} title="إلغاء التمييز" small variant="ghost" onPress={() => run(`/admin/venues/${v.id}/featured`, "PUT", { days: 0 })} />}
          </View>
          {v.months.map((m) => (
            <View key={m.month} style={{ flexDirection: L.ROW, alignItems: "center", gap: 8 }} testID={`featured-month-${v.id}-${m.month}`}>
              <Txt size={13} style={{ flex: 1 }}>
                {m.month} • {m.players} لاعب • {sar(m.amount)}
                {m.paid_amount > 0 && !m.paid ? ` • مدفوع ${sar(m.paid_amount)} والمتبقي ${sar(m.remaining)}` : ""}
              </Txt>
              {m.paid ? (
                <Txt size={12} color={colors.success}>
                  ✓ مدفوع
                </Txt>
              ) : (
                <Button testID={`featured-month-paid-${v.id}-${m.month}`} title="تسجيل السداد" small variant="secondary" onPress={() => run(`/admin/venues/${v.id}/owed/${m.month}/paid`, "POST", undefined, "تم تسجيل السداد")} />
              )}
            </View>
          ))}
        </View>
      ))}
      <Txt weight="bold" size={16} color={colors.brand}>
        فعاليات نسائية مميزة
      </Txt>
      {d.women_activities.length === 0 && <Txt color={colors.muted}>لا توجد فعاليات نسائية قادمة</Txt>}
      {d.women_activities.map((a) => (
        <View key={a.id} style={[s.card, { flexDirection: L.ROW, alignItems: "center" }]} testID={`featured-women-activity-${a.id}`}>
          <View style={{ flex: 1 }}>
            <Txt weight="semi" size={14} numberOfLines={1}>
              {a.title}
            </Txt>
            <Txt size={11} color={colors.muted}>
              {a.city}
            </Txt>
          </View>
          <Switch testID={`featured-women-toggle-${a.id}`} value={a.featured_women} onValueChange={(on) => run(`/admin/activities/${a.id}/featured-women`, "PUT", { on })} trackColor={{ true: colors.brandPrimary, false: colors.surfaceTertiary }} thumbColor={colors.brand} />
        </View>
      ))}
      <Txt weight="bold" size={16} color={colors.brand}>
        إعلانات الأكاديميات المميزة
      </Txt>
      <View style={{ flexDirection: L.ROW, gap: 8, alignItems: "flex-end" }}>
        <View style={{ flex: 1 }}>
          <Input testID="ann-week-price-input" label={`سعر تمييز الإعلان للأسبوع (حالياً ${sar(wp.data?.price ?? 30)})`} keyboardType="decimal-pad" value={week} onChangeText={setWeek} />
        </View>
        <Button testID="ann-week-price-save" title="حفظ" small style={{ height: 50 }} disabled={!(Number(week) > 0)} onPress={() => run("/admin/ann-week-price", "PUT", { price: Number(week) }).then(() => { setWeek(""); wp.refetch(); })} />
      </View>
      {anns.data?.length === 0 && <Txt color={colors.muted}>لا توجد إعلانات</Txt>}
      {anns.data?.map((a) => (
        <View key={a.id} style={[s.card, { flexDirection: L.ROW, alignItems: "center" }]} testID={`featured-ann-${a.id}`}>
          <View style={{ flex: 1 }}>
            <Txt weight="semi" size={14} numberOfLines={1}>
              {a.title}
            </Txt>
            <Txt size={11} color={colors.muted}>
              {a.kind_label} • {a.academy_name} • {a.gender_label}
              {a.featured_until && a.featured_until > new Date().toISOString() ? ` • مدفوع حتى ${a.featured_until.slice(0, 10)}` : ""}
            </Txt>
          </View>
          <Switch
            testID={`featured-ann-toggle-${a.id}`}
            value={a.featured}
            onValueChange={(on) => { run(`/admin/announcements/${a.id}/featured`, "PUT", { on }).then(() => anns.refetch()); }}
            trackColor={{ true: colors.brandPrimary, false: colors.surfaceTertiary }}
            thumbColor={colors.brand}
          />
        </View>
      ))}
    </View>
  );
}
