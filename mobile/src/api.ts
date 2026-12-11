import { Platform } from "react-native";

import { getLang } from "@/src/i18n";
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

// Errors from api() carry the HTTP status (0 = no response: offline or timed out), used by the retry policy.
export class ApiError extends Error {
  constructor(message: string, public status: number) {
    super(message);
    this.name = "ApiError";
  }
}

// The free/starter server can take ~25 s to wake up; past this the request is abandoned with a clear message.
const TIMEOUT_MS = 30000;

function formatDetail(detail: unknown, status = 0): string {
  if (detail == null) return status >= 500 ? "الخادم يواجه مشكلة مؤقتة، حاول بعد قليل" : "حدث خطأ، حاول مرة أخرى";
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) return "تحقق من البيانات المدخلة";
  return String(detail);
}

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  let res: Response;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    res = await fetch(`${BASE}${path}`, {
      signal: ctrl.signal,
      method: opts.method ?? "GET",
      headers: {
        "Content-Type": "application/json",
        "Accept-Language": getLang(),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
  } catch {
    clearTimeout(timer);
    throw new ApiError(ctrl.signal.aborted ? "الخادم تأخر في الرد، حاول مرة أخرى" : "تعذر الاتصال بالخادم، تحقق من الإنترنت", 0);
  }
  const data = await res.json().catch(() => null);
  clearTimeout(timer);
  if (!res.ok) {
    if (res.status === 401 && token) onUnauthorized?.();
    throw new ApiError(formatDetail(data?.detail, res.status), res.status);
  }
  return data as T;
}

export type User = {
  id: string;
  name: string;
  email: string;
  role: "user" | "partner" | "owner";
  dob: string | null;
  gender: "male" | "female" | null;
  age: number | null;
  photo: string;
  photo_visibility: "all" | "shared" | "none";
  pledge_required: boolean;
  pledge_text: string;
  levels?: Record<string, string>;
  pledge_text_en?: string;
  lang?: "ar" | "en";
  ref_code?: string;
};
export type Person = { id: string; name: string; photo: string; rating: { avg: number | null; count: number } };
export type PublicProfile = Person & { played: number; gender: string | null; blocked?: boolean; deleted?: boolean; comments: { stars: number; comment: string; rater_name: string; activity_title: string; created_at: string }[] };
export type Extras = {
  people: Record<string, Person>;
  is_member: boolean;
  unread: number;
  cost: { total: number; share: number; paid_total: number; booking_cancelled: boolean; payers: { user_id: string; name: string; amount: number }[] } | null;
  ended: boolean;
  rated_ids: string[];
  is_full: boolean;
};
export type ChatMessage = { id: string; user_id: string; user_name: string; text: string; created_at: string; photo: string; is_organizer: boolean; system?: boolean };
export type Game = { key: string; name: string; icon: string; image: string; gender_policy: "separate" | "open"; allow_unlimited?: boolean };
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
  status: "open" | "confirmed" | "cancelled";
  unlimited?: boolean;
  min_level?: string | null;
  age_min?: number | null;
  age_max?: number | null;
  cancel_reason?: string;
  booking_id: string | null;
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
  user_level?: string | null;
  warnings?: string[];
  activity_id: string;
  activity_title: string;
  user_id: string;
  user_name: string;
  user_age?: number | null;
  user_gender?: "male" | "female" | null;
  user_photo?: string;
  user_rating?: { avg: number | null; count: number };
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
  sports: string[];
  sizes: string[];
  stock: number;
  images: string[];
  active: boolean;
};
export type Contract = { commission_percent: number; discount_percent: number; start_date: string; notes: string; monthly_fee: number };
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
  logo: string;
  cover: string;
  description: string;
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
  partner_id: string | null;
  partner_name: string;
  commission_percent: number;
  commission: number;
  status: string;
  index?: number;
  received_qty: number | null;
  shortage_qty: number;
  refund_amount: number;
};
export type TimelineEvent = { status: string; label: string; note: string; at: string };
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
  timeline: TimelineEvent[];
  created_at: string;
};
export type Category = { id: string; key: string; name: string; icon: string; image: string; order: number; hidden: boolean; products_count?: number };
export type Storefront = { id: string; company_name: string; business_type: string; city: string; logo: string; cover: string; description: string; discount_percent: number; products_count: number };
export type Gender3 = "men" | "women" | "open";
export type DayHours = { open: number; close: number; closed: boolean };
export type Court = { id: string; venue_id: string; name: string; sport: string; gender: Gender3; price_per_hour: number; size_label: string; capacity: number | null; active: boolean };
export type Plan = { id: string; venue_id: string; title: string; description: string; duration_value: number; duration_unit: "days" | "months"; sessions: number | null; price: number; max_people: number | null; active: boolean };
export type Venue = {
  id: string;
  partner_id: string;
  name: string;
  description: string;
  cover: string;
  photos: string[];
  image: string;
  sports: string[];
  region: string;
  city: string;
  district: string;
  lat: number;
  lng: number;
  amenities: string[];
  hours: Record<string, DayHours>;
  blocked_dates: string[];
  active: boolean;
  is_demo: boolean;
  courts: Court[];
  plans?: Plan[];
  min_price: number | null;
  genders: Gender3[];
  is_featured: boolean;
};
export type Booking = {
  id: string;
  venue_id: string;
  venue_name: string;
  court_id: string;
  court_name: string;
  sport: string;
  gender: Gender3;
  capacity: number | null;
  user_name: string;
  date: string;
  start: string;
  end: string;
  starts_at: string;
  price: number;
  payment_method: "stripe" | "venue";
  payment_status: "unpaid" | "paid";
  status: "pending_payment" | "confirmed" | "cancelled";
  commission_percent: number;
  commission: number;
  refund_required: boolean;
  collected: number;
  cancel_reason: string;
  created_at: string;
};
export type Terms = { price: number; people: number; duration_value: number; duration_unit: "days" | "months"; notes: string };
export type Offer = Terms & { by: "user" | "venue"; at: string };
export type Negotiation = {
  id: string;
  plan_id: string;
  plan_title: string;
  venue_id: string;
  venue_name: string;
  user_name: string;
  status: "open" | "agreed" | "rejected" | "withdrawn" | "paid";
  awaiting: "user" | "venue";
  offers: Offer[];
  subscription_id: string | null;
  updated_at: string;
  my_role?: "user" | "venue" | "viewer";
  plan?: Plan | null;
};
export type Subscription = {
  id: string;
  user_name: string;
  venue_id: string;
  venue_name: string;
  plan_title: string;
  price: number;
  people: number;
  duration_value: number;
  duration_unit: "days" | "months";
  sessions: number | null;
  status: "pending_payment" | "active" | "cancelled";
  payment_status: "unpaid" | "paid";
  start_date: string | null;
  end_date: string | null;
  negotiation_id: string | null;
  commission_percent: number;
  commission: number;
  created_at: string;
};

export type Academy = {
  id: string;
  name: string;
  logo: string;
  cover: string;
  description: string;
  sports: string[];
  age_min: number;
  age_max: number;
  gender: "boys" | "girls";
  gender_label: string;
  region: string;
  city: string;
  district: string;
  lat: number | null;
  lng: number | null;
  phone: string;
  is_demo: boolean;
  programs_count: number;
};
export type Program = { id: string; academy_id: string; title: string; description: string; sport: string; age_min: number; age_max: number; schedule: string; price_info: string };
export type Announcement = {
  id: string;
  academy_id: string;
  academy_name: string;
  academy_gender: string;
  gender_label: string;
  city: string;
  kind: "tryouts" | "camp" | "program" | "offer";
  kind_label: string;
  title: string;
  body: string;
  image: string;
  featured: boolean;
  featured_until: string | null;
  is_featured: boolean;
  created_at: string;
};
export type AcademyRegistration = {
  id: string;
  academy_id: string;
  academy_name: string;
  program_id: string | null;
  program_title: string;
  user_name: string;
  player_name: string;
  player_age: number;
  phone: string;
  note: string;
  status: "pending" | "accepted" | "rejected";
  decision_note: string;
  created_at: string;
};
