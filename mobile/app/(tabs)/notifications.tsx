import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { FlatList, Pressable, RefreshControl, View } from "react-native";

import { Avatar } from "@/src/components/Avatar";
import { api, JoinRequest, Notification } from "@/src/api";
import { useAuth } from "@/src/auth";
import { GENDER_AR } from "@/src/components/ProfileFields";
import { LEVEL_AR } from "@/src/levels";
import { formatAgo, useUnread } from "@/src/hooks";
import { makeStyles, useTheme } from "@/src/theme";
import { useToast } from "@/src/toast";
import { Button, EmptyState, Icon, IconName, Loader, ScreenBackground, ScreenHeader, Segmented, Txt, L } from "@/src/ui";

const NOTIF_ICON: Record<string, IconName> = {
  join_request: "account-plus",
  request_accepted: "check-decagram",
  request_rejected: "close-octagon",
  partner_application: "handshake-outline",
  partner_approved: "handshake",
  partner_rejected: "close-octagon",
  order_status: "package-variant",
};

export function RequestRow({ r }: { r: JoinRequest }) {
  const { colors } = useTheme();
  const s = useStyles();
  const qc = useQueryClient();
  const toast = useToast();
  const m = useMutation({
    mutationFn: (action: "accept" | "reject") => api(`/requests/${r.id}/${action}`, { method: "POST" }),
    onSuccess: (_d, action) => toast(action === "accept" ? `تم قبول ${r.user_name}` : `تم رفض ${r.user_name}`, action === "accept" ? "success" : "info"),
    onError: (e: Error) => toast(e.message, "error"),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["requests"] });
      qc.invalidateQueries({ queryKey: ["unread"] });
      qc.invalidateQueries({ queryKey: ["activity", r.activity_id] });
      qc.invalidateQueries({ queryKey: ["activities"] });
    },
  });
  return (
    <View style={s.card} testID={`request-row-${r.id}`}>
      <View style={s.rowTop}>
        <Avatar name={r.user_name} photo={r.user_photo} size={44} testID={`request-avatar-${r.id}`} />
        <View style={{ flex: 1 }}>
          <Txt weight="bold" size={15}>
            {r.user_name}
          </Txt>
          <Pressable onPress={() => router.push(`/activity/${r.activity_id}`)} testID={`request-activity-link-${r.id}`}>
            <Txt size={12} color={colors.onSurfaceSecondary} numberOfLines={1}>
              يريد الانضمام إلى «{r.activity_title}» • {formatAgo(r.created_at)}
            </Txt>
            <Txt size={12} color={colors.brand} testID={`request-age-gender-${r.id}`}>
              {r.user_age != null ? `${r.user_age} سنة` : "العمر غير محدد"} • {r.user_gender ? GENDER_AR[r.user_gender] : "الجنس غير محدد"}
              {r.user_rating?.count ? ` • ★ ${r.user_rating.avg} (${r.user_rating.count})` : " • بدون تقييم بعد"}
              {r.user_level ? ` • ${LEVEL_AR[r.user_level]}` : ""}
            </Txt>
            {r.warnings?.length ? (
              <Txt size={12} weight="bold" color={colors.warning} testID={`request-warnings-${r.id}`}>
                ⚠︎ {r.warnings.join(" • ")}
              </Txt>
            ) : null}
          </Pressable>
        </View>
      </View>
      <View style={{ flexDirection: L.ROW, gap: 8 }}>
        <Button
          testID={`request-accept-${r.id}`}
          title="قبول"
          icon="check"
          small
          style={{ flex: 1 }}
          loading={m.isPending && m.variables === "accept"}
          disabled={m.isPending}
          onPress={() => m.mutate("accept")}
        />
        <Button
          testID={`request-reject-${r.id}`}
          title="رفض"
          icon="close"
          variant="danger"
          small
          style={{ flex: 1 }}
          loading={m.isPending && m.variables === "reject"}
          disabled={m.isPending}
          onPress={() => m.mutate("reject")}
        />
      </View>
    </View>
  );
}

export default function Notifications() {
  const { colors } = useTheme();
  const s = useStyles();
  const qc = useQueryClient();
  const [tab, setTab] = useState<"notifications" | "requests">("notifications");
  const { refresh } = useAuth();
  const unread = useUnread();
  const notifs = useQuery({ queryKey: ["notifications"], queryFn: () => api<Notification[]>("/notifications") });
  const reqs = useQuery({ queryKey: ["requests", "incoming"], queryFn: () => api<JoinRequest[]>("/requests/incoming") });

  useFocusEffect(
    useCallback(() => {
      notifs.refetch();
      reqs.refetch();
      refresh();
      // Opening the screen marks notifications as read; list keeps its dots until next refresh.
      api("/notifications/read-all", { method: "POST" }).then(() => qc.invalidateQueries({ queryKey: ["unread"] }));
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []),
  );

  const active = tab === "notifications" ? notifs : reqs;

  return (
    <View style={s.root}>
      <ScreenBackground variant="silk" />
      <ScreenHeader title="الإشعارات" />
      <View style={{ paddingHorizontal: 16, paddingBottom: 12 }}>
        <Segmented
          testID="notifications-tabs"
          value={tab}
          onChange={setTab}
          options={[
            { key: "notifications", label: "الإشعارات" },
            { key: "requests", label: "طلبات الانضمام", badge: unread.data?.pending_requests || reqs.data?.length || 0 },
          ]}
        />
      </View>
      {active.isLoading ? (
        <Loader />
      ) : tab === "notifications" ? (
        <FlatList
          testID="notifications-list"
          data={notifs.data}
          keyExtractor={(n) => n.id}
          contentContainerStyle={{ padding: 16, paddingTop: 4, gap: 8, paddingBottom: 24 }}
          refreshControl={<RefreshControl refreshing={notifs.isRefetching} onRefresh={() => { notifs.refetch(); }} tintColor={colors.brand} />}
          ListEmptyComponent={<EmptyState testID="notifications-empty" icon="bell-sleep-outline" title="لا توجد إشعارات حالياً" />}
          renderItem={({ item }) => (
            <Pressable
              testID={`notification-${item.id}`}
              onPress={() => {
                if (item.type === "join_request") setTab("requests");
                else if (item.type === "order_status") router.push("/orders");
                else if (item.type === "partner_order") router.push("/partner/dashboard");
                else if (item.type === "admin_order") router.push("/admin");
                else if (item.type === "booking") router.push("/bookings");
                else if (item.type === "subscription") router.push("/subscriptions");
                else if (item.type === "negotiation" && item.activity_id) router.push(`/negotiation/${item.activity_id}`);
                else if (item.type === "venue_booking" || item.type === "venue_subscription") router.push("/venue/manage");
                else if (item.type === "partner_contract") router.push("/partner/dashboard");
                else if (item.type === "academy") router.push("/academy/manage");
                else if (item.type === "ad_request") router.push("/admin");
                else if (item.type === "academy_registration" && item.activity_id) router.push(`/academy/${item.activity_id}`);
                else if (item.type === "chat" && item.activity_id) router.push(`/chat/${item.activity_id}`);
                else if (item.type === "complaint_alert") router.push("/admin?tab=complaints");
                else if (item.type === "share_paid" && item.activity_id) router.push(`/activity/${item.activity_id}`);
                else if (item.type === "partner_application") router.push("/admin");
                else if (item.type === "partner_approved") refresh().then(() => router.push("/partner/dashboard"));
                else if (item.type === "partner_rejected") router.push("/partner/apply");
                else if (item.activity_id) router.push(`/activity/${item.activity_id}`);
              }}
              style={({ pressed }) => [s.notif, !item.read && { borderColor: colors.brandSecondary }, pressed && { opacity: 0.8 }]}
            >
              <View style={[s.notifIcon, item.type === "request_rejected" && { backgroundColor: colors.surfaceTertiary }]}>
                <Icon
                  name={NOTIF_ICON[item.type] ?? "bell"}
                  size={22}
                  color={item.type === "request_rejected" ? colors.error : colors.brand}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Txt weight="bold" size={14}>
                  {item.title}
                </Txt>
                <Txt size={13} color={colors.onSurfaceSecondary}>
                  {item.body}
                </Txt>
                <Txt size={11} color={colors.muted}>
                  {formatAgo(item.created_at)}
                </Txt>
              </View>
              {!item.read && <View style={s.dot} />}
            </Pressable>
          )}
        />
      ) : (
        <FlatList
          testID="requests-list"
          data={reqs.data}
          keyExtractor={(r) => r.id}
          contentContainerStyle={{ padding: 16, paddingTop: 4, gap: 12, paddingBottom: 24 }}
          refreshControl={<RefreshControl refreshing={reqs.isRefetching} onRefresh={() => { reqs.refetch(); }} tintColor={colors.brand} />}
          ListEmptyComponent={<EmptyState testID="requests-empty" icon="account-clock-outline" title="لا توجد طلبات انضمام" subtitle="ستظهر هنا طلبات اللاعبين للانضمام إلى فعالياتك" />}
          renderItem={({ item }) => <RequestRow r={item} />}
        />
      )}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  card: { backgroundColor: c.surfaceSecondary, borderRadius: 20, borderWidth: 1, borderColor: c.border, padding: 16, gap: 12 },
  rowTop: { flexDirection: L.ROW, alignItems: "center", gap: 12 },
  avatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: c.brandTertiary, alignItems: "center", justifyContent: "center" },
  notif: {
    flexDirection: L.ROW,
    alignItems: "center",
    gap: 12,
    backgroundColor: c.surfaceSecondary,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: c.border,
    padding: 12,
  },
  notifIcon: { width: 44, height: 44, borderRadius: 12, backgroundColor: c.brandTertiary, alignItems: "center", justifyContent: "center" },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: c.brand },
}));
