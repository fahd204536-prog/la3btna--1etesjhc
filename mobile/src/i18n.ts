import dayjs from "dayjs";
import "dayjs/locale/ar";
import { Platform } from "react-native";

import { storage } from "@/src/utils/storage";

export type Lang = "ar" | "en";
export const LANG_KEY = "leabatna_lang";

// Live bindings: read at render time everywhere (set once at startup before the first render).
export let LANG: Lang = "ar";
export const isEn = () => LANG === "en";
export const getLang = (): Lang => LANG; // other modules must call this (imported `let` bindings can be stale)
export const tr = (ar: string, en: string) => (LANG === "en" ? en : ar);

type Listener = (l: Lang) => void;
const listeners: Listener[] = [];
export const onLang = (fn: Listener) => listeners.push(fn);

export function applyLang(l: Lang) {
  LANG = l;
  dayjs.locale(l); // dates/times per language (KSA times come from the API)
  listeners.forEach((fn) => fn(l));
  if (Platform.OS === "web" && typeof document !== "undefined") {
    document.documentElement.lang = l; // direction itself is handled by ROW/ALIGN (document dir stays as booted)
  }
}

// null = never chosen (first launch shows the picker)
export async function loadLang(): Promise<Lang | null> {
  const l = await storage.getItem<string | null>(LANG_KEY, null);
  const lang = l === "en" || l === "ar" ? l : null;
  applyLang(lang ?? "ar");
  return lang;
}

// Persist; the root layout remounts the app tree (key=lang) so direction (RTL/LTR) applies everywhere at once.
export async function changeLang(l: Lang) {
  await storage.setItem(LANG_KEY, l);
  applyLang(l);
}
