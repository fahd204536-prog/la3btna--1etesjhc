import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import { Image } from "expo-image";
import { useState } from "react";
import { Pressable, Switch, View } from "react-native";

import { Activity, api, fileUrl, Game } from "@/src/api";
import { AUDIENCE_LABEL, sar } from "@/src/cart";
import { formatWhen, useGames } from "@/src/hooks";
import { usePickImage } from "@/src/pickImage";
import { makeStyles, useTheme } from "@/src/theme";
import { useToast } from "@/src/toast";
import { Badge, Button, Chip, EmptyState, GameIcon, HScroll, Icon, Input, Loader, Txt, L } from "@/src/ui";

type AdminGame = Game & { id: string; order: number; hidden: boolean };
type Banner = { id: string; image: string; title: string; subtitle: string; link: string; order: number; active: boolean };
type UserRow = { id: string; name: string; email: string; role: string; gender: string | null; age: number | null; status: string; suspended_until: string | null };
type UserDetail = UserRow & {
  rating: { avg: number | null; count: number };
  organized: number;
  joined: number;
  complaints: number;
  open_complaints: number;
  dues: number;
  credit: number;
  otp_exempt: boolean;
  locked_until: string | null;
  recent_complaints: { reason: string; note: string; by: string; status: string; created_at: string }[];
};

const REASON: Record<string, string> = { no_show: "لم يحضر", behavior: "سلوك سيء", late: "تأخر", other: "أخرى" };
const STATUS_AR: Record<string, string> = { active: "نشط", suspended: "موقوف", banned: "محظور" };

function useRun(keys: string[][]) {
  const toast = useToast();
  const qc = useQueryClient();
  return async (path: string, method: string, body?: object, msg = "تم الحفظ") => {
    try {
      const r = await api(path, { method, body });
      toast(msg);
      keys.forEach((k) => qc.invalidateQueries({ queryKey: k }));
      return r;
    } catch (e: any) {
      toast(e.message, "error");
      return null;
    }
  };
}

export function ImageField({ value, onChange, testID, aspect = [16, 9] }: { value: string; onChange: (v: string) => void; testID: string; aspect?: [number, number] }) {
  const { colors } = useTheme();
  const s = useStyles();
  const { pick, uploading } = usePickImage();
  return (
    <Pressable testID={testID} style={s.imgPick} onPress={async () => { const p = await pick(aspect); if (p) onChange(p); }}>
      {value ? <Image source={{ uri: fileUrl(value) }} style={{ width: "100%", height: "100%" }} contentFit="cover" /> : null}
      <View style={s.imgOverlay}>
        <Icon name={uploading ? "progress-upload" : "image-plus"} size={20} color={colors.brand} />
        <Txt size={12} color={colors.onSurface}>{uploading ? "جارٍ الرفع..." : value ? "تغيير الصورة" : "رفع صورة"}</Txt>
      </View>
    </Pressable>
  );
}

// ---------- Games ----------
function GameForm({ g, onDone }: { g?: AdminGame; onDone: () => void }) {
  const { colors } = useTheme();
  const run = useRun([["admin-games"], ["games"]]);
  const [f, setF] = useState({ name: g?.name ?? "", icon: g?.icon ?? "trophy-outline", image: g?.image ?? "", gender_policy: g?.gender_policy ?? "separate", hidden: g?.hidden ?? false, allow_unlimited: g?.allow_unlimited ?? false });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const r = await run(g ? `/admin/games/${g.key}` : "/admin/games", g ? "PUT" : "POST", f, g ? "تم تحديث اللعبة" : "تمت إضافة اللعبة");
    setBusy(false);
    if (r) onDone();
  };
  const tid = g?.key ?? "new";
  return (
    <View style={{ gap: 10 }}>
      <Input testID={`game-name-${tid}`} label="اسم اللعبة" value={f.name} onChangeText={(v) => setF({ ...f, name: v })} />
      <Input testID={`game-icon-${tid}`} label="الأيقونة (اسم Material Icon مثل soccer)" autoCapitalize="none" value={f.icon} onChangeText={(v) => setF({ ...f, icon: v })} />
      <ImageField testID={`game-image-${tid}`} value={f.image} onChange={(v) => setF({ ...f, image: v })} />
      <View style={{ flexDirection: L.ROW, alignItems: "center", gap: 8 }}>
        <Txt style={{ flex: 1 }} color={f.gender_policy === "separate" ? colors.brand : colors.success}>{f.gender_policy === "separate" ? "فصل حسب الجنس" : "مفتوح للجميع"}</Txt>
        <Switch testID={`game-policy-${tid}`} value={f.gender_policy === "separate"} onValueChange={(v) => setF({ ...f, gender_policy: v ? "separate" : "open" })} trackColor={{ true: colors.brandPrimary, false: colors.surfaceTertiary }} thumbColor={colors.brand} />
      </View>
      <View style={{ flexDirection: L.ROW, alignItems: "center", gap: 8 }}>
        <Txt style={{ flex: 1 }}>يسمح بعدد مفتوح بلا حد</Txt>
        <Switch testID={`game-unlimited-${tid}`} value={f.allow_unlimited} onValueChange={(v) => setF({ ...f, allow_unlimited: v })} trackColor={{ true: colors.brandPrimary, false: colors.surfaceTertiary }} thumbColor={colors.brand} />
      </View>
      <View style={{ flexDirection: L.ROW, alignItems: "center", gap: 8 }}>
        <Txt style={{ flex: 1 }}>مخفية عن المستخدمين</Txt>
        <Switch testID={`game-hidden-${tid}`} value={f.hidden} onValueChange={(v) => setF({ ...f, hidden: v })} trackColor={{ true: colors.brandPrimary, false: colors.surfaceTertiary }} thumbColor={colors.brand} />
      </View>
      <Button testID={`game-save-${tid}`} title="حفظ" small icon="content-save-outline" loading={busy} disabled={f.name.trim().length < 2 || f.icon.length < 2} onPress={save} />
    </View>
  );
}

export function GamesManager() {
  const { colors } = useTheme();
  const s = useStyles();
  const run = useRun([["admin-games"], ["games"]]);
  const q = useQuery({ queryKey: ["admin-games"], queryFn: () => api<AdminGame[]>("/admin/games") });
  const [open, setOpen] = useState<string | null>(null);
  if (q.isLoading || !q.data) return <Loader />;
  const list = q.data;
  const move = (i: number, d: number) => {
    const keys = list.map((g) => g.key);
    [keys[i], keys[i + d]] = [keys[i + d], keys[i]];
    run("/admin/games/reorder", "POST", { keys }, "تم تغيير الترتيب");
  };
  return (
    <View style={{ gap: 10 }} testID="games-manager">
      <Txt size={12} color={colors.muted}>سياسة الفصل تطبق على الفعاليات الجديدة فقط. اللعبة المخفية لا تظهر في الاستكشاف والإنشاء.</Txt>
      {open === "new" ? (
        <View style={s.card}>
          <GameForm onDone={() => setOpen(null)} />
        </View>
      ) : (
        <Button testID="game-add-button" title="إضافة لعبة" icon="plus" small onPress={() => setOpen("new")} />
      )}
      {list.map((g, i) => (
        <View key={g.key} style={s.card} testID={`game-row-${g.key}`}>
          <View style={{ flexDirection: L.ROW, alignItems: "center", gap: 10 }}>
            <GameIcon icon={g.icon} size={40} />
            <View style={{ flex: 1 }}>
              <Txt weight="bold" size={15}>{g.name}</Txt>
              <Txt size={11} color={g.gender_policy === "separate" ? colors.brand : colors.success}>
                {g.gender_policy === "separate" ? "فصل حسب الجنس" : "مفتوح للجميع"}{g.hidden ? " • مخفية" : ""}
              </Txt>
            </View>
            <Pressable testID={`game-up-${g.key}`} disabled={i === 0} onPress={() => move(i, -1)} style={[s.iconBtn, i === 0 && { opacity: 0.3 }]} hitSlop={4}>
              <Icon name="arrow-up" size={18} color={colors.brand} />
            </Pressable>
            <Pressable testID={`game-down-${g.key}`} disabled={i === list.length - 1} onPress={() => move(i, 1)} style={[s.iconBtn, i === list.length - 1 && { opacity: 0.3 }]} hitSlop={4}>
              <Icon name="arrow-down" size={18} color={colors.brand} />
            </Pressable>
            <Pressable testID={`game-edit-${g.key}`} onPress={() => setOpen(open === g.key ? null : g.key)} style={s.iconBtn} hitSlop={4}>
              <Icon name={open === g.key ? "close" : "pencil-outline"} size={18} color={colors.brand} />
            </Pressable>
          </View>
          {open === g.key && <GameForm g={g} onDone={() => setOpen(null)} />}
        </View>
      ))}
    </View>
  );
}

// ---------- Banners ----------
function BannerForm({ b, onDone }: { b?: Banner; onDone: () => void }) {
  const { colors } = useTheme();
  const run = useRun([["admin-banners"], ["banners"]]);
  const [f, setF] = useState({ image: b?.image ?? "", title: b?.title ?? "", subtitle: b?.subtitle ?? "", link: b?.link ?? "", order: String(b?.order ?? 0), active: b?.active ?? true });
  const tid = b?.id ?? "new";
  const save = async () => {
    const r = await run(b ? `/admin/banners/${b.id}` : "/admin/banners", b ? "PUT" : "POST", { ...f, order: Number(f.order) || 0 }, "تم حفظ البنر");
    if (r) onDone();
  };
  return (
    <View style={{ gap: 10 }}>
      <ImageField testID={`banner-image-${tid}`} value={f.image} onChange={(v) => setF({ ...f, image: v })} />
      <Input testID={`banner-title-${tid}`} label="العنوان" value={f.title} onChangeText={(v) => setF({ ...f, title: v })} />
      <Input testID={`banner-subtitle-${tid}`} label="الوصف" value={f.subtitle} onChangeText={(v) => setF({ ...f, subtitle: v })} />
      <Input testID={`banner-link-${tid}`} label="رابط (اختياري) — مثل /venue/ID أو https://" autoCapitalize="none" value={f.link} onChangeText={(v) => setF({ ...f, link: v })} />
      <View style={{ flexDirection: L.ROW, alignItems: "center", gap: 8 }}>
        <View style={{ width: 110 }}>
          <Input testID={`banner-order-${tid}`} label="الترتيب" keyboardType="number-pad" value={f.order} onChangeText={(v) => setF({ ...f, order: v })} />
        </View>
        <Txt style={{ flex: 1 }}>{f.active ? "مفعّل" : "متوقف"}</Txt>
        <Switch testID={`banner-active-${tid}`} value={f.active} onValueChange={(v) => setF({ ...f, active: v })} trackColor={{ true: colors.brandPrimary, false: colors.surfaceTertiary }} thumbColor={colors.brand} />
      </View>
      <Button testID={`banner-save-${tid}`} title="حفظ البنر" small icon="content-save-outline" disabled={!f.image} onPress={save} />
    </View>
  );
}

export function BannersManager() {
  const { colors } = useTheme();
  const s = useStyles();
  const run = useRun([["admin-banners"], ["banners"]]);
  const q = useQuery({ queryKey: ["admin-banners"], queryFn: () => api<Banner[]>("/admin/banners") });
  const [open, setOpen] = useState<string | null>(null);
  if (q.isLoading || !q.data) return <Loader />;
  return (
    <View style={{ gap: 10 }} testID="banners-manager">
      <Txt size={12} color={colors.muted}>البنرات المفعّلة تظهر كشريط متحرك أعلى الاستكشاف بحسب الترتيب.</Txt>
      {open === "new" ? (
        <View style={s.card}>
          <BannerForm onDone={() => setOpen(null)} />
        </View>
      ) : (
        <Button testID="banner-add-button" title="إضافة بنر" icon="plus" small onPress={() => setOpen("new")} />
      )}
      {q.data.length === 0 && open !== "new" && <EmptyState testID="banners-empty" icon="image-multiple-outline" title="لا توجد بنرات" subtitle="سيظهر البنر الافتراضي للتطبيق" />}
      {q.data.map((b) => (
        <View key={b.id} style={s.card} testID={`banner-row-${b.id}`}>
          <View style={{ flexDirection: L.ROW, alignItems: "center", gap: 10 }}>
            <Image source={{ uri: fileUrl(b.image) }} style={s.thumb} contentFit="cover" />
            <View style={{ flex: 1 }}>
              <Txt weight="bold" size={14} numberOfLines={1}>{b.title || "بدون عنوان"}</Txt>
              <Txt size={11} color={b.active ? colors.success : colors.muted}>{b.active ? "مفعّل" : "متوقف"} • ترتيب {b.order}</Txt>
            </View>
            <Pressable testID={`banner-edit-${b.id}`} onPress={() => setOpen(open === b.id ? null : b.id)} style={s.iconBtn}>
              <Icon name={open === b.id ? "close" : "pencil-outline"} size={18} color={colors.brand} />
            </Pressable>
            <Pressable testID={`banner-delete-${b.id}`} onPress={() => run(`/admin/banners/${b.id}`, "DELETE", undefined, "تم حذف البنر")} style={s.iconBtn}>
              <Icon name="trash-can-outline" size={18} color={colors.error} />
            </Pressable>
          </View>
          {open === b.id && <BannerForm b={b} onDone={() => setOpen(null)} />}
        </View>
      ))}
    </View>
  );
}

// ---------- Users ----------
function UserCard({ id }: { id: string }) {
  const { colors } = useTheme();
  const s = useStyles();
  const q = useQuery({ queryKey: ["admin-user", id], queryFn: () => api<UserDetail>(`/admin/users/${id}`) });
  const run = useRun([["admin-user", id], ["admin-users"]]);
  const [days, setDays] = useState("7");
  if (q.isLoading || !q.data) return <Loader />;
  const u = q.data;
  const stat = (label: string, value: string | number, tid: string) => (
    <View style={s.stat} testID={tid}>
      <Txt weight="bold" size={16} color={colors.brand}>{value}</Txt>
      <Txt size={11} color={colors.muted}>{label}</Txt>
    </View>
  );
  const act = (action: string, msg: string) => run(`/admin/users/${id}/action`, "POST", { action, days: Number(days) || 7 }, msg);
  return (
    <View style={{ gap: 10 }} testID={`user-detail-${id}`}>
      <View style={{ flexDirection: L.ROW, flexWrap: "wrap", gap: 8 }}>
        {stat("العمر", u.age ?? "—", "user-age")}
        {stat("الجنس", u.gender === "female" ? "أنثى" : u.gender === "male" ? "ذكر" : "—", "user-gender")}
        {stat("التقييم", u.rating.avg ? `${u.rating.avg} (${u.rating.count})` : "—", "user-rating")}
        {stat("نظّم", u.organized, "user-organized")}
        {stat("شارك", u.joined, "user-joined")}
        {stat("الشكاوى", u.complaints, "user-complaints")}
        {stat("المستحقات", sar(u.dues), "user-dues")}
      </View>
      {u.recent_complaints.map((c, i) => (
        <Txt key={i} size={12} color={colors.onSurfaceSecondary}>• {REASON[c.reason] ?? c.reason} — {c.by}{c.note ? `: ${c.note}` : ""}</Txt>
      ))}
      <View style={{ flexDirection: L.ROW, alignItems: "center", gap: 8 }}>
        <Txt style={{ flex: 1 }} size={13}>إعفاء من رمز البريد (OTP)</Txt>
        <Switch testID={`user-otp-exempt-${id}`} value={u.otp_exempt} onValueChange={(on) => run(`/admin/users/${id}/otp-exempt`, "PUT", { on }, on ? "تم الإعفاء من الرمز" : "أصبح الرمز مطلوباً")} trackColor={{ true: colors.brandPrimary, false: colors.surfaceTertiary }} thumbColor={colors.brand} />
      </View>
      {u.locked_until && (
        <View style={{ flexDirection: L.ROW, alignItems: "center", gap: 8 }} testID={`user-locked-${id}`}>
          <Txt style={{ flex: 1 }} size={13} color={colors.error}>الدخول مقفل حتى {dayjs(u.locked_until).format("h:mm A")}</Txt>
          <Button testID={`user-unlock-${id}`} title="فك القفل" small icon="lock-open-variant-outline" onPress={() => run(`/admin/users/${id}/unlock`, "POST", undefined, "تم فك القفل")} />
        </View>
      )}
      {u.role !== "owner" && (
        <>
          <View style={{ flexDirection: L.ROW, gap: 8, alignItems: "flex-end" }}>
            <View style={{ width: 90 }}>
              <Input testID={`user-suspend-days-${id}`} label="أيام" keyboardType="number-pad" value={days} onChangeText={setDays} />
            </View>
            <Button testID={`user-suspend-${id}`} title={`إيقاف ${days || 0} يوم`} small variant="secondary" style={{ flex: 1, height: 50 }} onPress={() => act("suspend", "تم إيقاف الحساب")} />
          </View>
          <View style={{ flexDirection: L.ROW, gap: 8 }}>
            <Button testID={`user-warn-${id}`} title="إنذار" small variant="secondary" icon="alert-outline" style={{ flex: 1 }} onPress={() => act("warn", "تم إرسال الإنذار")} />
            {u.status === "active" ? (
              <Button testID={`user-ban-${id}`} title="حظر" small variant="danger" icon="cancel" style={{ flex: 1 }} onPress={() => act("ban", "تم حظر الحساب")} />
            ) : (
              <Button testID={`user-reactivate-${id}`} title="إعادة تفعيل" small icon="account-check-outline" style={{ flex: 1 }} onPress={() => act("reactivate", "تمت إعادة التفعيل")} />
            )}
          </View>
        </>
      )}
    </View>
  );
}

export function UsersPanel() {
  const { colors } = useTheme();
  const s = useStyles();
  const [term, setTerm] = useState("");
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const q = useQuery({ queryKey: ["admin-users", search], queryFn: () => api<UserRow[]>(`/admin/users?q=${encodeURIComponent(search)}`) });
  return (
    <View style={{ gap: 10 }} testID="users-panel">
      <View style={{ flexDirection: L.ROW, gap: 8, alignItems: "flex-end" }}>
        <View style={{ flex: 1 }}>
          <Input testID="users-search-input" label="بحث بالاسم أو البريد أو الجوال" value={term} onChangeText={setTerm} onSubmitEditing={() => setSearch(term)} returnKeyType="search" />
        </View>
        <Button testID="users-search-button" title="بحث" small icon="magnify" style={{ height: 50 }} onPress={() => setSearch(term)} />
      </View>
      {q.isLoading ? <Loader /> : !q.data?.length ? <EmptyState testID="users-empty" icon="account-search-outline" title="لا يوجد مستخدمون" /> : null}
      {q.data?.map((u) => (
        <View key={u.id} style={s.card} testID={`user-row-${u.id}`}>
          <Pressable testID={`user-open-${u.id}`} onPress={() => setOpen(open === u.id ? null : u.id)} style={{ flexDirection: L.ROW, alignItems: "center", gap: 8 }}>
            <View style={{ flex: 1 }}>
              <Txt weight="bold" size={15}>{u.name}</Txt>
              <Txt size={11} color={colors.muted}>{u.email}{u.age ? ` • ${u.age} سنة` : ""}</Txt>
            </View>
            <Badge label={STATUS_AR[u.status] ?? u.status} color={u.status === "active" ? colors.success : colors.error} testID={`user-status-${u.id}`} />
            <Icon name={open === u.id ? "chevron-up" : "chevron-down"} size={20} color={colors.brand} />
          </Pressable>
          {open === u.id && <UserCard id={u.id} />}
        </View>
      ))}
    </View>
  );
}

// ---------- Activities ----------
function ActivityEditor({ a, onDone }: { a: Activity; onDone: () => void }) {
  const run = useRun([["admin-activities"], ["activities"]]);
  const [f, setF] = useState({ title: a.title, description: a.description ?? "", when: dayjs(a.starts_at).format("YYYY-MM-DD HH:mm"), max: String(a.max_participants), city: a.city ?? "", district: a.district ?? "" });
  const [reason, setReason] = useState("");
  const [confirmDel, setConfirmDel] = useState(false);
  const when = dayjs(f.when);
  const save = async () => {
    const r = await run(`/admin/activities/${a.id}`, "PUT", { title: f.title, description: f.description, starts_at: when.toISOString(), max_participants: Number(f.max), city: f.city, district: f.district }, "تم تعديل الفعالية");
    if (r) onDone();
  };
  return (
    <View style={{ gap: 10 }}>
      <Input testID={`act-title-${a.id}`} label="العنوان" value={f.title} onChangeText={(v) => setF({ ...f, title: v })} />
      <Input testID={`act-desc-${a.id}`} label="الوصف" multiline value={f.description} onChangeText={(v) => setF({ ...f, description: v })} />
      <View style={{ flexDirection: L.ROW, gap: 8 }}>
        <View style={{ flex: 2 }}>
          <Input testID={`act-when-${a.id}`} label="الموعد (YYYY-MM-DD HH:mm)" value={f.when} onChangeText={(v) => setF({ ...f, when: v })} />
        </View>
        <View style={{ flex: 1 }}>
          <Input testID={`act-max-${a.id}`} label="العدد" keyboardType="number-pad" value={f.max} onChangeText={(v) => setF({ ...f, max: v })} />
        </View>
      </View>
      <View style={{ flexDirection: L.ROW, gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Input testID={`act-city-${a.id}`} label="المدينة" value={f.city} onChangeText={(v) => setF({ ...f, city: v })} />
        </View>
        <View style={{ flex: 1 }}>
          <Input testID={`act-district-${a.id}`} label="الحي" value={f.district} onChangeText={(v) => setF({ ...f, district: v })} />
        </View>
      </View>
      <Button testID={`act-save-${a.id}`} title="حفظ التعديل" small icon="content-save-outline" disabled={!when.isValid() || f.title.length < 3} onPress={save} />
      {a.status !== "cancelled" && (
        <View style={{ flexDirection: L.ROW, gap: 8, alignItems: "flex-end" }}>
          <View style={{ flex: 1 }}>
            <Input testID={`act-cancel-reason-${a.id}`} label="سبب الإلغاء (يُرسل للمشاركين)" value={reason} onChangeText={setReason} />
          </View>
          <Button testID={`act-cancel-${a.id}`} title="إلغاء" small variant="danger" style={{ height: 50 }} disabled={reason.trim().length < 3} onPress={async () => { if (await run(`/admin/activities/${a.id}/cancel`, "POST", { reason }, "تم إلغاء الفعالية وإشعار المشاركين")) onDone(); }} />
        </View>
      )}
      <Button
        testID={`act-delete-${a.id}`}
        title={confirmDel ? "تأكيد الحذف النهائي" : "حذف الفعالية"}
        small
        variant="danger"
        icon="trash-can-outline"
        onPress={async () => {
          if (!confirmDel) return setConfirmDel(true);
          if (await run(`/admin/activities/${a.id}`, "DELETE", undefined, "تم حذف الفعالية")) onDone();
        }}
      />
    </View>
  );
}

const ACT_STATUS = [
  { key: "", label: "الكل" },
  { key: "open", label: "مفتوحة" },
  { key: "confirmed", label: "مؤكدة" },
  { key: "past", label: "منتهية" },
  { key: "cancelled", label: "ملغاة" },
];

export function ActivitiesPanel() {
  const { colors } = useTheme();
  const s = useStyles();
  const { data: games } = useGames();
  const [term, setTerm] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [game, setGame] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const q = useQuery({
    queryKey: ["admin-activities", search, status, game],
    queryFn: () => api<Activity[]>(`/admin/activities?${new URLSearchParams({ q: search, status, game })}`),
  });
  return (
    <View style={{ gap: 10 }} testID="activities-panel">
      <View style={{ flexDirection: L.ROW, gap: 8, alignItems: "flex-end" }}>
        <View style={{ flex: 1 }}>
          <Input testID="acts-search-input" label="بحث بالعنوان أو المنظم أو المدينة" value={term} onChangeText={setTerm} onSubmitEditing={() => setSearch(term)} returnKeyType="search" />
        </View>
        <Button testID="acts-search-button" title="بحث" small icon="magnify" style={{ height: 50 }} onPress={() => setSearch(term)} />
      </View>
      <HScroll style={{ height: 44, flexGrow: 0 }} contentContainerStyle={{ gap: 8, alignItems: "center" }}>
        {ACT_STATUS.map((o) => (
          <Chip key={o.key || "all"} testID={`acts-status-${o.key || "all"}`} label={o.label} selected={status === o.key} onPress={() => setStatus(o.key)} />
        ))}
      </HScroll>
      <HScroll style={{ height: 44, flexGrow: 0 }} contentContainerStyle={{ gap: 8, alignItems: "center" }}>
        <Chip testID="acts-game-all" label="كل الألعاب" selected={!game} onPress={() => setGame("")} />
        {(games ?? []).map((g) => (
          <Chip key={g.key} testID={`acts-game-${g.key}`} label={g.name} selected={game === g.key} onPress={() => setGame(g.key)} />
        ))}
      </HScroll>
      {q.isLoading ? <Loader /> : !q.data?.length ? <EmptyState testID="acts-empty" icon="calendar-search" title="لا توجد فعاليات" /> : null}
      {q.data?.map((a) => (
        <View key={a.id} style={s.card} testID={`admin-act-${a.id}`}>
          <Pressable testID={`admin-act-open-${a.id}`} onPress={() => setOpen(open === a.id ? null : a.id)} style={{ flexDirection: L.ROW, alignItems: "center", gap: 8 }}>
            <View style={{ flex: 1 }}>
              <Txt weight="bold" size={14} numberOfLines={1}>{a.title}</Txt>
              <Txt size={11} color={colors.muted}>
                {formatWhen(a.starts_at)} • {a.city || "عن بُعد"} • {a.participants_count}/{a.max_participants} • {AUDIENCE_LABEL[a.audience] ?? ""}
              </Txt>
            </View>
            <Badge
              label={a.status === "cancelled" ? "ملغاة" : a.status === "confirmed" ? "مؤكدة" : "مفتوحة"}
              color={a.status === "cancelled" ? colors.error : a.status === "confirmed" ? colors.success : colors.brand}
              testID={`admin-act-status-${a.id}`}
            />
          </Pressable>
          {open === a.id && <ActivityEditor a={a} onDone={() => setOpen(null)} />}
        </View>
      ))}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  card: { gap: 10, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: c.border, backgroundColor: c.surfaceSecondary },
  iconBtn: { width: 36, height: 36, borderRadius: 10, backgroundColor: c.surfaceTertiary, alignItems: "center", justifyContent: "center" },
  imgPick: { height: 140, borderRadius: 14, overflow: "hidden", borderWidth: 1, borderColor: c.borderStrong, borderStyle: "dashed", backgroundColor: c.surfaceTertiary, justifyContent: "flex-end" },
  imgOverlay: { flexDirection: L.ROW, alignItems: "center", justifyContent: "center", gap: 6, padding: 8, backgroundColor: c.scrim },
  thumb: { width: 64, height: 40, borderRadius: 8, backgroundColor: c.surfaceTertiary },
  stat: { minWidth: 92, flexGrow: 1, padding: 10, borderRadius: 12, backgroundColor: c.surfaceTertiary, borderWidth: 1, borderColor: c.border, gap: 2 },
}));
