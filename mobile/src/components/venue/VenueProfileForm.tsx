import { useQuery, useQueryClient } from "@tanstack/react-query";
import { trAuto } from "@/src/i18n";
import { Image } from "expo-image";
import { useMemo, useState } from "react";
import { Linking, Pressable, Switch, View } from "react-native";

import { api, DayHours, fileUrl, Venue } from "@/src/api";
import { PinPaste, SmartMap } from "@/src/components/MapTools";
import { SelectField } from "@/src/components/SelectField";
import { RIYADH, useGames, useRegions } from "@/src/hooks";
import { usePickImage } from "@/src/pickImage";
import { makeStyles, useTheme } from "@/src/theme";
import { useToast } from "@/src/toast";
import { Button, Chip, Icon, IconName, Input, Txt, L } from "@/src/ui";

// keys are Python weekdays (0 = Monday); shown starting Sunday
export const DAY_NAMES: Record<string, string> = { "6": "الأحد", "0": "الاثنين", "1": "الثلاثاء", "2": "الأربعاء", "3": "الخميس", "4": "الجمعة", "5": "السبت" };
const DAY_ORDER = ["6", "0", "1", "2", "3", "4", "5"];
const HOURS = Array.from({ length: 25 }, (_, h) => ({ value: String(h), label: h === 24 ? "12 منتصف الليل" : h === 0 ? "12 ص" : h < 12 ? `${h} ص` : h === 12 ? "12 م" : `${h - 12} م` }));
const defaultHours = (): Record<string, DayHours> => Object.fromEntries(DAY_ORDER.map((d) => [d, { open: 16, close: 24, closed: false }]));

export function VenueProfileForm({ venue, defaults, onSaved }: { venue: Venue | null; defaults: { company_name: string; city: string }; onSaved: () => void }) {
  const { colors } = useTheme();
  const s = useStyles();
  const toast = useToast();
  const qc = useQueryClient();
  const { data: games } = useGames();
  const { data: regions } = useRegions();
  const meta = useQuery({ queryKey: ["venues-meta"], queryFn: () => api<{ amenities: string[] }>("/venues/meta"), staleTime: Infinity });
  const { pick, uploading, blocked } = usePickImage();
  const [f, setF] = useState(() => ({
    name: venue?.name ?? defaults.company_name,
    description: venue?.description ?? "",
    cover: venue?.cover ?? "",
    photos: venue?.photos ?? [],
    sports: venue?.sports ?? [],
    region: venue?.region ?? "",
    city: venue?.city ?? "",
    district: venue?.district ?? "",
    pin: venue ? { lat: venue.lat, lng: venue.lng } : (null as { lat: number; lng: number } | null),
    amenities: venue?.amenities ?? [],
    hours: venue?.hours ?? defaultHours(),
    blocked: venue?.blocked_dates ?? [],
    active: venue?.active ?? true,
  }));
  const [newDate, setNewDate] = useState("");
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }));
  const toggle = (k: "sports" | "amenities", v: string) => set(k, f[k].includes(v) ? f[k].filter((x) => x !== v) : [...f[k], v]);
  const region = regions?.find((r) => r.name === f.region);
  const city = region?.cities.find((c) => c.name === f.city);
  const center = useMemo(() => f.pin ?? (city ? { lat: city.lat, lng: city.lng } : RIYADH), [f.pin, city]);
  const setDay = (d: string, patch: Partial<DayHours>) => set("hours", { ...f.hours, [d]: { ...f.hours[d], ...patch } });

  const save = async () => {
    if (f.name.trim().length < 2) return toast("أدخل اسم الملعب", "error");
    if (!f.sports.length) return toast("اختر رياضة واحدة على الأقل", "error");
    if (!f.region || !f.city) return toast("اختر المنطقة والمحافظة", "error");
    if (!f.pin) return toast("حدد موقع الملعب على الخريطة", "error");
    setSaving(true);
    try {
      await api("/manage/venue", {
        method: "PUT",
        body: {
          name: f.name.trim(), description: f.description.trim(), cover: f.cover, photos: f.photos, sports: f.sports, region: f.region, city: f.city,
          district: f.district.trim(), lat: f.pin.lat, lng: f.pin.lng, amenities: f.amenities, hours: f.hours, blocked_dates: f.blocked, active: f.active,
        },
      });
      qc.invalidateQueries({ queryKey: ["venues"] });
      toast("تم حفظ ملف الملعب");
      onSaved();
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={{ gap: 14 }}>
      <Pressable testID="venue-form-cover" onPress={async () => { const p = await pick([16, 9]); if (p) set("cover", p); }} style={s.cover}>
        {f.cover ? <Image source={{ uri: fileUrl(f.cover) }} style={{ width: "100%", height: "100%" }} contentFit="cover" /> : <Txt color={colors.brand}>{uploading ? "جارٍ الرفع..." : "اختر صورة الغلاف"}</Txt>}
      </Pressable>
      <Txt weight="semi" size={13} color={colors.onSurfaceSecondary}>
        صور إضافية (حتى 8)
      </Txt>
      <View style={{ flexDirection: L.ROW, flexWrap: "wrap", gap: 8 }}>
        {f.photos.map((p, i) => (
          <View key={p + i} style={s.thumb}>
            <Image source={{ uri: fileUrl(p) }} style={{ width: "100%", height: "100%" }} contentFit="cover" />
            <Pressable testID={`venue-form-photo-remove-${i}`} onPress={() => set("photos", f.photos.filter((_, j) => j !== i))} style={s.remove} hitSlop={6}>
              <Icon name="close" size={14} color={colors.onSurface} />
            </Pressable>
          </View>
        ))}
        {f.photos.length < 8 && (
          <Pressable testID="venue-form-add-photo" onPress={async () => { const p = await pick([4, 3]); if (p) set("photos", [...f.photos, p]); }} style={[s.thumb, s.add]}>
            <Icon name="camera-plus-outline" size={26} color={colors.brand} />
          </Pressable>
        )}
      </View>
      {blocked && <Button testID="venue-form-open-settings" title="فتح الإعدادات لإذن الصور" small variant="secondary" onPress={() => Linking.openSettings()} />}

      <Input testID="venue-form-name" label="اسم الملعب" value={f.name} onChangeText={(v) => set("name", v)} />
      <Input testID="venue-form-description" label="الوصف" multiline value={f.description} onChangeText={(v) => set("description", v)} />

      <Txt weight="semi" size={13} color={colors.onSurfaceSecondary}>
        الرياضات المتاحة
      </Txt>
      <View style={{ flexDirection: L.ROW, flexWrap: "wrap", gap: 8 }}>
        {(games ?? []).map((g) => (
          <Chip key={g.key} tall testID={`venue-form-sport-${g.key}`} label={g.name} icon={g.icon as IconName} selected={f.sports.includes(g.key)} onPress={() => toggle("sports", g.key)} />
        ))}
      </View>

      <SelectField testID="venue-form-region" label="المنطقة" placeholder={trAuto("اختر المنطقة")} value={f.region} options={(regions ?? []).map((r) => ({ value: r.name, label: r.name }))} onChange={(v) => setF((p) => ({ ...p, region: v, city: "" }))} />
      <SelectField testID="venue-form-city" label="المحافظة / المدينة" placeholder={region ? "اختر المحافظة" : "اختر المنطقة أولاً"} disabled={!region} value={f.city} options={(region?.cities ?? []).map((c) => ({ value: c.name, label: c.name }))} onChange={(v) => set("city", v)} />
      <Input testID="venue-form-district" label="الحي" value={f.district} onChangeText={(v) => set("district", v)} />
      <Txt weight="semi" size={13} color={colors.onSurfaceSecondary}>
        {f.pin ? "تم تحديد الموقع — اضغط لتغييره" : "اضغط على الخريطة لتحديد موقع الملعب"}
      </Txt>
      <SmartMap testID="venue-form-map" style={s.map} center={center} zoom={f.pin ? 14 : city ? 12 : 10} picker picked={f.pin} onPick={(p) => set("pin", p)} />
      <PinPaste testID="venue-pin-paste" onPin={(p) => set("pin", p)} />

      <Txt weight="semi" size={13} color={colors.onSurfaceSecondary}>
        المرافق
      </Txt>
      <View style={{ flexDirection: L.ROW, flexWrap: "wrap", gap: 8 }}>
        {(meta.data?.amenities ?? []).map((a) => (
          <Chip key={a} tall testID={`venue-form-amenity-${a}`} label={a} selected={f.amenities.includes(a)} onPress={() => toggle("amenities", a)} />
        ))}
      </View>

      <Txt weight="bold" size={15} color={colors.brand}>
        ساعات العمل (حجز كل 60 دقيقة)
      </Txt>
      {DAY_ORDER.map((d) => {
        const h = f.hours[d];
        return (
          <View key={d} style={s.dayRow} testID={`venue-form-day-${d}`}>
            <Txt weight="semi" size={14} style={{ width: 64 }}>
              {DAY_NAMES[d]}
            </Txt>
            {h.closed ? (
              <Txt size={13} color={colors.muted} style={{ flex: 1 }}>
                مغلق
              </Txt>
            ) : (
              <>
                <View style={{ flex: 1 }}>
                  <SelectField compact testID={`venue-form-open-${d}`} label={`فتح ${DAY_NAMES[d]}`} placeholder={trAuto("من")} value={String(h.open)} options={HOURS.slice(0, 24)} onChange={(v) => setDay(d, { open: Number(v) })} />
                </View>
                <View style={{ flex: 1 }}>
                  <SelectField compact testID={`venue-form-close-${d}`} label={`إغلاق ${DAY_NAMES[d]}`} placeholder={trAuto("إلى")} value={String(h.close)} options={HOURS.slice(1)} onChange={(v) => setDay(d, { close: Number(v) })} />
                </View>
              </>
            )}
            <Switch testID={`venue-form-closed-${d}`} value={!h.closed} onValueChange={(v) => setDay(d, { closed: !v })} trackColor={{ true: colors.brandPrimary, false: colors.surfaceTertiary }} thumbColor={colors.brand} />
          </View>
        );
      })}

      <Txt weight="bold" size={15} color={colors.brand}>
        أيام مغلقة (إجازات / صيانة)
      </Txt>
      <View style={{ flexDirection: L.ROW, gap: 8, alignItems: "flex-end" }}>
        <View style={{ flex: 1 }}>
          <Input testID="venue-form-blocked-input" label="التاريخ (YYYY-MM-DD)" placeholder="2026-12-31" value={newDate} onChangeText={setNewDate} />
        </View>
        <Button
          testID="venue-form-blocked-add"
          title="إضافة"
          small
          style={{ height: 50 }}
          onPress={() => {
            if (!/^\d{4}-\d{2}-\d{2}$/.test(newDate.trim())) return toast("اكتب التاريخ بصيغة YYYY-MM-DD", "error");
            set("blocked", Array.from(new Set([...f.blocked, newDate.trim()])).sort());
            setNewDate("");
          }}
        />
      </View>
      <View style={{ flexDirection: L.ROW, flexWrap: "wrap", gap: 8 }}>
        {f.blocked.map((d) => (
          <Chip key={d} testID={`venue-form-blocked-${d}`} label={`${d} ✕`} onPress={() => set("blocked", f.blocked.filter((x) => x !== d))} />
        ))}
      </View>

      <View style={{ flexDirection: L.ROW, alignItems: "center", justifyContent: "space-between" }}>
        <Txt weight="semi" size={14}>
          الملعب ظاهر ومتاح للحجز
        </Txt>
        <Switch testID="venue-form-active" value={f.active} onValueChange={(v) => set("active", v)} trackColor={{ true: colors.brandPrimary, false: colors.surfaceTertiary }} thumbColor={colors.brand} />
      </View>
      <Button testID="venue-form-save" title="حفظ ملف الملعب" icon="content-save-outline" loading={saving} disabled={uploading} onPress={save} />
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  cover: { height: 150, borderRadius: 14, overflow: "hidden", borderWidth: 1, borderStyle: "dashed", borderColor: c.borderStrong, backgroundColor: c.surfaceTertiary, alignItems: "center", justifyContent: "center" },
  thumb: { width: 84, height: 84, borderRadius: 12, overflow: "hidden", borderWidth: 1, borderColor: c.border, backgroundColor: c.surfaceTertiary },
  add: { alignItems: "center", justifyContent: "center", borderStyle: "dashed", borderColor: c.borderStrong },
  remove: { position: "absolute", top: 4, left: 4, width: 24, height: 24, borderRadius: 12, backgroundColor: c.scrim, alignItems: "center", justifyContent: "center" },
  map: { height: 260, borderRadius: 14, borderWidth: 1, borderColor: c.border },
  dayRow: { flexDirection: L.ROW, alignItems: "center", gap: 8 },
}));
