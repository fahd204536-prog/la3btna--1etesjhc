import { Activity, User } from "@/src/api";

export const LEVELS = [
  { key: "beginner", label: "مبتدئ" },
  { key: "amateur", label: "هاوٍ" },
  { key: "intermediate", label: "متوسط" },
  { key: "advanced", label: "متقدم" },
  { key: "pro", label: "محترف" },
] as const;
export type Level = (typeof LEVELS)[number]["key"];
export const LEVEL_AR: Record<string, string> = Object.fromEntries(LEVELS.map((l) => [l.key, l.label]));
const idx = (l?: string | null) => LEVELS.findIndex((x) => x.key === l);

export function ageLabel(a: Pick<Activity, "age_min" | "age_max">) {
  if (a.age_min && a.age_max) return `${a.age_min}–${a.age_max}`;
  if (a.age_max) return `تحت ${a.age_max + 1}`;
  if (a.age_min) return `${a.age_min}+ سنة`;
  return "";
}

// e.g. «متقدم+ • 20–35»
export function fitBadge(a: Pick<Activity, "min_level" | "age_min" | "age_max">) {
  return [a.min_level ? `${LEVEL_AR[a.min_level]}+` : "", ageLabel(a)].filter(Boolean).join(" • ");
}

export const levelOk = (a: Activity, u: User | null | false) => !a.min_level || (!!u && idx(u.levels?.[a.game_key]) >= idx(a.min_level));
export const ageOk = (a: Activity, u: User | null | false) => {
  const age = u ? u.age : null;
  if (age == null) return true;
  return !((a.age_min && age < a.age_min) || (a.age_max && age > a.age_max));
};

export function fitWarnings(a: Activity, u: User | null | false) {
  const w: string[] = [];
  if (!levelOk(a, u)) w.push(u && u.levels?.[a.game_key] ? "مستواك أقل من المطلوب" : "لم تحدد مستواك في هذه اللعبة");
  if (!ageOk(a, u)) w.push("عمرك خارج الفئة العمرية المطلوبة");
  return w;
}
