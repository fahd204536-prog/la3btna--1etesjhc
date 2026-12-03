import { Platform } from "react-native";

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

export type User = { id: string; name: string; email: string; role: "user" | "partner" | "owner"; dob: string | null; gender: "male" | "female" | null; age: number | null };
export type Game = { key: string; name: string; icon: string; image: string; gender_policy: "separate" | "open" };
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
  audience: "men" | "women" | "open";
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
  user_age?: number | null;
  user_gender?: "male" | "female" | null;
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

export const fileUrl = (p?: string) => (!p ? undefined : p.startsWith("http") ? p : `${BASE}/files/${p}`);

export async function uploadImage(uri: string, mime?: string | null, name?: string | null): Promise<string> {
  const form = new FormData();
  if (Platform.OS === "web") {
    const blob = await (await fetch(uri)).blob();
    form.append("file", blob, name ?? "photo.jpg");
  } else {
    form.append("file", { uri, name: name ?? "photo.jpg", type: mime ?? "image/jpeg" } as any);
  }
  let res: Response;
  try {
    res = await fetch(`${BASE}/upload`, { method: "POST", headers: token ? { Authorization: `Bearer ${token}` } : {}, body: form });
  } catch {
    throw new Error("تعذر رفع الصورة");
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(formatDetail(data?.detail));
  return data.path as string;
}

export type Product = {
  id: string;
  source: "brand" | "partner";
  partner_id: string | null;
  partner_name: string;
  name: string;
  description: string;
  price: number;
  discount_percent: number;
  final_price: number;
  category: string;
  category_name: string;
  sizes: string[];
  stock: number;
  images: string[];
  active: boolean;
};
export type Contract = { commission_percent: number; discount_percent: number; start_date: string; notes: string };
export type Partner = {
  id: string;
  user_id: string;
  user_name: string;
  company_name: string;
  contact_name: string;
  phone: string;
  email: string;
  city: string;
  business_type: string;
  offering: string;
  proposed_discount: number;
  notes: string;
  status: "pending" | "approved" | "rejected";
  contract: Contract | null;
  decision_notes: string;
  created_at: string;
};
export type OrderItem = {
  product_id: string;
  name: string;
  image: string;
  size: string;
  qty: number;
  unit_price: number;
  line_total: number;
  partner_name: string;
  commission_percent: number;
  commission: number;
  status: string;
};
export type Order = {
  id: string;
  user_name: string;
  items: OrderItem[];
  total: number;
  commission_total: number;
  shipping: { name: string; phone: string; region: string; city: string; address: string };
  payment_method: "stripe" | "cod";
  payment_status: "unpaid" | "paid" | "failed";
  status: string;
  refund_required: boolean;
  created_at: string;
};
