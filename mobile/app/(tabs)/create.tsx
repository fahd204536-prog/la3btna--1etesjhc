import { useQueryClient } from "@tanstack/react-query";
import { trAuto } from "@/src/i18n";
import dayjs from "dayjs";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Pressable, Switch, TextInput, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

import { Activity, api, Venue } from "@/src/api";
import { GameCard } from "@/src/components/GameCard";
import { PinPaste, SmartMap } from "@/src/components/MapTools";
import { SelectField } from "@/src/components/SelectField";
import { RIYADH, useGames, useRegions } from "@/src/hooks";
import { LEVELS } from "@/src/levels";
import { makeStyles, useTheme } from "@/src/theme";
import { useToast } from "@/src/toast";
import { Button, Chip, FONT, HScroll, Icon, ScreenBackground, ScreenHeader, Segmented, Txt, L } from "@/src/ui";

const DAYS = Array.from({ length: 21 }, (_, i) => dayjs().startOf("day").add(i, "day"));
// Activity times are Saudi local time (UTC+3) regardless of the device timezone.
const ksaTime = (day: dayjs.Dayjs, t: { h: number; m: number }) => dayjs(`${day.format("YYYY-MM-DD")}T${String(t.h).padStart(2, "0")}:${String(t.m).padStart(2, "0")}:00+03:00`);
const TIMES = Array.from({ length: 36 }, (_, i) => ({ h: 6 + Math.floor(i / 2), m: (i % 2) * 30 })).filter((t) => t.h < 24);

const initial = {
  game: "",
  title: "",
  description: "",
  mode: "in_person" as "in_person" | "remote",
  region: "",
  city: "",
  district: "",
  platform: "",
  pin: null as { lat: number; lng: number } | null,
  day: 0,
  time: -1,
  max: 4,
  unlimited: false,
  min_level: "",
  age_min: "",
  age_max: "",
  audience: "" as "" | "men" | "women",
};

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: 10 }}>
      <Txt weight="bold" size={16}>
        {title}
      </Txt>
      {children}
    </View>
  );
}

export default function Create() {
  const { colors } = useTheme();
  const s = useStyles();
  const toast = useToast();
  const qc = useQueryClient();
  const { data: games, refetch: refetchGames } = useGames();
  useFocusEffect(
    useCallback(() => {
      refetchGames();
    }, [refetchGames]),
  );
  const { data: regions } = useRegions();
  const [f, setF] = useState(initial);
  // Prefill from a venue booking ("أنشئ نشاطاً لهذا الحجز")
  const params = useLocalSearchParams<{ edit?: string; venue_id?: string; booking_id?: string; sport?: string; date?: string; start?: string; audience?: string; title?: string; max?: string }>();
  useEffect(() => {
    if (!params.venue_id) return;
    api<Venue>(`/venues/${params.venue_id}`)
      .then((v) => {
        // booking date/hour are Saudi local time; keep them as-is regardless of device timezone
        const day = Math.max(0, Math.min(DAYS.length - 1, dayjs(params.date).startOf("day").diff(dayjs().startOf("day"), "day")));
        const time = TIMES.findIndex((t) => t.h === parseInt(params.start ?? "", 10) && t.m === 0);
        const max = parseInt(params.max ?? "", 10);
        setF({
          ...initial,
          game: params.sport ?? "",
          title: (params.title ?? "").slice(0, 80),
          description: `حجز مؤكد في ${v.name}`,
          region: v.region,
          city: v.city,
          district: v.district,
          pin: { lat: v.lat, lng: v.lng },
          day,
          time,
          max: max >= 2 ? Math.min(100, max) : initial.max,
          audience: params.audience === "men" || params.audience === "women" ? params.audience : "",
        });
        setErrors({});
        toast("تم تعبئة بيانات الحجز — عدّل ما تريد", "info");
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.venue_id, params.date, params.start]);
  // Organizer edit mode: /(tabs)/create?edit=<activity id>
  const [editing, setEditing] = useState<Activity | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [timeTouched, setTimeTouched] = useState(false); // edit: keep the original starts_at unless day/time changed
  useEffect(() => {
    if (!params.edit) return setEditing(null);
    api<Activity>(`/activities/${params.edit}`)
      .then((a) => {
        const w = new Date(new Date(a.starts_at).getTime() + 3 * 3600e3); // KSA wall time
        const k = { hour: () => w.getUTCHours(), minute: () => w.getUTCMinutes() };
        const day = Math.max(0, dayjs(w.toISOString().slice(0, 10)).diff(dayjs().startOf("day"), "day"));
        setEditing(a);
        setTimeTouched(false);
        setF({
          ...initial,
          game: a.game_key,
          title: a.title,
          description: a.description ?? "",
          mode: a.mode,
          region: a.region ?? "",
          city: a.city ?? "",
          district: a.district ?? "",
          platform: a.platform ?? "",
          pin: a.lat != null && a.lng != null ? { lat: a.lat, lng: a.lng } : null,
          day: Math.min(DAYS.length - 1, day),
          time: TIMES.findIndex((t) => t.h === k.hour() && t.m === k.minute()),
          max: a.unlimited ? Math.max(4, a.participants_count) : a.max_participants,
          unlimited: !!a.unlimited,
          min_level: a.min_level ?? "",
          age_min: a.age_min ? String(a.age_min) : "",
          age_max: a.age_max ? String(a.age_max) : "",
          audience: a.audience === "open" ? "" : a.audience,
        });
        setErrors({});
      })
      .catch((e) => toast(e.message, "error"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.edit]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof typeof initial>(k: K, v: (typeof initial)[K]) => {
    setF((p) => ({ ...p, [k]: v }));
    if (k === "day" || k === "time") setTimeTouched(true);
    const ek = k === "day" ? "time" : k === "game" || k === "title" || k === "pin" || k === "platform" || k === "time" || k === "audience" ? k : null;
    if (ek && errors[ek]) setErrors(({ [ek]: _, ...rest }) => rest);
  };

  const region = regions?.find((r) => r.name === f.region);
  const city = region?.cities.find((c) => c.name === f.city);
  const mapCenter = useMemo(() => f.pin ?? (city ? { lat: city.lat, lng: city.lng } : RIYADH), [city, f.pin]);

  const selGame = games?.find((g) => g.key === f.game);
  const separate = selGame?.gender_policy === "separate";

  const validate = () => {
    const e: Record<string, string> = {};
    if (!f.game) e.game = "اختر اللعبة";
    if (separate && !f.audience) e.audience = "اختر الفئة: رجال فقط أو نساء فقط";
    if (f.title.trim().length < 3) e.title = "العنوان 3 أحرف على الأقل";
    if (f.mode === "in_person") {
      if (!f.region) e.region = "اختر المنطقة";
      if (!f.city) e.city = "اختر المحافظة / المدينة";
      if (!f.pin) e.pin = "اضغط على الخريطة لتحديد موقع الملعب";
    } else if (!f.platform.trim()) e.platform = "اكتب المنصة أو طريقة التواصل";
    if (Number(f.age_min) && Number(f.age_max) && Number(f.age_min) > Number(f.age_max)) e.age = "الحد الأدنى للعمر أكبر من الأعلى";
    if ((f.age_min && Number(f.age_min) < 5) || (f.age_max && Number(f.age_max) < 5)) e.age = "العمر 5 سنوات على الأقل";
    if (editing && !timeTouched) {
      /* original time kept */
    } else if (f.time < 0) e.time = "اختر الوقت";
    else {
      const t = TIMES[f.time];
      if (ksaTime(DAYS[f.day], t).isBefore(dayjs())) e.time = "الوقت المختار مضى";
    }
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const submit = async () => {
    if (!validate()) return toast("أكمل الحقول المطلوبة", "error");
    const t = TIMES[f.time];
    setSaving(true);
    if (editing) {
      try {
        const res = await api<Activity & { changes: string[] }>(`/activities/${editing.id}`, {
          method: "PUT",
          body: {
            title: f.title.trim(),
            description: f.description.trim(),
            ...(timeTouched ? { starts_at: ksaTime(DAYS[f.day], t).toISOString() } : {}),
            ...(f.mode === "in_person" ? { region: f.region, city: f.city, district: f.district.trim(), lat: f.pin?.lat, lng: f.pin?.lng } : { platform: f.platform.trim() }),
            unlimited: f.unlimited,
            min_level: f.min_level,
            age_min: Number(f.age_min) || 0,
            age_max: Number(f.age_max) || 0,
            ...(f.unlimited ? {} : { max_participants: f.max }),
            ...(separate && editing.participants_count <= 1 ? { audience: f.audience } : {}),
          },
        });
        toast(res.changes.length ? "تم حفظ التعديل وإشعار المشاركين" : "تم الحفظ");
        qc.invalidateQueries();
        exitEdit(editing.id);
      } catch (e: any) {
        toast(e.message, "error");
      } finally {
        setSaving(false);
      }
      return;
    }
    try {
      const a = await api<Activity>("/activities", {
        method: "POST",
        body: {
          game_key: f.game,
          title: f.title.trim(),
          description: f.description.trim(),
          mode: f.mode,
          region: f.region,
          city: f.city,
          district: f.district.trim(),
          lat: f.pin?.lat ?? null,
          lng: f.pin?.lng ?? null,
          platform: f.platform.trim(),
          starts_at: ksaTime(DAYS[f.day], t).toISOString(),
          max_participants: f.max,
          unlimited: f.unlimited,
          min_level: f.min_level || null,
          age_min: Number(f.age_min) || null,
          age_max: Number(f.age_max) || null,
          audience: separate ? f.audience : null,
          booking_id: params.booking_id || null,
        },
      });
      qc.invalidateQueries({ queryKey: ["activities"] });
      qc.invalidateQueries({ queryKey: ["my-activities"] });
      toast("تم إنشاء الفعالية بنجاح");
      setF(initial);
      setErrors({});
      if (params.venue_id) router.setParams({ venue_id: "", booking_id: "" });
      router.push(`/activity/${a.id}`);
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setSaving(false);
    }
  };

  const exitEdit = (id: string) => {
    setF(initial);
    setEditing(null);
    setCancelReason("");
    router.setParams({ edit: "" });
    router.push(`/activity/${id}`);
  };
  const cancelActivity = async () => {
    if (!editing) return;
    setSaving(true);
    try {
      const r = await api<{ note: string | null }>(`/activities/${editing.id}/cancel`, { method: "POST", body: { reason: cancelReason.trim() } });
      toast(r.note ?? "تم إلغاء النشاط وإشعار الجميع", r.note ? "info" : "success");
      qc.invalidateQueries();
      exitEdit(editing.id);
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setSaving(false);
    }
  };

  const Err = ({ k }: { k: string }) =>
    errors[k] ? (
      <Txt size={12} color={colors.error} testID={`create-error-${k}`}>
        {errors[k]}
      </Txt>
    ) : null;

  return (
    <View style={s.root}>
      <ScreenBackground variant="silk" />
      <ScreenHeader
        title={editing ? "تعديل النشاط" : "إنشاء فعالية"}
        subtitle={editing ? editing.title : "اجمع فريقك وحدد الموعد"}
        onBack={editing ? () => exitEdit(editing.id) : undefined}
      />
      <KeyboardAwareScrollView bottomOffset={24} keyboardShouldPersistTaps="handled" contentContainerStyle={s.content}>
        {!editing && (
        <Section title="اللعبة">
          <View style={s.gameGrid}>
            {(games ?? []).map((g) => (
              <GameCard key={g.key} testID={`create-game-${g.key}`} game={g} selected={f.game === g.key} onPress={() => set("game", g.key)} width="31.5%" height={104} />
            ))}
          </View>
          <Err k="game" />
        </Section>
        )}

        {selGame && (
          <Section title="الفئة">
            {separate ? (
              <>
                <Segmented
                  testID="create-audience"
                  value={f.audience}
                  onChange={(v) => (editing && editing.participants_count > 1 ? toast("لا يمكن تغيير الفئة بعد قبول مشاركين", "error") : set("audience", v))}
                  options={[
                    { key: "men", label: "رجال فقط" },
                    { key: "women", label: "نساء فقط" },
                  ]}
                />
                <Err k="audience" />
              </>
            ) : (
              <View style={{ flexDirection: L.ROW, alignItems: "center", gap: 8 }} testID="create-audience-open">
                <Icon name="account-multiple" size={20} color={colors.success} />
                <Txt weight="semi" size={14} color={colors.success}>
                  مفتوح للجميع — هذه اللعبة لا تتطلب فصلاً حسب الجنس
                </Txt>
              </View>
            )}
          </Section>
        )}

        <Section title="التفاصيل">
          <TextInput
            testID="create-title-input"
            placeholder={trAuto("عنوان الفعالية (مثال: خماسي مسائي)")}
            placeholderTextColor={colors.muted}
            value={f.title}
            onChangeText={(v) => set("title", v)}
            style={s.input}
            maxLength={80}
          />
          <Err k="title" />
          <TextInput
            testID="create-description-input"
            placeholder={trAuto("وصف (اختياري): المستوى، التكلفة، ملاحظات...")}
            placeholderTextColor={colors.muted}
            value={f.description}
            onChangeText={(v) => set("description", v)}
            style={[s.input, { height: 96, paddingTop: 12, textAlignVertical: "top" }]}
            multiline
            maxLength={500}
          />
        </Section>

        {!editing && (
        <Section title="نوع الفعالية">
          <Segmented
            testID="create-mode"
            value={f.mode}
            onChange={(v) => set("mode", v)}
            options={[
              { key: "in_person", label: "حضوري" },
              { key: "remote", label: "عن بُعد" },
            ]}
          />
        </Section>
        )}

        {f.mode === "in_person" ? (
          <Section title="الموقع">
            <SelectField
              testID="create-region-select"
              label="المنطقة"
              placeholder={trAuto("اختر المنطقة")}
              value={f.region}
              options={(regions ?? []).map((r) => ({ value: r.name, label: r.name }))}
              onChange={(v) => {
                setF((p) => ({ ...p, region: v, city: "", district: "", pin: null }));
                setErrors(({ region: _r, ...rest }) => rest);
              }}
            />
            <Err k="region" />
            <SelectField
              testID="create-city-select"
              label="المحافظة / المدينة"
              placeholder={region ? "اختر المحافظة" : "اختر المنطقة أولاً"}
              disabled={!region}
              value={f.city}
              options={(region?.cities ?? []).map((c) => ({ value: c.name, label: c.name }))}
              onChange={(v) => {
                setF((p) => ({ ...p, city: v, district: "", pin: null }));
                setErrors(({ city: _c, ...rest }) => rest);
              }}
            />
            <Err k="city" />
            {city && city.districts.length > 0 ? (
              <SelectField
                testID="create-district-select"
                label="الحي"
                placeholder={trAuto("اختر الحي")}
                value={f.district}
                options={city.districts.map((d) => ({ value: d, label: d }))}
                onChange={(v) => set("district", v)}
              />
            ) : (
              <View style={{ gap: 6 }}>
                <Txt weight="semi" size={13} color={colors.onSurfaceSecondary}>
                  الحي
                </Txt>
                <TextInput
                  testID="create-district-input"
                  placeholder={trAuto("اسم الحي (اختياري)")}
                  placeholderTextColor={colors.muted}
                  value={f.district}
                  onChangeText={(v) => set("district", v)}
                  style={s.input}
                />
              </View>
            )}
            <View style={{ gap: 6 }}>
              <View style={{ flexDirection: L.ROW, alignItems: "center", gap: 6 }}>
                <Icon name="map-marker-radius" size={18} color={colors.brand} />
                <Txt weight="semi" size={13} color={colors.onSurfaceSecondary}>
                  {f.pin ? "تم تحديد الموقع — اضغط لتغييره" : "اضغط على الخريطة لتحديد موقع الملعب"}
                </Txt>
              </View>
              <SmartMap
                testID="create-map-picker"
                style={s.map}
                center={mapCenter}
                zoom={f.pin ? 15 : city ? 12 : 10}
                picker
                picked={f.pin}
                onPick={(p) => set("pin", p)}
              />
              <PinPaste testID="create-pin-paste" onPin={(p) => set("pin", p)} />
              {f.pin && (
                <Txt size={11} color={colors.muted} testID="create-pin-coords" style={{ writingDirection: "ltr" }}>
                  {f.pin.lat.toFixed(5)}, {f.pin.lng.toFixed(5)}
                </Txt>
              )}
              <Err k="pin" />
            </View>
          </Section>
        ) : (
          <Section title="المنصة">
            <TextInput
              testID="create-platform-input"
              placeholder={trAuto("مثال: PlayStation Network، Discord، رابط الغرفة...")}
              placeholderTextColor={colors.muted}
              value={f.platform}
              onChangeText={(v) => set("platform", v)}
              style={s.input}
            />
            <Err k="platform" />
          </Section>
        )}

        <Section title="التاريخ والوقت">
          <HScroll contentContainerStyle={s.hRow}>
            {DAYS.map((d, i) => {
              const active = f.day === i;
              return (
                <Pressable key={i} testID={`create-day-${i}`} onPress={() => set("day", i)} style={[s.dayTile, active && s.tileActive]}>
                  <Txt size={11} color={active ? colors.brand : colors.onSurfaceSecondary} style={{ textAlign: "center" }}>
                    {i === 0 ? "اليوم" : i === 1 ? "غداً" : d.format("dddd")}
                  </Txt>
                  <Txt weight="bold" size={18} color={active ? colors.brand : colors.onSurface} style={{ textAlign: "center" }}>
                    {d.format("D")}
                  </Txt>
                  <Txt size={10} color={colors.muted} style={{ textAlign: "center" }}>
                    {d.format("MMM")}
                  </Txt>
                </Pressable>
              );
            })}
          </HScroll>
          <HScroll contentContainerStyle={s.hRow}>
            {TIMES.map((t, i) => (
              <Chip key={i} testID={`create-time-${i}`} label={dayjs().hour(t.h).minute(t.m).format("h:mm A")} selected={f.time === i} onPress={() => set("time", i)} tall />
            ))}
          </HScroll>
          <Err k="time" />
        </Section>

        <Section title="المستوى المطلوب">
          <HScroll contentContainerStyle={{ gap: 8 }}>
            <Chip testID="create-level-open" label="مفتوح للجميع" selected={!f.min_level} onPress={() => set("min_level", "")} />
            {LEVELS.map((l) => (
              <Chip key={l.key} testID={`create-level-${l.key}`} label={`${l.label} فأعلى`} selected={f.min_level === l.key} onPress={() => set("min_level", l.key)} />
            ))}
          </HScroll>
        </Section>

        <Section title="الفئة العمرية (اختياري)">
          <View style={{ flexDirection: L.ROW, gap: 8, alignItems: "center" }}>
            <TextInput testID="create-age-min" placeholder={trAuto("من عمر")} placeholderTextColor={colors.muted} keyboardType="number-pad" value={f.age_min} onChangeText={(v) => set("age_min", v.replace(/\D/g, "").slice(0, 2))} style={[s.input, { flex: 1 }]} />
            <Txt color={colors.muted}>—</Txt>
            <TextInput testID="create-age-max" placeholder={trAuto("إلى عمر")} placeholderTextColor={colors.muted} keyboardType="number-pad" value={f.age_max} onChangeText={(v) => set("age_max", v.replace(/\D/g, "").slice(0, 2))} style={[s.input, { flex: 1 }]} />
          </View>
          <Txt size={12} color={colors.muted}>اتركها فارغة لتكون مفتوحة. مثال: 18–30، أو «إلى 15» لتحت 16. لا يُمنع أحد تلقائياً — يظهر لك تنبيه مع الطلب.</Txt>
          <Err k="age" />
        </Section>

        <Section title="عدد اللاعبين (يشمل المنظم)">
          {selGame?.allow_unlimited && (
            <View style={{ flexDirection: L.ROW, alignItems: "center", gap: 8 }}>
              <Txt weight="semi" style={{ flex: 1 }}>عدد مفتوح بلا حد</Txt>
              <Switch testID="create-unlimited" value={f.unlimited} onValueChange={(v) => set("unlimited", v)} trackColor={{ true: colors.brandPrimary, false: colors.surfaceTertiary }} thumbColor={colors.brand} />
            </View>
          )}
          {!(f.unlimited && selGame?.allow_unlimited) && (
          <View style={s.stepper}>
            <Pressable testID="create-max-decrease" onPress={() => set("max", Math.max(2, f.max - 1))} style={s.stepBtn}>
              <Icon name="minus" size={22} color={colors.onSurface} />
            </Pressable>
            <Txt weight="bold" size={28} testID="create-max-value" style={{ minWidth: 60, textAlign: "center" }}>
              {f.max}
            </Txt>
            <Pressable testID="create-max-increase" onPress={() => set("max", Math.min(100, f.max + 1))} style={s.stepBtn}>
              <Icon name="plus" size={22} color={colors.onSurface} />
            </Pressable>
          </View>
          )}
          {editing && !f.unlimited && f.max < editing.participants_count && (
            <Txt size={12} color={colors.error}>لا يمكن أن يقل العدد عن المقبولين حالياً ({editing.participants_count})</Txt>
          )}
        </Section>

        <Button
          testID="create-submit-button"
          title={editing ? "حفظ التعديل" : "نشر الفعالية"}
          icon={editing ? "content-save-outline" : "rocket-launch-outline"}
          loading={saving}
          disabled={!!editing && !f.unlimited && f.max < editing.participants_count}
          onPress={submit}
          style={{ marginTop: 8 }}
        />
        {editing && (
          <Section title="إلغاء النشاط">
            <TextInput
              testID="cancel-reason-input"
              placeholder={trAuto("سبب الإلغاء (يصل لكل المشاركين)")}
              placeholderTextColor={colors.muted}
              value={cancelReason}
              onChangeText={setCancelReason}
              style={s.input}
              maxLength={300}
            />
            {editing.booking_id ? (
              <Txt size={12} color={colors.warning} testID="cancel-booking-note">
                سيتم إرجاع رسوم الجدية للمشاركين، أما حجز الملعب فيبقى قائماً — ألغِه من «حجوزاتي» إذا لم تعد بحاجة إليه.
              </Txt>
            ) : null}
            <Button testID="cancel-activity-button" title="إلغاء النشاط" variant="danger" icon="cancel" disabled={cancelReason.trim().length < 3} loading={saving} onPress={cancelActivity} />
          </Section>
        )}
      </KeyboardAwareScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  content: { padding: 16, gap: 24, paddingBottom: 32 },
  gameGrid: { flexDirection: L.ROW, flexWrap: "wrap", gap: 8 },
  gameTile: {
    width: "31.5%",
    minHeight: 104,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.surfaceSecondary,
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    padding: 8,
  },
  input: {
    minHeight: 52,
    borderRadius: 12,
    backgroundColor: c.surfaceTertiary,
    borderWidth: 1,
    borderColor: c.border,
    paddingHorizontal: 14,
    color: c.onSurface,
    fontFamily: FONT.regular,
    fontSize: 15,
    textAlign: L.ALIGN,
  },
  map: { height: 260, borderRadius: 12, borderWidth: 1, borderColor: c.border },
  hRow: { gap: 8, flexDirection: L.ROW, paddingVertical: 2 },
  dayTile: {
    width: 64,
    height: 76,
    flexShrink: 0,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.surfaceSecondary,
    alignItems: "center",
    justifyContent: "center",
  },
  tileActive: { borderColor: c.brandPrimary, backgroundColor: c.brandTertiary },
  stepper: {
    flexDirection: L.ROW,
    alignItems: "center",
    justifyContent: "center",
    gap: 24,
    backgroundColor: c.surfaceSecondary,
    borderRadius: 12,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: c.border,
  },
  stepBtn: { width: 48, height: 48, borderRadius: 12, backgroundColor: c.surfaceTertiary, alignItems: "center", justifyContent: "center" },
}));
