import { useQueryClient } from "@tanstack/react-query";
import { trAuto } from "@/src/i18n";
import { useState } from "react";
import { Pressable, Switch, View } from "react-native";

import { api, Court, Plan, Venue } from "@/src/api";
import { AUDIENCE_LABEL, durationLabel, sar } from "@/src/cart";
import { useGames } from "@/src/hooks";
import { makeStyles, useTheme } from "@/src/theme";
import { useToast } from "@/src/toast";
import { Badge, Button, Chip, Icon, IconName, Input, Segmented, Txt, L } from "@/src/ui";

const SIZES = ["خماسي", "سباعي", "تساعي", "أحد عشر", "زوجي", "فردي"];

function CourtForm({ venue, c, onDone }: { venue: Venue; c?: Court; onDone: () => void }) {
  const { colors } = useTheme();
  const toast = useToast();
  const { data: games } = useGames();
  const [f, setF] = useState({ name: c?.name ?? "", sport: c?.sport ?? venue.sports[0] ?? "", gender: c?.gender ?? ("" as Court["gender"] | ""), price: c ? String(c.price_per_hour) : "", size: c?.size_label ?? "", capacity: c?.capacity ? String(c.capacity) : "", active: c?.active ?? true });
  const [saving, setSaving] = useState(false);
  const policy = games?.find((g) => g.key === f.sport)?.gender_policy ?? "separate";
  const id = c?.id ?? "new";
  const save = async () => {
    if (f.name.trim().length < 2) return toast("أدخل اسم الملعب", "error");
    if (!f.gender) return toast("اختر الفئة", "error");
    if (!(Number(f.price) > 0)) return toast("أدخل سعر الساعة", "error");
    setSaving(true);
    try {
      await api(c ? `/manage/venue/courts/${c.id}` : "/manage/venue/courts", { method: c ? "PUT" : "POST", body: { name: f.name.trim(), sport: f.sport, gender: f.gender, price_per_hour: Number(f.price), size_label: f.size.trim(), capacity: f.capacity ? parseInt(f.capacity, 10) : null, active: f.active } });
      toast(c ? "تم حفظ الملعب" : "تمت إضافة الملعب");
      onDone();
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setSaving(false);
    }
  };
  const remove = async () => {
    try {
      await api(`/manage/venue/courts/${c!.id}`, { method: "DELETE" });
      toast("تم حذف الملعب", "info");
      onDone();
    } catch (e: any) {
      toast(e.message, "error");
    }
  };
  const genders: Court["gender"][] = policy === "open" ? ["open", "men", "women"] : ["men", "women"];
  return (
    <View style={{ gap: 10 }}>
      <Input testID={`court-form-name-${id}`} label="اسم الملعب" placeholder={trAuto("مثال: ملعب خماسي 1")} value={f.name} onChangeText={(v) => setF({ ...f, name: v })} />
      <Txt weight="semi" size={13} color={colors.onSurfaceSecondary}>
        الرياضة
      </Txt>
      <View style={{ flexDirection: L.ROW, flexWrap: "wrap", gap: 8 }}>
        {venue.sports.map((k) => {
          const g = games?.find((x) => x.key === k);
          return <Chip key={k} tall testID={`court-form-sport-${id}-${k}`} label={g?.name ?? k} icon={g?.icon as IconName} selected={f.sport === k} onPress={() => setF({ ...f, sport: k, gender: "" })} />;
        })}
      </View>
      <Txt weight="semi" size={13} color={colors.onSurfaceSecondary}>
        الفئة {policy === "separate" ? "(هذه الرياضة تتطلب فصلاً حسب الجنس)" : ""}
      </Txt>
      <View style={{ flexDirection: L.ROW, gap: 8 }}>
        {genders.map((g) => (
          <Chip key={g} tall testID={`court-form-gender-${id}-${g}`} label={g === "open" ? "مفتوح للجميع" : `${AUDIENCE_LABEL[g]} فقط`} selected={f.gender === g} onPress={() => setF({ ...f, gender: g })} />
        ))}
      </View>
      <Txt weight="semi" size={13} color={colors.onSurfaceSecondary}>
        الحجم / السعة (للعلم فقط)
      </Txt>
      <View style={{ flexDirection: L.ROW, flexWrap: "wrap", gap: 8 }}>
        {SIZES.map((z) => (
          <Chip key={z} tall testID={`court-form-size-${id}-${z}`} label={z} selected={f.size === z} onPress={() => setF({ ...f, size: f.size === z ? "" : z })} />
        ))}
      </View>
      <View style={{ flexDirection: L.ROW, gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Input testID={`court-form-size-${id}`} label="الحجم (أو اكتب)" placeholder={trAuto("مثال: خماسي")} value={f.size} onChangeText={(v) => setF({ ...f, size: v })} />
        </View>
        <View style={{ flex: 1 }}>
          <Input testID={`court-form-capacity-${id}`} label="عدد اللاعبين المقترح" keyboardType="number-pad" value={f.capacity} onChangeText={(v) => setF({ ...f, capacity: v })} />
        </View>
      </View>
      <Input testID={`court-form-price-${id}`} label="سعر الساعة (ر.س)" keyboardType="decimal-pad" value={f.price} onChangeText={(v) => setF({ ...f, price: v })} />
      <View style={{ flexDirection: L.ROW, alignItems: "center", justifyContent: "space-between" }}>
        <Txt size={14}>متاح للحجز</Txt>
        <Switch testID={`court-form-active-${id}`} value={f.active} onValueChange={(v) => setF({ ...f, active: v })} trackColor={{ true: colors.brandPrimary, false: colors.surfaceTertiary }} thumbColor={colors.brand} />
      </View>
      <View style={{ flexDirection: L.ROW, gap: 8 }}>
        <Button testID={`court-form-save-${id}`} title="حفظ" small icon="content-save-outline" style={{ flex: 1 }} loading={saving} onPress={save} />
        {c && <Button testID={`court-form-delete-${id}`} title="حذف" small variant="danger" onPress={remove} />}
      </View>
    </View>
  );
}

export function CourtsManager({ venue }: { venue: Venue }) {
  const { colors } = useTheme();
  const s = useStyles();
  const qc = useQueryClient();
  const { data: games } = useGames();
  const [editing, setEditing] = useState<string | null>(null);
  const done = () => {
    setEditing(null);
    qc.invalidateQueries({ queryKey: ["manage-venue"] });
  };
  return (
    <View style={{ gap: 10 }}>
      {editing === "new" ? (
        <View style={s.card}>
          <CourtForm venue={venue} onDone={done} />
        </View>
      ) : (
        <Button testID="court-add" title="إضافة ملعب / مسار" icon="plus" onPress={() => setEditing("new")} />
      )}
      {venue.courts.map((c) => (
        <View key={c.id} style={s.card} testID={`manage-court-${c.id}`}>
          <Pressable onPress={() => setEditing(editing === c.id ? null : c.id)} style={{ flexDirection: L.ROW, alignItems: "center", gap: 10 }} testID={`manage-court-edit-${c.id}`}>
            <Icon name="soccer-field" size={22} color={c.active ? colors.brand : colors.muted} />
            <View style={{ flex: 1 }}>
              <Txt weight="bold" size={15}>
                {c.name}
              </Txt>
              <Txt size={12} color={colors.onSurfaceSecondary}>
                {games?.find((g) => g.key === c.sport)?.name ?? c.sport}
                {c.size_label ? ` • ${c.size_label}` : ""}
                {c.capacity ? ` • ${c.capacity} لاعب` : ""} • {sar(c.price_per_hour)}/ساعة
              </Txt>
            </View>
            <Badge label={AUDIENCE_LABEL[c.gender]} color={c.gender === "open" ? colors.success : colors.brand} />
            {!c.active && <Badge label="موقوف" color={colors.muted} />}
            <Icon name="pencil-outline" size={18} color={colors.brand} />
          </Pressable>
          {editing === c.id && <CourtForm venue={venue} c={c} onDone={done} />}
        </View>
      ))}
    </View>
  );
}

function PlanForm({ p, onDone }: { p?: Plan; onDone: () => void }) {
  const { colors } = useTheme();
  const toast = useToast();
  const [f, setF] = useState({
    title: p?.title ?? "",
    description: p?.description ?? "",
    dv: String(p?.duration_value ?? 1),
    unit: p?.duration_unit ?? ("months" as "days" | "months"),
    sessions: p?.sessions ? String(p.sessions) : "",
    price: p ? String(p.price) : "",
    max: p?.max_people ? String(p.max_people) : "",
    active: p?.active ?? true,
  });
  const [saving, setSaving] = useState(false);
  const id = p?.id ?? "new";
  const save = async () => {
    if (f.title.trim().length < 2) return toast("أدخل عنوان الباقة", "error");
    if (!(parseInt(f.dv, 10) >= 1)) return toast("أدخل المدة", "error");
    if (!(Number(f.price) > 0)) return toast("أدخل السعر", "error");
    setSaving(true);
    try {
      const body = {
        title: f.title.trim(), description: f.description.trim(), duration_value: parseInt(f.dv, 10), duration_unit: f.unit,
        sessions: f.sessions ? parseInt(f.sessions, 10) : null, price: Number(f.price), max_people: f.max ? parseInt(f.max, 10) : null, active: f.active,
      };
      await api(p ? `/manage/venue/plans/${p.id}` : "/manage/venue/plans", { method: p ? "PUT" : "POST", body });
      toast(p ? "تم حفظ الباقة" : "تمت إضافة الباقة");
      onDone();
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setSaving(false);
    }
  };
  const remove = async () => {
    try {
      await api(`/manage/venue/plans/${p!.id}`, { method: "DELETE" });
      toast("تم حذف الباقة", "info");
      onDone();
    } catch (e: any) {
      toast(e.message, "error");
    }
  };
  return (
    <View style={{ gap: 10 }}>
      <Input testID={`plan-form-title-${id}`} label="عنوان الباقة" value={f.title} onChangeText={(v) => setF({ ...f, title: v })} />
      <Input testID={`plan-form-description-${id}`} label="الوصف" multiline value={f.description} onChangeText={(v) => setF({ ...f, description: v })} />
      <View style={{ flexDirection: L.ROW, gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Input testID={`plan-form-duration-${id}`} label="المدة" keyboardType="number-pad" value={f.dv} onChangeText={(v) => setF({ ...f, dv: v })} />
        </View>
        <View style={{ flex: 1 }}>
          <Input testID={`plan-form-price-${id}`} label="السعر (ر.س)" keyboardType="decimal-pad" value={f.price} onChangeText={(v) => setF({ ...f, price: v })} />
        </View>
      </View>
      <Segmented testID={`plan-form-unit-${id}`} value={f.unit} onChange={(v) => setF({ ...f, unit: v })} options={[{ key: "months", label: "أشهر" }, { key: "days", label: "أيام" }]} />
      <View style={{ flexDirection: L.ROW, gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Input testID={`plan-form-sessions-${id}`} label="عدد الحصص (فارغ = غير محدود)" keyboardType="number-pad" value={f.sessions} onChangeText={(v) => setF({ ...f, sessions: v })} />
        </View>
        <View style={{ flex: 1 }}>
          <Input testID={`plan-form-max-${id}`} label="أقصى عدد أشخاص (اختياري)" keyboardType="number-pad" value={f.max} onChangeText={(v) => setF({ ...f, max: v })} />
        </View>
      </View>
      <View style={{ flexDirection: L.ROW, alignItems: "center", justifyContent: "space-between" }}>
        <Txt size={14}>ظاهرة للاعبين</Txt>
        <Switch testID={`plan-form-active-${id}`} value={f.active} onValueChange={(v) => setF({ ...f, active: v })} trackColor={{ true: colors.brandPrimary, false: colors.surfaceTertiary }} thumbColor={colors.brand} />
      </View>
      <View style={{ flexDirection: L.ROW, gap: 8 }}>
        <Button testID={`plan-form-save-${id}`} title="حفظ" small icon="content-save-outline" style={{ flex: 1 }} loading={saving} onPress={save} />
        {p && <Button testID={`plan-form-delete-${id}`} title="حذف" small variant="danger" onPress={remove} />}
      </View>
    </View>
  );
}

export function PlansManager({ plans }: { plans: Plan[] }) {
  const { colors } = useTheme();
  const s = useStyles();
  const qc = useQueryClient();
  const [editing, setEditing] = useState<string | null>(null);
  const done = () => {
    setEditing(null);
    qc.invalidateQueries({ queryKey: ["manage-venue"] });
  };
  return (
    <View style={{ gap: 10 }}>
      <Txt size={12} color={colors.muted}>
        أنشئ باقاتك بحرية. يمكن للاعب الاشتراك مباشرة أو إرسال عرض تفاوض.
      </Txt>
      {editing === "new" ? (
        <View style={s.card}>
          <PlanForm onDone={done} />
        </View>
      ) : (
        <Button testID="plan-add" title="إضافة باقة" icon="plus" onPress={() => setEditing("new")} />
      )}
      {plans.map((p) => (
        <View key={p.id} style={s.card} testID={`manage-plan-${p.id}`}>
          <Pressable onPress={() => setEditing(editing === p.id ? null : p.id)} style={{ flexDirection: L.ROW, alignItems: "center", gap: 10 }} testID={`manage-plan-edit-${p.id}`}>
            <View style={{ flex: 1 }}>
              <Txt weight="bold" size={15}>
                {p.title}
              </Txt>
              <Txt size={12} color={colors.onSurfaceSecondary}>
                {sar(p.price)} • {durationLabel(p.duration_value, p.duration_unit)} • {p.sessions ? `${p.sessions} حصة` : "غير محدود"}
                {p.max_people ? ` • حتى ${p.max_people}` : ""}
              </Txt>
            </View>
            {!p.active && <Badge label="مخفية" color={colors.muted} />}
            <Icon name="pencil-outline" size={18} color={colors.brand} />
          </Pressable>
          {editing === p.id && <PlanForm p={p} onDone={done} />}
        </View>
      ))}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  card: { gap: 10, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: c.border, backgroundColor: c.surfaceSecondary },
}));
