import { storage } from "@/src/utils/storage";

const BASE = `${process.env.EXPO_PUBLIC_BACKEND_URL}/api`;
export const TOKEN_KEY = "auth_token";

let token: string | null = null;
let onUnauthorized: (() => void) | null = null;

export function setAuthToken(t: string | null) {
  token = t;
}
export function setUnauthorizedHandler(fn: () => void) {
  onUnauthorized = fn;
}
export async function loadToken() {
  token = await storage.secureGet<string | null>(TOKEN_KEY, null);
  return token;
}

function formatDetail(detail: unknown): string {
  if (detail == null) return "حدث خطأ، حاول مرة أخرى";
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) return "تحقق من البيانات المدخلة";
  return String(detail);
}

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      method: opts.method ?? "GET",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
  } catch {
    throw new Error("تعذر الاتصال بالخادم، تحقق من الإنترنت");
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401 && token) onUnauthorized?.();
    throw new Error(formatDetail(data?.detail));
  }
  return data as T;
}

export type User = { id: string; name: string; email: string };
export type Game = { key: string; name: string; icon: string };
export type City = { name: string; lat: number; lng: number; districts: string[] };
export type Region = { name: string; cities: City[] };
export type Activity = {
  id: string;
  game_key: string;
  title: string;
  description: string;
  mode: "in_person" | "remote";
  region: string;
  city: string;
  district: string;
  lat: number | null;
  lng: number | null;
  platform: string;
  starts_at: string;
  max_participants: number;
  organizer_id: string;
  organizer_name: string;
  participants_count: number;
  is_full: boolean;
};
export type ActivityDetail = Activity & {
  players: { id: string; name: string; is_organizer: boolean }[];
  is_organizer: boolean;
  is_participant: boolean;
  my_request_status: "pending" | "accepted" | "rejected" | null;
  pending_count: number;
};
export type JoinRequest = {
  id: string;
  activity_id: string;
  activity_title: string;
  user_id: string;
  user_name: string;
  status: "pending" | "accepted" | "rejected";
  created_at: string;
};
export type Notification = {
  id: string;
  type: string;
  title: string;
  body: string;
  activity_id: string | null;
  read: boolean;
  created_at: string;
};
