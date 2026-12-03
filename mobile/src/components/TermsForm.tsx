import { View } from "react-native";

import { Terms } from "@/src/api";
import { ROW, Input, Segmented } from "@/src/ui";

export type TermsDraft = { price: string; people: string; duration_value: string; duration_unit: "days" | "months"; notes: string };

export const draftFrom = (t: Partial<Terms>): TermsDraft => ({
  price: t.price ? String(t.price) : "",
  people: String(t.people ?? 1),
  duration_value: String(t.duration_value ?? 1),
  duration_unit: t.duration_unit ?? "months",
  notes: "",
});

export function parseTerms(d: TermsDraft): Terms | string {
  const price = Number(d.price);
  const people = parseInt(d.people, 10);
  const dv = parseInt(d.duration_value, 10);
  if (!(price > 0)) return "أدخل السعر المقترح";
  if (!(people >= 1)) return "أدخل عدد الأشخاص";
  if (!(dv >= 1)) return "أدخل المدة";
  return { price, people, duration_value: dv, duration_unit: d.duration_unit, notes: d.notes.trim() };
}

export function TermsForm({ d, onChange, prefix }: { d: TermsDraft; onChange: (d: TermsDraft) => void; prefix: string }) {
  const set = (k: keyof TermsDraft, v: string) => onChange({ ...d, [k]: v });
  return (
    <View style={{ gap: 12 }}>
      <View style={{ flexDirection: ROW, gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Input testID={`${prefix}-price`} label="السعر (ر.س)" keyboardType="decimal-pad" value={d.price} onChangeText={(v) => set("price", v)} />
        </View>
        <View style={{ flex: 1 }}>
          <Input testID={`${prefix}-people`} label="عدد الأشخاص" keyboardType="number-pad" value={d.people} onChangeText={(v) => set("people", v)} />
        </View>
        <View style={{ flex: 1 }}>
          <Input testID={`${prefix}-duration`} label="المدة" keyboardType="number-pad" value={d.duration_value} onChangeText={(v) => set("duration_value", v)} />
        </View>
      </View>
      <Segmented
        testID={`${prefix}-unit`}
        value={d.duration_unit}
        onChange={(v) => onChange({ ...d, duration_unit: v })}
        options={[
          { key: "months", label: "أشهر" },
          { key: "days", label: "أيام" },
        ]}
      />
      <Input testID={`${prefix}-notes`} label="ملاحظات (اختياري)" multiline value={d.notes} onChangeText={(v) => set("notes", v)} />
    </View>
  );
}
