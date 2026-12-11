import { useQuery, useQueryClient } from "@tanstack/react-query";
import { trAuto } from "@/src/i18n";
import { Image } from "expo-image";
import { Redirect, router } from "expo-router";
import { useMemo, useState } from "react";
import { Pressable, RefreshControl, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Academy, AcademyRegistration, Announcement, api, fileUrl, Program } from "@/src/api";
import { useAuth } from "@/src/auth";
import { AdminTabs } from "@/src/components/AdminPanels";
import { PinPaste, SmartMap } from "@/src/components/MapTools";
import { SelectField } from "@/src/components/SelectField";
import { DIGITAL_PURCHASES_ENABLED } from "@/src/flags";
import { formatAgo, RIYADH, useGames, useRegions } from "@/src/hooks";
import { payByCard } from "@/src/payments";
import { usePickImage } from "@/src/pickImage";
import { makeStyles, useTheme } from "@/src/theme";
import { useToast } from "@/src/toast";
import { Badge, Button, Chip, EmptyState, HScroll, Icon, Input, Loader, ScreenBackground, ScreenHeader, Segmented, Txt, L } from "@/src/ui";

type Data = { week_price?: number; academy: Academy | null; partner: { company_name: string; city: string; phone: string }; programs?: Program[]; announcements?: Announcement[] };
type Tab = "registrations" | "profile" | "programs" | "announcements";
const KINDS = [
  { key: "tryouts", label: "اختبارات قبول" },
  { key: "camp", label: "معسكر" },
  { key: "program", label: "برنامج جديد" },
  { key: "offer", label: "عرض تسجيل" },
] as const;
const REG_STATUS: Record<string, string> = { pending: "قيد المراجعة", accepted: "مقبول", rejected: "مرفوض" };

function useSaver() {
  const toast = useToast();
  const qc = useQueryClient();
  return async (path: string, method: string, body?: object, msg = "تم الحفظ") => {
    try {
      const r = await api(path, { method, body });
      toast(msg);
      qc.invalidateQueries({ queryKey: ["manage-academy"] });
      qc.invalidateQueries({ queryKey: ["academy-registrations"] });
      return r ?? true;
    } catch (e: any) {
      toast(e.message, "error");
      return null;
    }
  };
}

function ProfileForm({ data }: { data: Data }) {
  const { colors } = useTheme();
  const s = useStyles();
  const save = useSaver();
  const { data: games } = useGames();
  const { data: regions } = useRegions();
  const { pick, uploading } = usePickImage();
  const a = data.academy;
  const [f, setF] = useState({
    name: a?.name ?? data.partner.company_name,
    logo: a?.logo ?? "",
    cover: a?.cover ?? "",
    description: a?.description ?? "",
    sports: a?.sports ?? [],
    age_min: String(a?.age_min ?? 6),
    age_max: String(a?.age_max ?? 16),
    gender: (a?.gender ?? "boys") as "boys" | "girls",
    region: a?.region ?? "",
    city: a?.city ?? "",
    district: a?.district ?? "",
    phone: a?.phone ?? data.partner.phone ?? "",
    pin: a && a.lat != null && a.lng != null ? { lat: a.lat, lng: a.lng } : (null as { lat: number; lng: number } | null),
  });
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }));
  const selRegion = regions?.find((r) => r.name === f.region);
  const city = selRegion?.cities.find((c) => c.name === f.city);
  const center = useMemo(() => f.pin ?? (city ? { lat: city.lat, lng: city.lng } : RIYADH), [f.pin, city]);
  const valid = f.name.trim().length >= 3 && f.sports.length > 0 && f.region && f.city && f.phone.length >= 8 && Number(f.age_min) <= Number(f.age_max);
  const submit = async () => {
    setBusy(true);
    await save("/manage/academy", "PUT", {
      name: f.name.trim(), logo: f.logo, cover: f.cover, description: f.description, sports: f.sports, age_min: Number(f.age_min), age_max: Number(f.age_max),
      gender: f.gender, region: f.region, city: f.city, district: f.district, phone: f.phone, lat: f.pin?.lat ?? city?.lat ?? null, lng: f.pin?.lng ?? city?.lng ?? null,
    }, "تم حفظ ملف الأكاديمية");
    setBusy(false);
  };
  const imgBtn = (key: "logo" | "cover", label: string, aspect: [number, number]) => (
    <Pressable testID={`academy-${key}-pick`} style={[s.imgPick, key === "logo" && { width: 110 }]} onPress={async () => { const p = await pick(aspect); if (p) set(key, p); }}>
      {f[key] ? <Image source={{ uri: fileUrl(f[key]) }} style={{ width: "100%", height: "100%" }} contentFit="cover" /> : null}
      <View style={s.imgOverlay}>
        <Icon name="image-plus" size={16} color={colors.brand} />
        <Txt size={11}>{uploading ? "..." : label}</Txt>
      </View>
    </Pressable>
  );
  return (
    <View style={{ gap: 12 }} testID="academy-profile-form">
      <View style={{ flexDirection: L.ROW, gap: 8 }}>
        {imgBtn("logo", "الشعار", [1, 1])}
        <View style={{ flex: 1 }}>{imgBtn("cover", "صورة الغلاف", [16, 9])}</View>
      </View>
      <Input testID="academy-name-input" label="اسم الأكاديمية" value={f.name} onChangeText={(v) => set("name", v)} />
      <Input testID="academy-desc-input" label="نبذة" multiline value={f.description} onChangeText={(v) => set("description", v)} />
      <Txt weight="semi" size={13} color={colors.onSurfaceSecondary}>الرياضات</Txt>
      <HScroll contentContainerStyle={{ gap: 8 }}>
        {(games ?? []).map((g) => (
          <Chip key={g.key} testID={`academy-sport-${g.key}`} label={g.name} selected={f.sports.includes(g.key)} onPress={() => set("sports", f.sports.includes(g.key) ? f.sports.filter((x) => x !== g.key) : [...f.sports, g.key])} />
        ))}
      </HScroll>
      <Segmented testID="academy-gender-input" value={f.gender} onChange={(v) => set("gender", v)} options={[{ key: "boys", label: "بنين" }, { key: "girls", label: "بنات" }]} />
      <View style={{ flexDirection: L.ROW, gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Input testID="academy-age-min" label="العمر من" keyboardType="number-pad" value={f.age_min} onChangeText={(v) => set("age_min", v)} />
        </View>
        <View style={{ flex: 1 }}>
          <Input testID="academy-age-max" label="العمر إلى" keyboardType="number-pad" value={f.age_max} onChangeText={(v) => set("age_max", v)} />
        </View>
      </View>
      <SelectField testID="academy-region" label="المنطقة" placeholder={trAuto("اختر المنطقة")} value={f.region} options={(regions ?? []).map((r) => ({ value: r.name, label: r.name }))} onChange={(v) => setF((p) => ({ ...p, region: v, city: "" }))} />
      <SelectField testID="academy-city" label="المدينة" placeholder={trAuto("اختر المدينة")} disabled={!f.region} value={f.city} options={(selRegion?.cities ?? []).map((c) => ({ value: c.name, label: c.name }))} onChange={(v) => set("city", v)} />
      <Input testID="academy-district-input" label="الحي" value={f.district} onChangeText={(v) => set("district", v)} />
      <Input testID="academy-phone-input" label="الجوال" keyboardType="phone-pad" value={f.phone} onChangeText={(v) => set("phone", v)} />
      <Txt size={12} color={colors.muted}>{f.pin ? "تم تحديد الموقع — اضغط لتغييره" : "اضغط على الخريطة لتحديد موقع الأكاديمية"}</Txt>
      <SmartMap testID="academy-form-map" style={s.map} center={center} zoom={f.pin ? 14 : city ? 12 : 10} picker picked={f.pin} onPick={(p) => set("pin", p)} />
      <PinPaste testID="academy-pin-paste" onPin={(p) => set("pin", p)} />
      <Button testID="academy-profile-save" title="حفظ الملف" icon="content-save-outline" loading={busy} disabled={!valid} onPress={submit} />
    </View>
  );
}

function ProgramForm({ p, onDone }: { p?: Program; onDone: () => void }) {
  const save = useSaver();
  const { data: games } = useGames();
  const [f, setF] = useState({ title: p?.title ?? "", description: p?.description ?? "", sport: p?.sport ?? "", age_min: String(p?.age_min ?? 6), age_max: String(p?.age_max ?? 12), schedule: p?.schedule ?? "", price_info: p?.price_info ?? "" });
  const tid = p?.id ?? "new";
  const submit = async () => {
    const r = await save(p ? `/manage/academy/programs/${p.id}` : "/manage/academy/programs", p ? "PUT" : "POST", { ...f, age_min: Number(f.age_min), age_max: Number(f.age_max) }, "تم حفظ البرنامج");
    if (r) onDone();
  };
  return (
    <View style={{ gap: 10 }}>
      <Input testID={`program-title-${tid}`} label="اسم البرنامج" value={f.title} onChangeText={(v) => setF({ ...f, title: v })} />
      <HScroll contentContainerStyle={{ gap: 8 }}>
        {(games ?? []).map((g) => (
          <Chip key={g.key} testID={`program-sport-${tid}-${g.key}`} label={g.name} selected={f.sport === g.key} onPress={() => setF({ ...f, sport: g.key })} />
        ))}
      </HScroll>
      <View style={{ flexDirection: L.ROW, gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Input testID={`program-age-min-${tid}`} label="العمر من" keyboardType="number-pad" value={f.age_min} onChangeText={(v) => setF({ ...f, age_min: v })} />
        </View>
        <View style={{ flex: 1 }}>
          <Input testID={`program-age-max-${tid}`} label="إلى" keyboardType="number-pad" value={f.age_max} onChangeText={(v) => setF({ ...f, age_max: v })} />
        </View>
      </View>
      <Input testID={`program-schedule-${tid}`} label="المواعيد" value={f.schedule} onChangeText={(v) => setF({ ...f, schedule: v })} />
      <Input testID={`program-price-${tid}`} label="السعر (للعلم — يُدفع للأكاديمية)" value={f.price_info} onChangeText={(v) => setF({ ...f, price_info: v })} />
      <Input testID={`program-desc-${tid}`} label="الوصف" multiline value={f.description} onChangeText={(v) => setF({ ...f, description: v })} />
      <Button testID={`program-save-${tid}`} title="حفظ البرنامج" small disabled={f.title.length < 3 || !f.sport} onPress={submit} />
    </View>
  );
}

function AnnouncementForm({ x, onDone }: { x?: Announcement; onDone: () => void }) {
  const save = useSaver();
  const [f, setF] = useState({ kind: (x?.kind ?? "tryouts") as (typeof KINDS)[number]["key"], title: x?.title ?? "", body: x?.body ?? "", image: x?.image ?? "" });
  const tid = x?.id ?? "new";
  const submit = async () => {
    const r = await save(x ? `/manage/academy/announcements/${x.id}` : "/manage/academy/announcements", x ? "PUT" : "POST", f, "تم حفظ الإعلان");
    if (r) onDone();
  };
  return (
    <View style={{ gap: 10 }}>
      <HScroll contentContainerStyle={{ gap: 8 }}>
        {KINDS.map((k) => (
          <Chip key={k.key} testID={`ann-kind-${tid}-${k.key}`} label={k.label} selected={f.kind === k.key} onPress={() => setF({ ...f, kind: k.key })} />
        ))}
      </HScroll>
      <Input testID={`ann-title-${tid}`} label="العنوان" value={f.title} onChangeText={(v) => setF({ ...f, title: v })} />
      <Input testID={`ann-body-${tid}`} label="التفاصيل" multiline value={f.body} onChangeText={(v) => setF({ ...f, body: v })} />
      <Button testID={`ann-save-${tid}`} title="نشر الإعلان" small disabled={f.title.length < 3} onPress={submit} />
    </View>
  );
}

function FeatureAnnouncement({ x, price }: { x: Announcement; price: number }) {
  const { colors } = useTheme();
  const toast = useToast();
  const [weeks, setWeeks] = useState(1);
  const [busy, setBusy] = useState(false);
  const paidUntil = x.featured_until && x.featured_until > new Date().toISOString() ? x.featured_until.slice(0, 10) : null;
  const buy = async () => {
    setBusy(true);
    try {
      await payByCard(`/manage/academy/announcements/${x.id}/feature`, { weeks }, "ann_feature", "purchase");
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setBusy(false);
    }
  };
  if (!DIGITAL_PURCHASES_ENABLED) {
    return paidUntil ? (
      <Txt size={12} color={colors.success} testID={`ann-feature-${x.id}`}>
        {`مميز حتى ${paidUntil}`}
      </Txt>
    ) : null;
  }
  return (
    <View style={{ gap: 8 }} testID={`ann-feature-${x.id}`}>
      <Txt size={12} color={paidUntil ? colors.success : colors.muted}>
        {paidUntil ? `مميز حتى ${paidUntil} — الشراء يمدّد المدة` : "تمييز الإعلان يظهره بشارة «مميز» في الاستكشاف لمستخدمي منطقتك"}
      </Txt>
      <View style={{ flexDirection: L.ROW, gap: 8 }}>
        {[1, 2, 3, 4].map((w) => (
          <Chip key={w} testID={`ann-weeks-${x.id}-${w}`} label={w === 1 ? "أسبوع" : w === 2 ? "أسبوعان" : `${w} أسابيع`} selected={weeks === w} onPress={() => setWeeks(w)} />
        ))}
      </View>
      <Button testID={`ann-feature-buy-${x.id}`} title={`تمييز الإعلان • ${price * weeks} ر.س`} small icon="crown-outline" loading={busy} onPress={buy} />
    </View>
  );
}

function Registrations() {
  const { colors } = useTheme();
  const s = useStyles();
  const save = useSaver();
  const q = useQuery({ queryKey: ["academy-registrations"], queryFn: () => api<AcademyRegistration[]>("/manage/academy/registrations") });
  if (q.isLoading) return <Loader />;
  if (!q.data?.length) return <EmptyState testID="registrations-empty" icon="account-clock-outline" title="لا توجد طلبات تسجيل بعد" />;
  return (
    <View style={{ gap: 10 }}>
      {q.data.map((r) => (
        <View key={r.id} style={s.card} testID={`registration-${r.id}`}>
          <View style={{ flexDirection: L.ROW, alignItems: "center", gap: 8 }}>
            <View style={{ flex: 1 }}>
              <Txt weight="bold" size={15}>{r.player_name} • {r.player_age} سنة</Txt>
              <Txt size={11} color={colors.muted}>{r.program_title || "تسجيل عام"} • ولي الأمر/المسجّل: {r.user_name} • {formatAgo(r.created_at)}</Txt>
            </View>
            <Badge label={REG_STATUS[r.status]} color={r.status === "accepted" ? colors.success : r.status === "rejected" ? colors.error : colors.warning} testID={`registration-status-${r.id}`} />
          </View>
          <Txt size={13} color={colors.onSurfaceSecondary}>جوال: {r.phone}{r.note ? ` • ${r.note}` : ""}</Txt>
          {r.status === "pending" && (
            <View style={{ flexDirection: L.ROW, gap: 8 }}>
              <Button testID={`registration-accept-${r.id}`} title="قبول" small icon="check" style={{ flex: 1 }} onPress={() => save(`/manage/academy/registrations/${r.id}/decide`, "POST", { accept: true }, "تم القبول وإشعار المسجّل")} />
              <Button testID={`registration-reject-${r.id}`} title="رفض" small variant="danger" icon="close" style={{ flex: 1 }} onPress={() => save(`/manage/academy/registrations/${r.id}/decide`, "POST", { accept: false }, "تم الرفض وإشعار المسجّل")} />
            </View>
          )}
        </View>
      ))}
    </View>
  );
}

export default function ManageAcademy() {
  const { colors } = useTheme();
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const save = useSaver();
  const q = useQuery({ queryKey: ["manage-academy"], queryFn: () => api<Data>("/manage/academy"), enabled: !!user && user.role === "partner" });
  const [tab, setTab] = useState<Tab>("registrations");
  const [open, setOpen] = useState<string | null>(null);
  if (!user) return <Redirect href="/auth" />;
  if (user.role !== "partner") return <Redirect href="/partner/apply" />;
  const d = q.data;
  const active: Tab = d && !d.academy ? "profile" : tab;
  return (
    <View style={s.root}>
      <ScreenBackground variant="silk" />
      <ScreenHeader title="لوحة الأكاديمية" subtitle={d?.academy?.name ?? d?.partner.company_name} onBack={() => (router.canGoBack() ? router.back() : router.replace("/partner/dashboard"))} />
      {d?.academy && (
        <AdminTabs
          value={active}
          onChange={setTab}
          options={[
            { key: "registrations", label: "طلبات التسجيل", icon: "account-clock-outline" },
            { key: "programs", label: "البرامج", icon: "clipboard-list-outline" },
            { key: "announcements", label: "الإعلانات", icon: "bullhorn-outline" },
            { key: "profile", label: "ملف الأكاديمية", icon: "store-edit-outline" },
          ]}
        />
      )}
      <KeyboardAwareScrollView
        bottomOffset={24}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: insets.bottom + 24 }}
        refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => { q.refetch(); }} tintColor={colors.brand} />}
        testID="academy-manage"
      >
        {q.isLoading || !d ? (
          <Loader />
        ) : (
          <>
            {!d.academy && <Txt color={colors.onSurfaceSecondary}>أنشئ ملف الأكاديمية لتظهر في الاستكشاف.</Txt>}
            {active === "profile" && <ProfileForm key={d.academy?.id ?? "new"} data={d} />}
            {active === "registrations" && <Registrations />}
            {active === "programs" && (
              <>
                {open === "new-p" ? (
                  <View style={s.card}>
                    <ProgramForm onDone={() => setOpen(null)} />
                  </View>
                ) : (
                  <Button testID="program-add" title="إضافة برنامج" icon="plus" small onPress={() => setOpen("new-p")} />
                )}
                {d.programs?.map((p) => (
                  <View key={p.id} style={s.card} testID={`manage-program-${p.id}`}>
                    <View style={{ flexDirection: L.ROW, alignItems: "center", gap: 8 }}>
                      <View style={{ flex: 1 }}>
                        <Txt weight="bold">{p.title}</Txt>
                        <Txt size={11} color={colors.muted}>{p.age_min}-{p.age_max} سنة • {p.schedule}</Txt>
                      </View>
                      <Pressable testID={`program-edit-${p.id}`} onPress={() => setOpen(open === p.id ? null : p.id)} style={s.iconBtn}>
                        <Icon name={open === p.id ? "close" : "pencil-outline"} size={18} color={colors.brand} />
                      </Pressable>
                      <Pressable testID={`program-delete-${p.id}`} onPress={() => save(`/manage/academy/programs/${p.id}`, "DELETE", undefined, "تم حذف البرنامج")} style={s.iconBtn}>
                        <Icon name="trash-can-outline" size={18} color={colors.error} />
                      </Pressable>
                    </View>
                    {open === p.id && <ProgramForm p={p} onDone={() => setOpen(null)} />}
                  </View>
                ))}
              </>
            )}
            {active === "announcements" && (
              <>
                {open === "new-a" ? (
                  <View style={s.card}>
                    <AnnouncementForm onDone={() => setOpen(null)} />
                  </View>
                ) : (
                  <Button testID="ann-add" title="إعلان جديد" icon="bullhorn-outline" small onPress={() => setOpen("new-a")} />
                )}
                {d.announcements?.map((x) => (
                  <View key={x.id} style={s.card} testID={`manage-ann-${x.id}`}>
                    <View style={{ flexDirection: L.ROW, alignItems: "center", gap: 8 }}>
                      <View style={{ flex: 1 }}>
                        <View style={{ flexDirection: L.ROW, gap: 6 }}>
                          <Badge label={x.kind_label} color={colors.brand} />
                          {x.is_featured && <Badge label="مميز على الاستكشاف" color={colors.success} />}
                        </View>
                        <Txt weight="bold" style={{ marginTop: 4 }}>{x.title}</Txt>
                      </View>
                      <Pressable testID={`ann-edit-${x.id}`} onPress={() => setOpen(open === x.id ? null : x.id)} style={s.iconBtn}>
                        <Icon name={open === x.id ? "close" : "pencil-outline"} size={18} color={colors.brand} />
                      </Pressable>
                      <Pressable testID={`ann-delete-${x.id}`} onPress={() => save(`/manage/academy/announcements/${x.id}`, "DELETE", undefined, "تم حذف الإعلان")} style={s.iconBtn}>
                        <Icon name="trash-can-outline" size={18} color={colors.error} />
                      </Pressable>
                    </View>
                    {open === x.id && <AnnouncementForm x={x} onDone={() => setOpen(null)} />}
                    <FeatureAnnouncement x={x} price={d.week_price ?? 30} />
                  </View>
                ))}
              </>
            )}
          </>
        )}
      </KeyboardAwareScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  card: { gap: 10, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: c.border, backgroundColor: c.surfaceSecondary },
  iconBtn: { width: 36, height: 36, borderRadius: 10, backgroundColor: c.surfaceTertiary, alignItems: "center", justifyContent: "center" },
  imgPick: { height: 110, borderRadius: 14, overflow: "hidden", borderWidth: 1, borderColor: c.borderStrong, backgroundColor: c.surfaceTertiary, justifyContent: "flex-end" },
  imgOverlay: { flexDirection: L.ROW, alignItems: "center", justifyContent: "center", gap: 4, padding: 6, backgroundColor: c.scrim },
  map: { height: 260, borderRadius: 16, overflow: "hidden" },
}));
