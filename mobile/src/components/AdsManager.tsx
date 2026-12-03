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
import { Badge, Button, Chip, EmptyState, HScroll, Icon, Input, Loader, ROW, Txt } from "@/src/ui";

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
  impressions?: number;
  clicks?: number;
  active?: boolean;
};
type Report = { impressions: number; unique_users: number; clicks: number; ctr: number; by_day: { day: string; impressions: number; clicks: number }[] };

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
      return r ?? true;
    } catch (e: any) {
      toast(e.message, "error");
      return null;
    }
  };
}

function AdForm({ ad, onDone }: { ad?: Ad; onDone: () => void }) {
  const { colors } = useTheme();
  const run = useRun();
  const { data: games } = useGames();
  const { data: regions } = useRegions();
  const t = dayjs().format("YYYY-MM-DD");
  const [f, setF] = useState<Ad>(
    ad ?? { id: "", advertiser: "", phone: "", image: "", title: "", text: "", action: "none", target: "", placement: "home", regions: [], gender: "all", games: [], starts_on: t, ends_on: dayjs().add(30, "day").format("YYYY-MM-DD"), price: 0, paid: false },
  );
  const [price, setPrice] = useState(String(ad?.price ?? ""));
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
      <View style={{ flexDirection: ROW, gap: 8 }}>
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
      <View style={{ flexDirection: ROW, gap: 8 }}>
        <View style={{ flex: 1 }}><Input testID={`ad-start-${tid}`} label="من (YYYY-MM-DD)" value={f.starts_on} onChangeText={(v) => setF({ ...f, starts_on: v })} /></View>
        <View style={{ flex: 1 }}><Input testID={`ad-end-${tid}`} label="إلى" value={f.ends_on} onChangeText={(v) => setF({ ...f, ends_on: v })} /></View>
      </View>
      <View style={{ flexDirection: ROW, gap: 8, alignItems: "center" }}>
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
      <View style={{ flexDirection: ROW, gap: 8 }}>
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
        <View style={{ flexDirection: ROW, alignItems: "flex-end", gap: 4, height: 90 }} testID={`ad-report-chart-${ad.id}`}>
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

export function AdsManager() {
  const { colors } = useTheme();
  const s = useStyles();
  const run = useRun();
  const q = useQuery({ queryKey: ["admin-ads"], queryFn: () => api<Ad[]>("/admin/ads") });
  const [open, setOpen] = useState<string | null>(null);
  const [report, setReport] = useState<string | null>(null);
  if (!q.data) return <Loader />;
  return (
    <View style={{ gap: 10 }} testID="ads-manager">
      <Txt size={12} color={colors.muted}>إعلانات تبيعها مباشرة للمتاجر والأندية (الدفع خارج التطبيق). المبالغ المدفوعة تظهر في الإيرادات كمصدر «الإعلانات».</Txt>
      {open === "new" ? (
        <View style={s.card}><AdForm onDone={() => setOpen(null)} /></View>
      ) : (
        <Button testID="ad-add-button" title="إعلان جديد" icon="bullhorn-outline" small onPress={() => setOpen("new")} />
      )}
      {q.data.length === 0 && open !== "new" && <EmptyState testID="ads-empty" icon="bullhorn-outline" title="لا توجد إعلانات بعد" />}
      {q.data.map((a) => (
        <View key={a.id} style={s.card} testID={`ad-row-${a.id}`}>
          <View style={{ flexDirection: ROW, alignItems: "center", gap: 8 }}>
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
          <View style={{ flexDirection: ROW, gap: 8 }}>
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
      <View style={{ flexDirection: ROW, gap: 8, alignItems: "flex-end" }}>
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
