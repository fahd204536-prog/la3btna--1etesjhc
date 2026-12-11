import { router } from "expo-router";

/** Where a notification leads — shared by the notifications list and remote-push taps. */
export function openNotification(type: string, activityId?: string | null, opts: { onRequests?: () => void; refresh?: () => Promise<void> } = {}) {
  const id = activityId || "";
  if (type === "join_request") return opts.onRequests ? opts.onRequests() : router.push("/(tabs)/notifications");
  if (type === "order_status") return router.push("/orders");
  if (type === "partner_order" || type === "partner_contract") return router.push("/partner/dashboard");
  if (type === "admin_order" || type === "ad_request" || type === "partner_application") return router.push("/admin");
  if (type === "booking") return router.push("/bookings");
  if (type === "subscription") return router.push("/subscriptions");
  if (type === "negotiation" && id) return router.push(`/negotiation/${id}`);
  if (type === "venue_booking" || type === "venue_subscription") return router.push("/venue/manage");
  if (type === "academy") return router.push("/academy/manage");
  if (type === "academy_registration" && id) return router.push(`/academy/${id}`);
  if (type === "chat" && id) return router.push(`/chat/${id}`);
  if ((type === "support" || type === "support_admin") && id) return router.push(`/support/${id}`);
  if (type === "complaint_alert") return router.push("/admin?tab=complaints");
  if (type === "partner_approved") return (opts.refresh ?? (async () => {}))().then(() => router.push("/partner/dashboard"));
  if (type === "partner_rejected") return router.push("/partner/apply");
  if (id) return router.push(`/activity/${id}`);
  return router.push("/(tabs)/notifications");
}
