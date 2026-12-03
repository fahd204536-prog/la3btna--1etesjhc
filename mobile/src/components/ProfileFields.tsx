import dayjs from "dayjs";
import { trAuto } from "@/src/i18n";
import { useMemo } from "react";
import { View } from "react-native";

import { SelectField } from "@/src/components/SelectField";
import { useTheme } from "@/src/theme";
import { Segmented, Txt, L } from "@/src/ui";

const MONTHS = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];

export function parseDob(iso?: string | null) {
  if (!iso) return { y: "", m: "", d: "" };
  const [y, m, d] = iso.split("-");
  return { y, m: String(Number(m)), d: String(Number(d)) };
}

export function dobToIso(v: { y: string; m: string; d: string }) {
  if (!v.y || !v.m || !v.d) return null;
  const iso = `${v.y}-${v.m.padStart(2, "0")}-${v.d.padStart(2, "0")}`;
  return dayjs(iso).format("YYYY-MM-DD") === iso ? iso : null;
}

export function ageFromIso(iso: string | null) {
  return iso ? dayjs().diff(dayjs(iso), "year") : null;
}

// RTL-friendly cross-platform date of birth picker: day / month / year sheets.
export function DobField({ value, onChange, error, testID }: { value: { y: string; m: string; d: string }; onChange: (v: { y: string; m: string; d: string }) => void; error?: string; testID: string }) {
  const { colors } = useTheme();
  const years = useMemo(() => {
    const now = dayjs().year();
    return Array.from({ length: 95 }, (_, i) => String(now - 6 - i)).map((y) => ({ value: y, label: y }));
  }, []);
  const days = Array.from({ length: 31 }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }));
  return (
    <View style={{ gap: 6 }}>
      <Txt weight="semi" size={13} color={colors.onSurfaceSecondary}>
        تاريخ الميلاد
      </Txt>
      <View style={{ flexDirection: L.ROW, gap: 8 }}>
        <View style={{ flex: 1 }}>
          <SelectField compact testID={`${testID}-day`} label="اليوم" placeholder={trAuto("يوم")} value={value.d} options={days} onChange={(d) => onChange({ ...value, d })} />
        </View>
        <View style={{ flex: 1.4 }}>
          <SelectField compact testID={`${testID}-month`} label="الشهر" placeholder={trAuto("الشهر")} value={value.m} options={MONTHS.map((n, i) => ({ value: String(i + 1), label: n }))} onChange={(m) => onChange({ ...value, m })} />
        </View>
        <View style={{ flex: 1.2 }}>
          <SelectField compact testID={`${testID}-year`} label="السنة" placeholder={trAuto("السنة")} value={value.y} options={years} onChange={(y) => onChange({ ...value, y })} />
        </View>
      </View>
      {error ? (
        <Txt size={12} color={colors.error} testID={`${testID}-error`}>
          {error}
        </Txt>
      ) : null}
    </View>
  );
}

export function GenderField({ value, onChange, error, testID, locked }: { value: "" | "male" | "female"; onChange: (v: "male" | "female") => void; error?: string; testID: string; locked?: boolean }) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: 6 }}>
      <Txt weight="semi" size={13} color={colors.onSurfaceSecondary}>
        الجنس
      </Txt>
      <Segmented
        testID={testID}
        value={value}
        onChange={(v) => v && !locked && onChange(v)}
        options={[
          { key: "male", label: "ذكر" },
          { key: "female", label: "أنثى" },
        ]}
      />
      {locked ? (
        <Txt size={12} color={colors.muted} testID={`${testID}-locked`}>
          لا يمكن تغيير الجنس بعد تحديده
        </Txt>
      ) : null}
      {error ? (
        <Txt size={12} color={colors.error} testID={`${testID}-error`}>
          {error}
        </Txt>
      ) : null}
    </View>
  );
}

export const GENDER_AR = { male: "ذكر", female: "أنثى" } as const;
export const AUDIENCE_AR = { men: "رجال", women: "نساء", open: "مفتوح" } as const;
