import { useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import { useState } from "react";
import { Platform, Pressable, Share, Switch, View } from "react-native";

import { api } from "@/src/api";
import { sar } from "@/src/cart";
import { ImageField } from "@/src/components/AdminControl";
import { useGames, useRegions } from "@/src/hooks";
import { makeStyles, useTheme } from "@/src/theme";
import { useToast } from "@/src/toast";
import { Badge, Button, Chip, EmptyState, HScroll, Icon, Input, Loader, Txt, L } from "@/src/ui";

type Ad = {
  id: string;
  advertiser: string;
  phone: string;
  image: string;
  title: string;
  text: string;
  action: "link" | "call" | "whatsapp" | "none";
  target: string;
  placement: "home" | "feed" | "store" | "academies";
  regions: string[];
  gender: "all" | "male" | "female";
  games: string[];
  starts_on: string;
  ends_on: string;
  price: number;
  paid: boolean;
  package_id?: string | null;
  package_name?: string;
  expected_views?: number | null;
  impressions?: number;
  clicks?: number;
  active?: boolean;
};
type Report = { package_name: string; expected_views: number | null;
} & { impressions: number; unique_users: number; clicks: number; ctr: number; by_day: { day: string; impressions: number; clicks: number }[] };

const PLACEMENTS = [
  { key: "home", label: "بانر الرئيسية" },
  { key: "feed", label: "بين بطاقات الأنشطة" },
  { key: "store", label: "المتجر" },
  { key: "academies", label: "الأكاديميات" },
] as const;
const ACTIONS = [
  { key: "none", label: "بدون" },
  { key: "link", label: "رابط" },
  { key: "call", label: "اتصال" },
  { key: "whatsapp", label: "واتساب" },
] as const;
const PL_AR: Record<string, string> = Object.fromEntries(PLACEMENTS.map((p) => [p.key, p.label]));

function useRun() {
  const toast = useToast();
  const qc = useQueryClient();
  return async (path: string, method: string, body?: object, msg = "تم الحفظ") => {
    try {
      const r = await api(path, { method, body });
      toast(msg);
      qc.invalidateQueries({ queryKey: ["admin-ads"] });
      qc.invalidateQueries({ queryKey: ["ads"] });
      qc.invalidateQueries({ queryKey: ["admin-ad-requests"] });
      return r ?? true;
    } catch (e: any) {
      toast(e.message, "error");
      return null;
    }
  };
}

function AdForm({ ad, prefill, onDone }: { ad?: Ad; prefill?: Partial<Ad>; onDone: () => void }) {
  const { colors } = useTheme();
  const run = useRun();
  const { data: games } = useGames();
  const { data: regions } = useRegions();
  const t = dayjs().format("YYYY-MM-DD");
  const [f, setF] = useState<Ad>(
    ad ?? { id: "", advertiser: "", phone: "", image: "", title: "", text: "", action: "none", target: "", placement: "home", regions: [], gender: "all", games: [], starts_on: t, ends_on: dayjs().add(30, "day").format("YYYY-MM-DD"), price: 0, paid: false, ...prefill },
  );
  const [price, setPrice] = useState(String(ad?.price ?? prefill?.price ?? ""));
  const tid = ad?.id ?? "new";
  const toggle = (k: "regions" | "games", v: string) => setF({ ...f, [k]: f[k].includes(v) ? f[k].filter((x) => x !== v) : [...f[k], v] });
  const save = async () => {
    const { id, impressions, clicks, active, ...body } = f;
    const r = await run(ad ? `/admin/ads/${ad.id}` : "/admin/ads", ad ? "PUT" : "POST", { ...body, price: Number(price) || 0 }, "تم حفظ الإعلان");
    if (r) onDone();
  };
  return (
    <View style={{ gap: 10 }}>
      <ImageField testID={`ad-image-${tid}`} value={f.image} onChange={(v) => setF({ ...f, image: v })} />
      <View style={{ flexDirection: L.ROW, gap: 8 }}>
        <View style={{ flex: 1 }}><Input testID={`ad-advertiser-${tid}`} label="المعلن" value={f.advertiser} onChangeText={(v) => setF({ ...f, advertiser: v })} /></View>
        <View style={{ flex: 1 }}><Input testID={`ad-phone-${tid}`} label="جوال المعلن" keyboardType="phone-pad" value={f.phone} onChangeText={(v) => setF({ ...f, phone: v })} /></View>
      </View>
      <Input testID={`ad-title-${tid}`} label="العنوان" value={f.title} onChangeText={(v) => setF({ ...f, title: v })} />
      <Input testID={`ad-text-${tid}`} label="نص (اختياري)" value={f.text} onChangeText={(v) => setF({ ...f, text: v })} />
      <Txt weight="semi" size={13}>الإجراء</Txt>
      <HScroll contentContainerStyle={{ gap: 8 }}>
        {ACTIONS.map((a) => <Chip key={a.key} testID={`ad-action-${tid}-${a.key}`} label={a.label} selected={f.action === a.key} onPress={() => setF({ ...f, action: a.key })} />)}
      </HScroll>
      {f.action !== "none" && (
        <Input testID={`ad-target-${tid}`} label={f.action === "link" ? "الرابط https://" : "رقم الجوال"} autoCapitalize="none" keyboardType={f.action === "link" ? "url" : "phone-pad"} value={f.target} onChangeText={(v) => setF({ ...f, target: v })} />
      )}
      <Txt weight="semi" size={13}>مكان الظهور</Txt>
      <HScroll contentContainerStyle={{ gap: 8 }}>
        {PLACEMENTS.map((p) => <Chip key={p.key} testID={`ad-placement-${tid}-${p.key}`} label={p.label} selected={f.placement === p.key} onPress={() => setF({ ...f, placement: p.key })} />)}
      </HScroll>
      <Txt weight="semi" size={13}>الاستهداف (اختياري)</Txt>
      <HScroll contentContainerStyle={{ gap: 8 }}>
        {[{ k: "all", l: "الجميع" }, { k: "male", l: "رجال" }, { k: "female", l: "نساء" }].map((g) => (
          <Chip key={g.k} testID={`ad-gender-${tid}-${g.k}`} label={g.l} selected={f.gender === g.k} onPress={() => setF({ ...f, gender: g.k as Ad["gender"] })} />
        ))}
      </HScroll>
      <HScroll contentContainerStyle={{ gap: 8 }}>
        {(regions ?? []).map((r) => <Chip key={r.name} testID={`ad-region-${tid}-${r.name}`} label={r.name.replace("منطقة ", "")} selected={f.regions.includes(r.name)} onPress={() => toggle("regions", r.name)} />)}
      </HScroll>
      <HScroll contentContainerStyle={{ gap: 8 }}>
        {(games ?? []).map((g) => <Chip key={g.key} testID={`ad-game-${tid}-${g.key}`} label={g.name} selected={f.games.includes(g.key)} onPress={() => toggle("games", g.key)} />)}
      </HScroll>
      <View style={{ flexDirection: L.ROW, gap: 8 }}>
        <View style={{ flex: 1 }}><Input testID={`ad-start-${tid}`} label="من (YYYY-MM-DD)" value={f.starts_on} onChangeText={(v) => setF({ ...f, starts_on: v })} /></View>
        <View style={{ flex: 1 }}><Input testID={`ad-end-${tid}`} label="إلى" value={f.ends_on} onChangeText={(v) => setF({ ...f, ends_on: v })} /></View>
      </View>
      <View style={{ flexDirection: L.ROW, gap: 8, alignItems: "center" }}>
        <View style={{ flex: 1 }}><Input testID={`ad-price-${tid}`} label="السعر (ر.س)" keyboardType="decimal-pad" value={price} onChangeText={setPrice} /></View>
        <Txt size={13} color={f.paid ? colors.success : colors.warning}>{f.paid ? "مدفوع" : "غير مدفوع"}</Txt>
        <Switch testID={`ad-paid-${tid}`} value={f.paid} onValueChange={(v) => setF({ ...f, paid: v })} trackColor={{ true: colors.brandPrimary, false: colors.surfaceTertiary }} thumbColor={colors.brand} />
      </View>
      <Button testID={`ad-save-${tid}`} title="حفظ الإعلان" icon="content-save-outline" small disabled={!f.image || f.title.length < 2 || f.advertiser.length < 2} onPress={save} />
    </View>
  );
}

function AdReport({ ad }: { ad: Ad }) {
  const { colors } = useTheme();
  const s = useStyles();
  const toast = useToast();
  const q = useQuery({ queryKey: ["ad-report", ad.id], queryFn: () => api<Report>(`/admin/ads/${ad.id}/report`) });
  if (!q.data) return <Loader />;
  const d = q.data;
  const max = Math.max(1, ...d.by_day.map((x) => x.impressions));
  const text = `تقرير إعلان «${ad.title}» على لعبتنا\nالمعلن: ${ad.advertiser}\nالفترة: ${ad.starts_on} إلى ${ad.ends_on}\nالظهور: ${d.impressions}\nمستخدمون فريدون: ${d.unique_users}\nالنقرات: ${d.clicks}\nنسبة النقر: ${d.ctr}%`;
  const share = async () => {
    if (Platform.OS === "web") {
      const nav: any = navigator;
      if (nav.share) return nav.share({ text }).catch(() => {});
      try {
        await nav.clipboard.writeText(text);
      } catch {
        return window.prompt("انسخ النص", text);
      }
      return toast("تم نسخ التقرير");
    }
    Share.share({ message: text }).catch(() => {});
  };
  return (
    <View style={{ gap: 10 }} testID={`ad-report-${ad.id}`}>
      {d.package_name ? (
        <Txt size={13} color={colors.onSurfaceSecondary} testID={`ad-report-package-${ad.id}`}>
          الباقة: {d.package_name} • المتوقع {d.expected_views ?? "—"} مقابل الفعلي {d.impressions}
        </Txt>
      ) : null}
      <View style={{ flexDirection: L.ROW, gap: 8 }}>
        {[
          { l: "الظهور", v: d.impressions, k: "imps" },
          { l: "فريدون", v: d.unique_users, k: "uniq" },
          { l: "النقرات", v: d.clicks, k: "clicks" },
          { l: "CTR", v: `${d.ctr}%`, k: "ctr" },
        ].map((x) => (
          <View key={x.k} style={s.stat} testID={`ad-report-${x.k}`}>
            <Txt weight="bold" size={16} color={colors.brand}>{x.v}</Txt>
            <Txt size={10} color={colors.muted}>{x.l}</Txt>
          </View>
        ))}
      </View>
      {d.by_day.length > 0 && (
        <View style={{ flexDirection: L.ROW, alignItems: "flex-end", gap: 4, height: 90 }} testID={`ad-report-chart-${ad.id}`}>
          {d.by_day.slice(-14).map((x) => (
            <View key={x.day} style={{ flex: 1, alignItems: "center", gap: 2 }}>
              <View style={{ width: "80%", height: Math.max(3, (x.impressions / max) * 60), backgroundColor: colors.brandPrimary, borderTopLeftRadius: 4, borderTopRightRadius: 4, borderWidth: 1, borderColor: colors.brand }} />
              <Txt size={9} color={colors.muted}>{x.day.slice(8)}</Txt>
            </View>
          ))}
        </View>
      )}
      <Button testID={`ad-report-share-${ad.id}`} title="مشاركة التقرير" icon="share-variant-outline" small variant="secondary" onPress={share} />
    </View>
  );
}

type Pkg = { id: string; name: string; name_en: string; placements: Ad["placement"][]; days: number; region: string; city: string; price: number; active: boolean; estimated: number; expected_views: number; expected_manual: boolean; expected_override: number | null };
type AdReq = { id: string; business: string; contact: string; phone: string; email: string; city: string; notes: string; image: string; status: string; created_at: string; package: Pkg | null };

function PackageForm({ p, onDone }: { p?: Pkg; onDone: () => void }) {
  const { colors } = useTheme();
  const run = useRun();
  const { data: regions } = useRegions();
  const [f, setF] = useState({ name: p?.name ?? "", name_en: p?.name_en ?? "", placements: p?.placements ?? (["home"] as Ad["placement"][]), days: String(p?.days ?? 30), region: p?.region ?? "", price: String(p?.price ?? ""), override: p?.expected_override != null ? String(p.expected_override) : "", active: p?.active ?? true });
  const tid = p?.id ?? "new";
  const save = async () => {
    const body = { name: f.name, name_en: f.name_en, placements: f.placements, days: Number(f.days), region: f.region, city: "", price: Number(f.price) || 0, expected_override: f.override === "" ? null : Number(f.override), active: f.active };
    if (await run(p ? `/admin/ad-packages/${p.id}` : "/admin/ad-packages", p ? "PUT" : "POST", body, "تم حفظ الباقة")) onDone();
  };
  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: L.ROW, gap: 8 }}>
        <View style={{ flex: 1 }}><Input testID={`pkg-name-${tid}`} label="الاسم" value={f.name} onChangeText={(v) => setF({ ...f, name: v })} /></View>
        <View style={{ flex: 1 }}><Input testID={`pkg-name-en-${tid}`} label="Name (EN)" value={f.name_en} onChangeText={(v) => setF({ ...f, name_en: v })} /></View>
      </View>
      <HScroll contentContainerStyle={{ gap: 8 }}>
        {PLACEMENTS.map((x) => (
          <Chip key={x.key} testID={`pkg-pl-${tid}-${x.key}`} label={x.label} selected={f.placements.includes(x.key)} onPress={() => setF({ ...f, placements: f.placements.includes(x.key) ? f.placements.filter((y) => y !== x.key) : [...f.placements, x.key] })} />
        ))}
      </HScroll>
      <HScroll contentContainerStyle={{ gap: 8 }}>
        <Chip testID={`pkg-region-${tid}-all`} label="كل المملكة" selected={!f.region} onPress={() => setF({ ...f, region: "" })} />
        {(regions ?? []).map((r) => <Chip key={r.name} testID={`pkg-region-${tid}-${r.name}`} label={r.name.replace("منطقة ", "")} selected={f.region === r.name} onPress={() => setF({ ...f, region: r.name })} />)}
      </HScroll>
      <View style={{ flexDirection: L.ROW, gap: 8 }}>
        <View style={{ flex: 1 }}><Input testID={`pkg-days-${tid}`} label="المدة (يوم)" keyboardType="number-pad" value={f.days} onChangeText={(v) => setF({ ...f, days: v })} /></View>
        <View style={{ flex: 1 }}><Input testID={`pkg-price-${tid}`} label="السعر (ر.س)" keyboardType="decimal-pad" value={f.price} onChangeText={(v) => setF({ ...f, price: v })} /></View>
        <View style={{ flex: 1 }}><Input testID={`pkg-override-${tid}`} label={`المتوقع (تلقائي ${p?.estimated ?? 0})`} keyboardType="number-pad" value={f.override} onChangeText={(v) => setF({ ...f, override: v })} /></View>
      </View>
      <View style={{ flexDirection: L.ROW, alignItems: "center", gap: 8 }}>
        <Txt style={{ flex: 1 }} size={13}>{f.active ? "معروضة في «أعلن معنا»" : "مخفية"}</Txt>
        <Switch testID={`pkg-active-${tid}`} value={f.active} onValueChange={(v) => setF({ ...f, active: v })} trackColor={{ true: colors.brandPrimary, false: colors.surfaceTertiary }} thumbColor={colors.brand} />
      </View>
      <Button testID={`pkg-save-${tid}`} title="حفظ الباقة" small disabled={f.name.length < 2 || !f.placements.length || !(Number(f.days) > 0)} onPress={save} />
    </View>
  );
}

function PackagesSection() {
  const { colors } = useTheme();
  const s = useStyles();
  const q = useQuery({ queryKey: ["admin-ad-packages"], queryFn: () => api<Pkg[]>("/admin/ad-packages") });
  const qc = useQueryClient();
  const [open, setOpen] = useState<string | null>(null);
  const done = () => { setOpen(null); qc.invalidateQueries({ queryKey: ["admin-ad-packages"] }); };
  return (
    <View style={{ gap: 8 }} testID="ad-packages-section">
      <Txt weight="bold" size={16} color={colors.brand}>باقات الإعلانات</Txt>
      {open === "new" ? <View style={s.card}><PackageForm onDone={done} /></View> : <Button testID="pkg-add" title="باقة جديدة" icon="plus" small variant="secondary" onPress={() => setOpen("new")} />}
      {q.data?.map((p) => (
        <View key={p.id} style={s.card} testID={`pkg-row-${p.id}`}>
          <Pressable testID={`pkg-edit-${p.id}`} onPress={() => setOpen(open === p.id ? null : p.id)} style={{ flexDirection: L.ROW, alignItems: "center", gap: 8 }}>
            <View style={{ flex: 1 }}>
              <Txt weight="bold">{p.name}</Txt>
              <Txt size={11} color={colors.muted}>{p.placements.map((x) => PL_AR[x]).join(" • ")} • {p.days} يوم • {p.region || "كل المملكة"} • {sar(p.price)}</Txt>
              <Txt size={11} color={colors.success}>المشاهدات المتوقعة: {p.expected_views > 0 ? p.expected_views : "لا توجد بيانات بعد"}{p.expected_manual ? " (يدوي)" : ""}</Txt>
            </View>
            {!p.active && <Badge label="مخفية" color={colors.muted} />}
          </Pressable>
          {open === p.id && <PackageForm p={p} onDone={done} />}
        </View>
      ))}
    </View>
  );
}

function RequestsSection({ onCreate }: { onCreate: (r: AdReq) => void }) {
  const { colors } = useTheme();
  const s = useStyles();
  const run = useRun();
  const q = useQuery({ queryKey: ["admin-ad-requests"], queryFn: () => api<AdReq[]>("/admin/ad-requests") });
  if (!q.data?.length) return null;
  return (
    <View style={{ gap: 8 }} testID="ad-requests-section">
      <Txt weight="bold" size={16} color={colors.brand}>طلبات الإعلان</Txt>
      {q.data.map((r) => (
        <View key={r.id} style={s.card} testID={`ad-request-${r.id}`}>
          <View style={{ flexDirection: L.ROW, alignItems: "center", gap: 8 }}>
            <View style={{ flex: 1 }}>
              <Txt weight="bold">{r.business} • {r.contact}</Txt>
              <Txt size={11} color={colors.muted}>{r.phone} • {r.email} • {r.city}{r.package ? ` • ${r.package.name}` : ""}</Txt>
              {r.notes ? <Txt size={12} color={colors.onSurfaceSecondary}>{r.notes}</Txt> : null}
            </View>
            <Badge label={{ new: "جديد", contacted: "تم التواصل", converted: "تحوّل لإعلان", rejected: "مرفوض" }[r.status] ?? r.status} color={r.status === "new" ? colors.warning : colors.success} />
          </View>
          <View style={{ flexDirection: L.ROW, gap: 8 }}>
            <Button testID={`ad-request-create-${r.id}`} title="إنشاء إعلان من الطلب" small icon="bullhorn-outline" style={{ flex: 1 }} onPress={() => onCreate(r)} />
            <Button testID={`ad-request-contacted-${r.id}`} title="تم التواصل" small variant="secondary" onPress={() => run(`/admin/ad-requests/${r.id}`, "PUT", { status: "contacted" }).then(() => q.refetch())} />
          </View>
        </View>
      ))}
    </View>
  );
}

export function AdsManager() {
  const { colors } = useTheme();
  const s = useStyles();
  const run = useRun();
  const q = useQuery({ queryKey: ["admin-ads"], queryFn: () => api<Ad[]>("/admin/ads") });
  const [open, setOpen] = useState<string | null>(null);
  const [report, setReport] = useState<string | null>(null);
  const [prefill, setPrefill] = useState<Partial<Ad> | undefined>(undefined);
  const [reqId, setReqId] = useState<string | null>(null); // marked «تحوّل لإعلان» only once the ad is saved
  const fromRequest = (r: AdReq) => {
    const p = r.package;
    setPrefill({
      advertiser: r.business, phone: r.phone, image: r.image, title: r.business, action: "call", target: r.phone,
      placement: p?.placements[0] ?? "home", regions: p?.region ? [p.region] : [],
      starts_on: dayjs().format("YYYY-MM-DD"), ends_on: dayjs().add(p?.days ?? 30, "day").format("YYYY-MM-DD"),
      price: p?.price ?? 0, package_id: p?.id ?? null, package_name: p?.name ?? "", expected_views: p?.expected_views ?? null,
    });
    setReqId(r.id);
    setOpen("new");
  };
  if (!q.data) return <Loader />;
  return (
    <View style={{ gap: 10 }} testID="ads-manager">
      <Txt size={12} color={colors.muted}>إعلانات تبيعها مباشرة للمتاجر والأندية (الدفع خارج التطبيق). المبالغ المدفوعة تظهر في الإيرادات كمصدر «الإعلانات».</Txt>
      <PackagesSection />
      <RequestsSection onCreate={fromRequest} />
      <Txt weight="bold" size={16} color={colors.brand}>الإعلانات</Txt>
      {open === "new" ? (
        <View style={s.card}><AdForm key={prefill?.advertiser ?? "blank"} prefill={prefill} onDone={() => {
          if (reqId) run(`/admin/ad-requests/${reqId}`, "PUT", { status: "converted" }, "تحوّل الطلب لإعلان");
          setOpen(null); setPrefill(undefined); setReqId(null);
        }} /></View>
      ) : (
        <Button testID="ad-add-button" title="إعلان جديد" icon="bullhorn-outline" small onPress={() => { setPrefill(undefined); setReqId(null); setOpen("new"); }} />
      )}
      {q.data.length === 0 && open !== "new" && <EmptyState testID="ads-empty" icon="bullhorn-outline" title="لا توجد إعلانات بعد" />}
      {q.data.map((a) => (
        <View key={a.id} style={s.card} testID={`ad-row-${a.id}`}>
          <View style={{ flexDirection: L.ROW, alignItems: "center", gap: 8 }}>
            <View style={{ flex: 1 }}>
              <Txt weight="bold" size={14} numberOfLines={1}>{a.title}</Txt>
              <Txt size={11} color={colors.muted}>
                {a.advertiser} • {PL_AR[a.placement]} • {a.starts_on} → {a.ends_on} • {sar(a.price)}
              </Txt>
              <Txt size={11} color={colors.onSurfaceSecondary}>👁 {a.impressions ?? 0} • 👆 {a.clicks ?? 0}</Txt>
            </View>
            <Badge label={a.paid ? "مدفوع" : "غير مدفوع"} color={a.paid ? colors.success : colors.warning} testID={`ad-paid-badge-${a.id}`} />
            {a.active && <Badge label="نشط" color={colors.brand} />}
          </View>
          <View style={{ flexDirection: L.ROW, gap: 8 }}>
            <Pressable testID={`ad-report-toggle-${a.id}`} onPress={() => setReport(report === a.id ? null : a.id)} style={s.iconBtn}>
              <Icon name="chart-bar" size={18} color={colors.brand} />
            </Pressable>
            <Pressable testID={`ad-edit-${a.id}`} onPress={() => setOpen(open === a.id ? null : a.id)} style={s.iconBtn}>
              <Icon name={open === a.id ? "close" : "pencil-outline"} size={18} color={colors.brand} />
            </Pressable>
            <Pressable testID={`ad-delete-${a.id}`} onPress={() => run(`/admin/ads/${a.id}`, "DELETE", undefined, "تم حذف الإعلان")} style={s.iconBtn}>
              <Icon name="trash-can-outline" size={18} color={colors.error} />
            </Pressable>
          </View>
          {report === a.id && <AdReport ad={a} />}
          {open === a.id && <AdForm ad={a} onDone={() => setOpen(null)} />}
        </View>
      ))}
    </View>
  );
}

// Owner setting: credit per successful referral («شارك واربح»)
export function ReferralSetting() {
  const { colors } = useTheme();
  const s = useStyles();
  const run = useRun();
  const q = useQuery({ queryKey: ["admin-referral"], queryFn: () => api<{ amount: number }>("/admin/referral-reward") });
  const [v, setV] = useState("");
  return (
    <View style={s.card} testID="referral-setting">
      <Txt weight="bold" size={14}>مكافأة «شارك واربح» لكل صديق (رصيد رسوم الجدية)</Txt>
      <View style={{ flexDirection: L.ROW, gap: 8, alignItems: "flex-end" }}>
        <View style={{ flex: 1 }}>
          <Input testID="referral-reward-input" label={`الحالية ${sar(q.data?.amount ?? 0.5)}`} keyboardType="decimal-pad" value={v} onChangeText={setV} />
        </View>
        <Button testID="referral-reward-save" title="حفظ" small style={{ height: 50 }} disabled={v === "" || isNaN(Number(v))} onPress={() => run("/admin/referral-reward", "PUT", { amount: Number(v) }).then(() => { setV(""); q.refetch(); })} />
      </View>
      <Txt size={11} color={colors.muted}>تُحتسب كتكلفة وليست إيراداً.</Txt>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  card: { gap: 10, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: c.border, backgroundColor: c.surfaceSecondary },
  iconBtn: { width: 36, height: 36, borderRadius: 10, backgroundColor: c.surfaceTertiary, alignItems: "center", justifyContent: "center" },
  stat: { flex: 1, alignItems: "center", padding: 8, borderRadius: 12, backgroundColor: c.surfaceTertiary, borderWidth: 1, borderColor: c.border },
}));
