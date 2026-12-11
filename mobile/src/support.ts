// Customer support tickets (backend/support.py).
export type SupportStatus = "open" | "answered" | "closed";
export type SupportMessage = { from: "user" | "support"; text: string; at: string };
export type SupportTicket = {
  id: string;
  category: string;
  subject: string;
  status: SupportStatus;
  created_at: string;
  updated_at: string;
  user_id: string;
  user_name: string;
  unread_user: boolean;
  unread_owner: boolean;
  last_message: string;
  messages?: SupportMessage[];
  user_email?: string;
  app_version?: string | null;
  platform?: string | null;
};

export const SUPPORT_CATEGORIES: { key: string; label: string }[] = [
  { key: "account", label: "الحساب والدخول" },
  { key: "booking", label: "حجز ملعب" },
  { key: "payment", label: "الدفع والمستحقات" },
  { key: "activity", label: "الأنشطة" },
  { key: "partner", label: "الشراكات" },
  { key: "bug", label: "مشكلة تقنية" },
  { key: "suggestion", label: "اقتراح" },
  { key: "other", label: "أخرى" },
];

export const STATUS_LABEL: Record<SupportStatus, string> = { open: "بانتظار الرد", answered: "تم الرد", closed: "مغلقة" };
