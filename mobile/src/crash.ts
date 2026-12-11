// Crash reports to our own backend (POST /api/client-errors), shown grouped in the owner admin panel.
// Release builds only; capped per app session so a crash loop cannot flood the server.
import Constants from "expo-constants";
import { Platform } from "react-native";

const URL = `${process.env.EXPO_PUBLIC_BACKEND_URL}/api/client-errors`;
const MAX_PER_SESSION = 20;
let sent = 0;
let userId: string | null = null;
let screen = "";

export const setCrashUser = (id: string | null) => (userId = id);
export const setCrashScreen = (name: string) => (screen = name);

export function reportError(error: unknown, extra: { fatal?: boolean; screen?: string } = {}) {
  if (__DEV__ || sent >= MAX_PER_SESSION) return;
  sent += 1;
  const e = error instanceof Error ? error : new Error(typeof error === "string" ? error : JSON.stringify(error));
  fetch(URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      message: (e.message || e.name || "Error").slice(0, 2000),
      stack: (e.stack ?? "").slice(0, 8000),
      screen: (extra.screen ?? screen).slice(0, 200),
      fatal: !!extra.fatal,
      app_version: Constants.expoConfig?.version ?? "",
      platform: Platform.OS,
      user_id: userId,
    }),
  }).catch(() => {});
}

// Uncaught JS errors (outside React rendering) go through React Native's global handler.
export function installGlobalErrorHandler() {
  const eu = (globalThis as any).ErrorUtils;
  if (!eu?.getGlobalHandler || (globalThis as any).__leabatnaCrashHook) return;
  (globalThis as any).__leabatnaCrashHook = true;
  const previous = eu.getGlobalHandler();
  eu.setGlobalHandler((error: unknown, isFatal?: boolean) => {
    reportError(error, { fatal: !!isFatal });
    previous?.(error, isFatal);
  });
}
