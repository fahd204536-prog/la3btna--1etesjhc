import { useQuery, useQueryClient } from "@tanstack/react-query";
import { isEn } from "@/src/i18n";
import dayjs from "dayjs";
import { useState } from "react";
import { Pressable, View } from "react-native";
import Svg, { Circle } from "react-native-svg";

import { api } from "@/src/api";
import { sar } from "@/src/cart";
import { makeStyles, useTheme } from "@/src/theme";
import { useToast } from "@/src/toast";
import { Badge, Button, Chip, HScroll, Icon, IconName, Input, Loader, Txt, L } from "@/src/ui";

type Count = { key: string; count: number; name?: string };
type Stats = {
  month: string;
  revenue: { sources: { key: string; label: string; amount: number; manual: number }[]; total: number; collected_dues: number; outstanding_dues: number };
  manual_entries: { id: string; source: string; label: string; amount: number; reason: string; created_at: string }[];
  users: { total: number; new: number; by_month: { month: string; count: number }[]; male: number; female: number };
  activities: { created: number; confirmed: number; completed: number; cancelled: number; participants: number; acceptance_rate: number | null };
  top_cities: Count[];
  referrals?: { count: number; credit_given: number };
  top_games: Count[];
  partners: { stores: number; venues: number; academies: number };
};
const SOURCE_KEYS = [
  { key: "store", label: "المتجر" },
  { key: "confirm_fees", label: "رسوم الجدية" },
  { key: "featured_fees", label: "التمييز/لاعب" },
  { key: "featured_packages", label: "الباقات" },
  { key: "academy_ads", label: "إعلانات الأكاديميات" },
  { key: "ads", label: "الإعلانات" },
  { key: "contracts", label: "العقود" },
  { key: "other", label: "أخرى" },
];

function Section({ title, icon, children, testID }: { title: string; icon: IconName; children: React.ReactNode; testID: string }) {
  const { colors } = useTheme();
  const s = useStyles();
  return (
    <View style={s.card} testID={testID}>
      <View style={{ flexDirection: L.ROW, alignItems: "center", gap: 8 }}>
        <Icon name={icon} size={20} color={colors.brand} />
        <Txt weight="bold" size={16} color={colors.brand}>{title}</Txt>
      </View>
      {children}
    </View>
  );
}

function Kpi({ label, value, testID }: { label: string; value: string | number; testID: string }) {
  const { colors } = useTheme();
  const s = useStyles();
  return (
    <View style={s.kpi} testID={testID}>
      <Txt weight="bold" size={18} color={colors.onSurface}>{value}</Txt>
      <Txt size={11} color={colors.muted}>{label}</Txt>
    </View>
  );
}

// Horizontal bars (right-aligned for RTL), scaled to the max value.
function Bars({ rows, money, testID }: { rows: { label: string; value: number }[]; money?: boolean; testID: string }) {
  const { colors } = useTheme();
  const max = Math.max(1, ...rows.map((r) => Math.abs(r.value)));
  return (
    <View style={{ gap: 8 }} testID={testID}>
      {rows.map((r) => (
        <View key={r.label} style={{ gap: 4 }}>
          <View style={{ flexDirection: L.ROW, justifyContent: "space-between" }}>
            <Txt size={12} color={colors.onSurfaceSecondary}>{r.label}</Txt>
            <Txt weight="bold" size={12}>{money ? sar(r.value) : r.value}</Txt>
          </View>
          <View style={{ height: 8, borderRadius: 4, backgroundColor: colors.surfaceTertiary, overflow: "hidden", flexDirection: L.ROW }}>
            <View style={{ width: `${(Math.abs(r.value) / max) * 100}%`, backgroundColor: r.value < 0 ? colors.error : colors.brand, borderRadius: 4 }} />
          </View>
        </View>
      ))}
    </View>
  );
}

// Vertical columns for a time series.
function Columns({ rows, testID }: { rows: { label: string; value: number }[]; testID: string }) {
  const { colors } = useTheme();
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <View style={{ flexDirection: L.ROW, alignItems: "flex-end", gap: 8, height: 130 }} testID={testID}>
      {rows.map((r) => (
        <View key={r.label} style={{ flex: 1, alignItems: "center", gap: 4 }}>
          <Txt weight="bold" size={11}>{r.value}</Txt>
          <View style={{ width: "70%", height: Math.max(4, (r.value / max) * 80), borderTopLeftRadius: 6, borderTopRightRadius: 6, backgroundColor: colors.brandPrimary, borderWidth: 1, borderColor: colors.brand }} />
          <Txt size={10} color={colors.muted}>{r.label}</Txt>
        </View>
      ))}
    </View>
  );
}

function Donut({ male, female }: { male: number; female: number }) {
  const { colors } = useTheme();
  const total = male + female || 1;
  const r = 42;
  const c = 2 * Math.PI * r;
  const fem = (female / total) * c;
  return (
    <View style={{ flexDirection: L.ROW, alignItems: "center", gap: 16 }} testID="stats-gender-pie">
      <Svg width={110} height={110} viewBox="0 0 110 110">
        <Circle cx={55} cy={55} r={r} stroke={colors.brandPrimary} strokeWidth={16} fill="none" />
        <Circle cx={55} cy={55} r={r} stroke={colors.brand} strokeWidth={16} fill="none" strokeDasharray={`${fem} ${c - fem}`} transform="rotate(-90 55 55)" />
      </Svg>
      <View style={{ gap: 8 }}>
        <Legend color={colors.brandPrimary} label={`ذكور ${male} (${Math.round((male / total) * 100)}%)`} />
        <Legend color={colors.brand} label={`إناث ${female} (${Math.round((female / total) * 100)}%)`} />
      </View>
    </View>
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <View style={{ flexDirection: L.ROW, alignItems: "center", gap: 6 }}>
      <View style={{ width: 12, height: 12, borderRadius: 3, backgroundColor: color }} />
      <Txt size={13}>{label}</Txt>
    </View>
  );
}

function ManualEntryForm({ month }: { month: string }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [f, setF] = useState({ source: "other", amount: "", reason: "" });
  const [busy, setBusy] = useState(false);
  const n = Number(f.amount);
  const save = async () => {
    setBusy(true);
    try {
      await api("/admin/revenue-entries", { method: "POST", body: { month, source: f.source, amount: n, reason: f.reason } });
      toast("تمت إضافة القيد اليدوي");
      setF({ source: "other", amount: "", reason: "" });
      qc.invalidateQueries({ queryKey: ["admin-stats", month] });
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={{ gap: 10 }}>
      <HScroll style={{ height: 44, flexGrow: 0 }} contentContainerStyle={{ gap: 8, alignItems: "center" }}>
        {SOURCE_KEYS.map((o) => (
          <Chip key={o.key} testID={`manual-source-${o.key}`} label={o.label} selected={f.source === o.key} onPress={() => setF({ ...f, source: o.key })} />
        ))}
      </HScroll>
      <Input testID="manual-amount-input" label="المبلغ (سالب للتصحيح)" keyboardType="numbers-and-punctuation" value={f.amount} onChangeText={(v) => setF({ ...f, amount: v })} />
      <Input testID="manual-reason-input" label="السبب" value={f.reason} onChangeText={(v) => setF({ ...f, reason: v })} />
      <Button testID="manual-save-button" title="إضافة قيد يدوي" small icon="plus" loading={busy} disabled={!n || isNaN(n) || f.reason.trim().length < 3} onPress={save} />
    </View>
  );
}

export function StatsPanel() {
  const { colors } = useTheme();
  const s = useStyles();
  const [month, setMonth] = useState(dayjs().format("YYYY-MM"));
  const q = useQuery({ queryKey: ["admin-stats", month], queryFn: () => api<Stats>(`/admin/stats?month=${month}`) });
  const shift = (d: number) => setMonth(dayjs(`${month}-01`).add(d, "month").format("YYYY-MM"));
  const isCurrent = month === dayjs().format("YYYY-MM");
  const d = q.data;
  return (
    <View style={{ gap: 12 }} testID="stats-panel">
      <View style={s.monthBar}>
        <Pressable testID="stats-prev-month" onPress={() => shift(-1)} style={s.navBtn} hitSlop={6}>
          <Icon name={isEn() ? "chevron-left" : "chevron-right"} size={22} color={colors.brand} />
        </Pressable>
        <Txt weight="bold" size={17} style={{ flex: 1, textAlign: "center" }} testID="stats-month">
          {dayjs(`${month}-01`).format("MMMM YYYY")}
        </Txt>
        <Pressable testID="stats-next-month" disabled={isCurrent} onPress={() => shift(1)} style={[s.navBtn, isCurrent && { opacity: 0.3 }]} hitSlop={6}>
          <Icon name={isEn() ? "chevron-right" : "chevron-left"} size={22} color={colors.brand} />
        </Pressable>
      </View>
      {q.isLoading || !d ? (
        <Loader />
      ) : (
        <>
          <View style={s.hero} testID="stats-revenue-total">
            <Txt size={13} color={colors.onBrandTertiary}>إجمالي إيرادات الشهر</Txt>
            <Txt weight="bold" size={32} color={colors.brand}>{sar(d.revenue.total)}</Txt>
            <View style={{ flexDirection: L.ROW, gap: 16 }}>
              <Txt size={12} color={colors.onSurfaceSecondary} testID="stats-collected">محصّل من المستحقات: {sar(d.revenue.collected_dues)}</Txt>
              <Txt size={12} color={colors.warning} testID="stats-outstanding">مستحقات معلّقة: {sar(d.revenue.outstanding_dues)}</Txt>
            </View>
          </View>
          <Section title="الإيرادات حسب المصدر" icon="chart-bar" testID="stats-revenue-sources">
            <Bars testID="stats-sources-bars" money rows={d.revenue.sources.map((x) => ({ label: x.manual ? `${x.label} (منها يدوي ${sar(x.manual)})` : x.label, value: x.amount }))} />
            <Txt size={11} color={colors.muted}>رسوم العقود الشهرية للعلم (تُحصّل خارج التطبيق). الإعلانات غير مفعّلة بعد.</Txt>
          </Section>
          <Section title="المستخدمون" icon="account-group-outline" testID="stats-users">
            <View style={s.kpiRow}>
              <Kpi label="إجمالي المستخدمين" value={d.users.total} testID="stats-users-total" />
              <Kpi label="جدد هذا الشهر" value={d.users.new} testID="stats-users-new" />
            </View>
            <Columns testID="stats-users-by-month" rows={d.users.by_month.map((m) => ({ label: dayjs(`${m.month}-01`).format("MMM"), value: m.count }))} />
            <Donut male={d.users.male} female={d.users.female} />
          </Section>
          <Section title="الفعاليات" icon="calendar-star" testID="stats-activities">
            <View style={s.kpiRow}>
              <Kpi label="أُنشئت" value={d.activities.created} testID="stats-acts-created" />
              <Kpi label="أُكّدت" value={d.activities.confirmed} testID="stats-acts-confirmed" />
              <Kpi label="اكتملت" value={d.activities.completed} testID="stats-acts-completed" />
            </View>
            <View style={s.kpiRow}>
              <Kpi label="المشاركون" value={d.activities.participants} testID="stats-participants" />
              <Kpi label="نسبة القبول" value={d.activities.acceptance_rate == null ? "—" : `${d.activities.acceptance_rate}%`} testID="stats-acceptance" />
              <Kpi label="ملغاة" value={d.activities.cancelled} testID="stats-acts-cancelled" />
            </View>
          </Section>
          <Section title="الألعاب الأكثر نشاطاً" icon="trophy-outline" testID="stats-top-games">
            {d.top_games.length ? <Bars testID="stats-games-bars" rows={d.top_games.map((g) => ({ label: g.name ?? g.key, value: g.count }))} /> : <Txt color={colors.muted}>لا توجد فعاليات هذا الشهر</Txt>}
          </Section>
          <Section title="أكثر المدن نشاطاً" icon="map-marker-radius-outline" testID="stats-top-cities">
            <Bars testID="stats-cities-bars" rows={d.top_cities.map((c) => ({ label: c.key, value: c.count }))} />
          </Section>
          <Section title="شارك واربح (تكلفة)" icon="gift-outline" testID="stats-referrals">
            <View style={s.kpiRow}>
              <Kpi label="دعوات ناجحة" value={d.referrals?.count ?? 0} testID="stats-referrals-count" />
              <Kpi label="رصيد ممنوح" value={sar(d.referrals?.credit_given ?? 0)} testID="stats-referrals-credit" />
            </View>
          </Section>
          <Section title="الشركاء" icon="handshake-outline" testID="stats-partners">
            <View style={s.kpiRow}>
              <Kpi label="متاجر وشركاء" value={d.partners.stores} testID="stats-partners-stores" />
              <Kpi label="ملاعب" value={d.partners.venues} testID="stats-partners-venues" />
              <Kpi label="أكاديميات" value={d.partners.academies} testID="stats-partners-academies" />
            </View>
          </Section>
          <Section title="قيود يدوية وتصحيحات" icon="pencil-box-multiple-outline" testID="stats-manual">
            {d.manual_entries.map((e) => (
              <View key={e.id} style={{ flexDirection: L.ROW, alignItems: "center", gap: 8 }} testID={`manual-entry-${e.id}`}>
                <Badge label="يدوي" color={colors.warning} />
                <View style={{ flex: 1 }}>
                  <Txt size={13}>{e.label} • {e.reason}</Txt>
                  <Txt size={11} color={colors.muted}>{dayjs(e.created_at).format("D MMM h:mm A")}</Txt>
                </View>
                <Txt weight="bold" color={e.amount < 0 ? colors.error : colors.success}>{sar(e.amount)}</Txt>
              </View>
            ))}
            <ManualEntryForm month={month} />
          </Section>
        </>
      )}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  card: { gap: 12, padding: 16, borderRadius: 18, borderWidth: 1, borderColor: c.border, backgroundColor: c.surfaceSecondary },
  hero: { gap: 6, padding: 18, borderRadius: 20, borderWidth: 1, borderColor: c.borderStrong, backgroundColor: c.brandTertiary },
  kpiRow: { flexDirection: L.ROW, gap: 8 },
  kpi: { flex: 1, padding: 10, borderRadius: 12, backgroundColor: c.surfaceTertiary, borderWidth: 1, borderColor: c.border, gap: 2 },
  monthBar: { flexDirection: L.ROW, alignItems: "center", gap: 8, padding: 6, borderRadius: 14, backgroundColor: c.surfaceSecondary, borderWidth: 1, borderColor: c.border },
  navBtn: { width: 44, height: 44, borderRadius: 12, backgroundColor: c.surfaceTertiary, alignItems: "center", justifyContent: "center" },
}));
