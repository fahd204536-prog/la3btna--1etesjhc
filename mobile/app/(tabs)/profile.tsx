import { useQuery } from "@tanstack/react-query";
import { changeLang, isEn, getLang, tr } from "@/src/i18n";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, RefreshControl, ScrollView, View } from "react-native";

import { Activity, api, JoinRequest, PublicProfile } from "@/src/api";
import { useAuth } from "@/src/auth";
import { SUBSCRIPTIONS_ENABLED } from "@/src/flags";
import { ActivityCard } from "@/src/components/ActivityCard";
import { ProfilePhoto, ProfilePhotoPanel } from "@/src/components/ProfilePhoto";
import { RatingSummary, UserComments } from "@/src/components/RatingSummary";
import { GENDER_AR } from "@/src/components/ProfileFields";
import { formatAgo, useGames } from "@/src/hooks";
import { LEVEL_AR } from "@/src/levels";
import { openLegal } from "@/src/legal";
import { makeStyles, useTheme } from "@/src/theme";
import { Button, EmptyState, Icon, IconName, Loader, ScreenBackground, ScreenHeader, Segmented, Txt, L } from "@/src/ui";

const STATUS = {
  pending: { label: tr("قيد المراجعة", "Pending"), icon: "clock-outline" },
  accepted: { label: tr("مقبول", "Accepted"), icon: "check-circle" },
  rejected: { label: tr("مرفوض", "Declined"), icon: "close-circle" },
} as const;

export default function Profile() {
  const { user, logout, refresh } = useAuth();
  const { data: games } = useGames();
  const { colors } = useTheme();
  const s = useStyles();
  const [tab, setTab] = useState<"organized" | "joined" | "requests">("organized");
  const [photoOpen, setPhotoOpen] = useState(false);
  const stats = useQuery({ queryKey: ["user-profile", user ? user.id : ""], queryFn: () => api<PublicProfile>(`/users/${user ? user.id : ""}/profile`), enabled: !!user });
  const toRate = useQuery({ queryKey: ["to-rate"], queryFn: () => api<{ id: string; title: string }[]>("/me/to-rate"), enabled: !!user });
  const q = useQuery({
    queryKey: ["my-activities"],
    queryFn: () => api<{ organized: Activity[]; joined: Activity[]; requests: JoinRequest[] }>("/me/activities"),
  });

  useFocusEffect(
    useCallback(() => {
      q.refetch();
      refresh();
      stats.refetch();
      toRate.refetch();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []),
  );

  if (!user) return null;
  const statusColor = { pending: colors.warning, accepted: colors.brand, rejected: colors.error };

  return (
    <View style={s.root}>
      <ScreenBackground variant="silk" />
      <ScreenHeader title={tr("حسابي", "My account")} />
      <ScrollView
        contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 32 }}
        refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => { q.refetch(); }} tintColor={colors.brand} />}
      >
        <View style={s.profileCard}>
          <ProfilePhoto open={photoOpen} onToggle={() => setPhotoOpen(!photoOpen)} />
          <View style={{ flex: 1 }}>
            <Txt weight="bold" size={20} testID="profile-name">
              {user.name}
            </Txt>
            <Txt size={13} color={colors.onSurfaceSecondary} testID="profile-email">
              {user.email}
            </Txt>
            <Txt size={13} color={colors.brand} testID="profile-age-gender">
              {user.age != null ? tr(`${user.age} سنة`, `${user.age} yrs`) : tr("العمر غير محدد", "Age not set")} • {user.gender ? (isEn() ? (user.gender === "male" ? "Male" : "Female") : GENDER_AR[user.gender]) : tr("الجنس غير محدد", "Gender not set")}
            </Txt>
            {user.levels && Object.keys(user.levels).length > 0 && (
              <Txt size={12} color={colors.onSurfaceSecondary} testID="profile-levels" numberOfLines={2}>
                {Object.entries(user.levels).map(([k, v]) => `${games?.find((g) => g.key === k)?.name ?? k}: ${LEVEL_AR[v]}`).join(" • ")}
              </Txt>
            )}
          </View>
        </View>

        {photoOpen && <ProfilePhotoPanel onClose={() => setPhotoOpen(false)} />}
        {stats.data && <RatingSummary rating={stats.data.rating} played={stats.data.played} />}
        {(toRate.data ?? []).map((a) => (
          <Pressable key={a.id} testID={`profile-to-rate-${a.id}`} onPress={() => router.push(`/rate/${a.id}`)} style={[s.link, { borderColor: colors.brand }]}>
            <Icon name="star-outline" size={22} color={colors.brand} />
            <Txt weight="semi" size={14} style={{ flex: 1 }} numberOfLines={1}>
              قيّم لاعبي المباراة: {a.title}
            </Txt>
            <Icon name={isEn() ? "chevron-right" : "chevron-left"} size={20} color={colors.muted} />
          </Pressable>
        ))}
        {stats.data && <UserComments comments={stats.data.comments} />}

        <View style={{ gap: 8 }}>
          {[
            { id: "profile-edit-link", icon: "account-edit-outline" as IconName, label: tr("تعديل الملف", "Edit profile"), href: "/profile-edit" as const },
            { id: "profile-orders-link", icon: "package-variant" as IconName, label: tr("طلباتي", "My orders"), href: "/orders" as const },
            { id: "profile-bookings-link", icon: "calendar-check" as IconName, label: tr("حجوزاتي", "My bookings"), href: "/bookings" as const },
            { id: "profile-dues-link", icon: "receipt-text-outline" as IconName, label: tr("مستحقاتي", "My dues"), href: "/dues" as const },
            { id: "profile-levels-link", icon: "medal-outline" as IconName, label: tr("مستوياتي", "My levels"), href: "/levels" as const },
            { id: "profile-invite-link", icon: "gift-outline" as IconName, label: tr("ادعُ أصدقاءك واربح", "Invite friends & earn"), href: "/invite" as const },
            { id: "profile-advertise-link", icon: "bullhorn-outline" as IconName, label: tr("أعلن معنا", "Advertise with us"), href: "/advertise" as const },
            { id: "profile-support-link", icon: "lifebuoy" as IconName, label: tr("خدمة العملاء والمساعدة", "Help & support"), href: "/support" as const },
            { id: "profile-security-link", icon: "shield-lock-outline" as IconName, label: tr("الأمان والحساب: كلمة المرور، البريد، الحظر، الحذف", "Security & account: password, email, blocks, deletion"), href: "/security" as const },
            ...(SUBSCRIPTIONS_ENABLED ? [{ id: "profile-subscriptions-link", icon: "card-account-details-star-outline" as IconName, label: tr("اشتراكاتي ومفاوضاتي", "Subscriptions"), href: "/subscriptions" as const }] : []),
            user.role === "owner"
              ? { id: "profile-admin-link", icon: "shield-crown-outline" as IconName, label: tr("إدارة المتجر", "Owner admin"), href: "/admin" as const }
              : user.role === "partner"
                ? { id: "profile-partner-dashboard-link", icon: "view-dashboard-outline" as IconName, label: tr("لوحة الشريك", "Partner dashboard"), href: "/partner/dashboard" as const }
                : { id: "profile-apply-partner-link", icon: "handshake-outline" as IconName, label: tr("انضم كشريك", "Become a partner"), href: "/partner/apply" as const },
          ].map((l) => (
            <Pressable key={l.id} testID={l.id} onPress={() => router.push(l.href)} style={s.link}>
              <Icon name={l.icon} size={22} color={colors.brand} />
              <Txt weight="semi" size={15} style={{ flex: 1 }}>
                {l.label}
              </Txt>
              <Icon name={isEn() ? "chevron-right" : "chevron-left"} size={20} color={colors.muted} />
            </Pressable>
          ))}
          <View style={s.link} testID="profile-language">
            <Icon name="translate" size={22} color={colors.brand} />
            <Txt weight="semi" size={15} style={{ flex: 1 }}>اللغة / Language</Txt>
            {(["ar", "en"] as const).map((l) => (
              <Pressable
                key={l}
                testID={`profile-lang-${l}`}
                onPress={() => {
                  api("/me/lang", { method: "PUT", body: { lang: l } }).catch(() => {});
                  changeLang(l);
                }}
                style={[s.langBtn, getLang() === l && { backgroundColor: colors.brandPrimary, borderColor: colors.brand }]}
              >
                <Txt weight="bold" size={13} color={getLang() === l ? colors.onBrandPrimary : colors.onSurface}>{l === "ar" ? "العربية" : "English"}</Txt>
              </Pressable>
            ))}
          </View>
        </View>

        <View style={s.stats}>
          {[
            { k: "organized", n: q.data?.organized.length ?? 0, l: tr("نظّمتها", "Organized") },
            { k: "joined", n: q.data?.joined.length ?? 0, l: tr("انضممت لها", "Joined") },
            { k: "requests", n: q.data?.requests.filter((r) => r.status === "pending").length ?? 0, l: tr("طلبات معلقة", "Pending") },
          ].map((x) => (
            <View key={x.k} style={s.stat} testID={`profile-stat-${x.k}`}>
              <Txt weight="bold" size={22} color={colors.brand} style={{ textAlign: "center" }}>
                {x.n}
              </Txt>
              <Txt size={12} color={colors.onSurfaceSecondary} style={{ textAlign: "center" }}>
                {x.l}
              </Txt>
            </View>
          ))}
        </View>

        <Segmented
          testID="profile-tabs"
          value={tab}
          onChange={setTab}
          options={[
            { key: "organized", label: tr("نظّمتها", "Organized") },
            { key: "joined", label: tr("انضممت", "Joined") },
            { key: "requests", label: tr("طلباتي", "My requests") },
          ]}
        />

        {q.isLoading ? (
          <Loader />
        ) : tab === "requests" ? (
          q.data?.requests.length ? (
            q.data.requests.map((r) => (
              <Pressable key={r.id} testID={`my-request-${r.id}`} onPress={() => router.push(`/activity/${r.activity_id}`)} style={s.reqRow}>
                <Icon name={STATUS[r.status].icon} size={24} color={statusColor[r.status]} />
                <View style={{ flex: 1 }}>
                  <Txt weight="semi" size={14} numberOfLines={1}>
                    {r.activity_title}
                  </Txt>
                  <Txt size={11} color={colors.muted}>
                    {formatAgo(r.created_at)}
                  </Txt>
                </View>
                <Txt weight="bold" size={12} color={statusColor[r.status]} testID={`my-request-status-${r.id}`}>
                  {STATUS[r.status].label}
                </Txt>
              </Pressable>
            ))
          ) : (
            <EmptyState icon="send-clock-outline" title={tr("لم ترسل أي طلبات بعد", "No requests yet")} testID="my-requests-empty" />
          )
        ) : (q.data?.[tab].length ?? 0) > 0 ? (
          q.data![tab].map((a) => <ActivityCard key={a.id} a={a} testID={`profile-activity-${a.id}`} />)
        ) : (
          <EmptyState
            testID="my-activities-empty"
            icon={tab === "organized" ? "flag-outline" : "account-group-outline"}
            title={tab === "organized" ? tr("لم تنظم أي فعالية بعد", "You haven't organized any activity yet") : tr("لم تنضم لأي فعالية بعد", "You haven't joined any activity yet")}
          />
        )}

        <View style={{ flexDirection: L.ROW, justifyContent: "center", gap: 16 }}>
          <Button testID="privacy-link" title={tr("سياسة الخصوصية", "Privacy policy")} variant="ghost" small onPress={() => openLegal("privacy")} />
          <Button testID="terms-link" title={tr("شروط الاستخدام", "Terms of use")} variant="ghost" small onPress={() => openLegal("terms")} />
        </View>
        <Button testID="logout-button" title={tr("تسجيل الخروج", "Sign out")} icon="logout" variant="danger" onPress={logout} style={{ marginTop: 8 }} />
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  profileCard: {
    flexDirection: L.ROW,
    alignItems: "center",
    gap: 16,
    backgroundColor: c.surfaceSecondary,
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
    borderColor: c.border,
  },
  avatar: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: c.brandTertiary,
    borderWidth: 2,
    borderColor: c.brand,
    alignItems: "center",
    justifyContent: "center",
  },
  stats: { flexDirection: L.ROW, gap: 8 },
  langBtn: { paddingHorizontal: 12, height: 36, borderRadius: 10, justifyContent: "center", borderWidth: 1, borderColor: c.border },
  link: { flexDirection: L.ROW, alignItems: "center", gap: 12, height: 52, paddingHorizontal: 14, borderRadius: 12, backgroundColor: c.surfaceSecondary, borderWidth: 1, borderColor: c.border },
  stat: { flex: 1, backgroundColor: c.surfaceSecondary, borderRadius: 12, padding: 12, borderWidth: 1, borderColor: c.border },
  reqRow: {
    flexDirection: L.ROW,
    alignItems: "center",
    gap: 12,
    backgroundColor: c.surfaceSecondary,
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: c.border,
  },
}));
