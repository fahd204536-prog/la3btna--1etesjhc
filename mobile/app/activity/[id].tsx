import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { tr } from "@/src/i18n";
import { LinearGradient } from "expo-linear-gradient";
import { Redirect, router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect } from "react";
import { Image } from "expo-image";
import { Platform, RefreshControl, StyleSheet, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ActivityDetail, api, JoinRequest } from "@/src/api";
import { useAuth } from "@/src/auth";
import { AudienceBadge } from "@/src/components/ActivityCard";
import { ActivityTop, PlayersList } from "@/src/components/ActivityExtras";
import { syncMatchReminder } from "@/src/reminders";
import * as Linking from "expo-linking";
import LeafletMap from "@/src/components/LeafletMap";
import { DirectionsButtons } from "@/src/components/MapTools";
import { fitBadge, fitWarnings } from "@/src/levels";
import { ShareButton } from "@/src/components/ShareCard";
import { formatWhen, useGames } from "@/src/hooks";
import { makeStyles, useTheme } from "@/src/theme";
import { useToast } from "@/src/toast";
import { Button, EmptyState, GameIcon, Icon, IconName, Loader, ScreenBackground, ScreenHeader, Txt, L } from "@/src/ui";
import { RequestRow } from "../(tabs)/notifications";

function InfoRow({ icon, label, value, testID }: { icon: IconName; label: string; value: string; testID?: string }) {
  const { colors } = useTheme();
  const s = useStyles();
  return (
    <View style={s.infoRow}>
      <View style={s.infoIcon}>
        <Icon name={icon} size={20} color={colors.brand} />
      </View>
      <View style={{ flex: 1 }}>
        <Txt size={12} color={colors.muted}>
          {label}
        </Txt>
        <Txt weight="semi" size={15} testID={testID}>
          {value}
        </Txt>
      </View>
    </View>
  );
}

export default function ActivityScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors } = useTheme();
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const qc = useQueryClient();
  const { user } = useAuth();
  const { data: games } = useGames();
  const q = useQuery({ queryKey: ["activity", id], queryFn: () => api<ActivityDetail>(`/activities/${id}`), enabled: !!user });
  const isOrg = !!q.data?.is_organizer;
  const reqs = useQuery({
    queryKey: ["requests", "activity", id],
    queryFn: () => api<JoinRequest[]>(`/requests/incoming?activity_id=${id}`),
    enabled: isOrg,
  });

  useFocusEffect(
    useCallback(() => {
      q.refetch();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []),
  );

  const join = useMutation({
    mutationFn: () => api(`/activities/${id}/join`, { method: "POST" }),
    onSuccess: () => toast("تم إرسال طلب الانضمام للمنظم"),
    onError: (e: Error) => {
      toast(e.message, "error");
      if (e.message.includes("مستحقات")) router.push("/dues");
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["activity", id] });
      qc.invalidateQueries({ queryKey: ["my-activities"] });
    },
  });

  const back = () => (router.canGoBack() ? router.back() : router.replace("/(tabs)"));

  if (!user) return <Redirect href="/auth" />;
  const a0 = q.data;
  useEffect(() => {
    if (a0 && (a0.is_organizer || a0.is_participant)) syncMatchReminder(a0).catch(() => {});
  }, [a0]);
  if (q.isLoading) return <View style={s.root}><Loader /></View>;
  if (!q.data)
    return (
      <View style={s.root}>
        <ScreenHeader title={tr("الفعالية", "Activity")} onBack={back} />
        <EmptyState testID="activity-error" icon="alert-circle-outline" title={tr("تعذر تحميل الفعالية", "Couldn't load activity")} subtitle={(q.error as Error)?.message} />
      </View>
    );

  const a = q.data;
  const game = games?.find((g) => g.key === a.game_key);
  const remote = a.mode === "remote";
  const pct = a.unlimited ? 1 : Math.min(1, a.participants_count / a.max_participants);
  const cancelled = a.status === "cancelled";
  const canEdit = a.is_organizer && !cancelled && new Date(a.starts_at) > new Date();

  let cta: { title: string; disabled: boolean; icon: IconName; variant?: "primary" | "secondary" } = {
    title: tr("طلب انضمام", "Request to join"),
    disabled: false,
    icon: "account-plus",
  };
  if (a.is_organizer) cta = { title: tr("أنت منظم هذه الفعالية", "You're the organizer"), disabled: true, icon: "crown", variant: "secondary" };
  if (cancelled) cta = { title: tr("النشاط ملغى", "Cancelled"), disabled: true, icon: "cancel", variant: "secondary" };
  else if (a.is_participant) cta = { title: tr("أنت مشارك ✓", "You're in ✓"), disabled: true, icon: "check-circle", variant: "secondary" };
  else if (a.my_request_status === "pending") cta = { title: tr("طلبك قيد المراجعة", "Request pending"), disabled: true, icon: "clock-outline", variant: "secondary" };
  else if (new Date(a.starts_at).getTime() < Date.now()) cta = { title: tr("انتهى موعد الفعالية", "This activity has ended"), disabled: true, icon: "calendar-remove", variant: "secondary" };
  else if (a.audience !== "open" && user && !user.gender)
    cta = { title: tr("أكمل ملفك للانضمام", "Complete your profile to join"), disabled: false, icon: "account-edit-outline" };
  else if (a.audience !== "open" && user && user.gender && (a.audience === "men") !== (user.gender === "male"))
    cta = { title: a.audience === "men" ? tr("مخصصة للرجال فقط", "Men only") : tr("مخصصة للنساء فقط", "Women only"), disabled: true, icon: "gender-male-female", variant: "secondary" };
  else if (a.is_full) cta = { title: tr("الفعالية مكتملة", "Activity is full"), disabled: true, icon: "lock", variant: "secondary" };
  else if (a.my_request_status === "rejected") cta = { title: tr("تم رفض طلبك — أعد الطلب", "Declined — request again"), disabled: false, icon: "refresh" };

  return (
    <View style={s.root}>
      <ScreenBackground variant="silk" />
      <KeyboardAwareScrollView
        bottomOffset={130}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: 120 + insets.bottom }}
        refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => { q.refetch(); }} tintColor={colors.brand} />}
      >
        <View style={{ paddingBottom: 16 }}>
          <Image source={{ uri: game?.image }} style={StyleSheet.absoluteFill} contentFit="cover" />
          <LinearGradient colors={["rgba(14,12,13,0.35)", "rgba(14,12,13,0.7)", colors.surface]} locations={[0, 0.6, 1]} style={StyleSheet.absoluteFill} />
          <ScreenHeader title="" onBack={back} />
          <View style={{ height: 80 }} />
          <View style={s.hero}>
            <GameIcon icon={game?.icon} size={64} />
            <View style={{ flex: 1, gap: 4 }}>
              <View style={{ flexDirection: L.ROW, gap: 6 }}>
                <View style={s.tag}>
                  <Txt weight="semi" size={11} color={colors.brand}>
                    {game?.name}
                  </Txt>
                </View>
                <AudienceBadge audience={a.audience} testID="activity-audience" />
                <View style={[s.tag, remote && { borderColor: colors.info }]}>
                  <Txt weight="semi" size={11} color={remote ? colors.info : colors.brand}>
                    {remote ? tr("عن بُعد", "Remote") : tr("حضوري", "In person")}
                  </Txt>
                </View>
              </View>
              <Txt weight="bold" size={22} testID="activity-title" style={{ lineHeight: 34 }}>
                {a.title}
              </Txt>
            </View>
          </View>
        </View>

        <View style={{ paddingHorizontal: 16, gap: 16 }}>
          {fitBadge(a) ? (
            <Txt weight="semi" size={13} color={colors.brand} testID="activity-fit-badge">المستوى والعمر: {fitBadge(a)}</Txt>
          ) : null}
          {cancelled && (
            <View style={s.card} testID="activity-cancelled-banner">
              <Txt weight="bold" color={colors.error}>{tr("أُلغي هذا النشاط", "This activity was cancelled")}</Txt>
              {a.cancel_reason ? <Txt size={13} color={colors.onSurfaceSecondary}>السبب: {a.cancel_reason}</Txt> : null}
            </View>
          )}
          {canEdit && (
            <Button testID="activity-edit-button" title={tr("تعديل / إلغاء النشاط", "Edit / cancel activity")} icon="pencil-outline" variant="secondary" small onPress={() => router.push(`/(tabs)/create?edit=${a.id}`)} />
          )}
          {a.description ? (
            <Txt size={14} color={colors.onSurfaceSecondary} testID="activity-description">
              {a.description}
            </Txt>
          ) : null}

          <View style={s.card}>
            <InfoRow icon="calendar-clock" label={tr("الموعد", "When")} value={formatWhen(a.starts_at)} testID="activity-when" />
            <InfoRow icon="crown-outline" label={tr("المنظم", "Organizer")} value={a.organizer_name} testID="activity-organizer" />
            {remote ? (
              <InfoRow icon="monitor" label={tr("المنصة / ملاحظات", "Platform / notes")} value={a.platform || tr("أونلاين", "Online")} testID="activity-platform" />
            ) : (
              <InfoRow icon="map-marker-outline" label={tr("الموقع", "Location")} value={[a.region, a.city, a.district].filter(Boolean).join(tr(" ← ", " → "))} testID="activity-location" />
            )}
          </View>

          {!remote && a.lat != null && a.lng != null && (
            <LeafletMap
              testID="activity-map"
              style={s.map}
              center={{ lat: a.lat, lng: a.lng }}
              zoom={14}
              pins={[{ id: a.id, lat: a.lat, lng: a.lng, label: a.title }]}
            />
          )}
          {!remote && a.lat != null && a.lng != null && <DirectionsButtons lat={a.lat} lng={a.lng} testID="activity-directions" />}
          <ShareButton
            testID="activity-share"
            info={{
              image: game?.image,
              title: a.title,
              badge: { men: tr("رجال", "Men"), women: tr("نساء", "Women"), open: tr("مفتوح", "Open") }[a.audience],
              lines: [
                { icon: (game?.icon ?? "trophy-outline") as IconName, text: game?.name ?? "" },
                { icon: "calendar-clock", text: formatWhen(a.starts_at) },
                { icon: remote ? "monitor" : "map-marker-outline", text: remote ? a.platform || tr("أونلاين", "Online") : [a.district, a.city].filter(Boolean).join("، ") },
              ],
              highlight: a.unlimited ? tr("العدد مفتوح — انضم الآن", "Open spots — join now") : a.is_full ? tr("اكتمل العدد", "Full") : tr(`باقي ${a.max_participants - a.participants_count} ${a.max_participants - a.participants_count <= 2 ? "لاعب" : "لاعبين"}`, `${a.max_participants - a.participants_count} spots left`),
              text: `${a.title} — ${formatWhen(a.starts_at)} على لعبتنا. انضم الآن: ${Platform.OS === "web" ? `${window.location.origin}/activity/${a.id}${user && user.ref_code ? `?ref=${user.ref_code}` : ""}` : Linking.createURL(`activity/${a.id}`, { queryParams: user && user.ref_code ? { ref: user.ref_code } : {} })}`,
            }}
          />

          <ActivityTop a={a} />

          <View style={s.card}>
            <View style={{ flexDirection: L.ROW, alignItems: "center", justifyContent: "space-between" }}>
              <Txt weight="bold" size={16}>
                {tr("اللاعبون", "Players")}
              </Txt>
              <Txt weight="bold" size={18} color={a.is_full ? colors.warning : colors.brand} testID="activity-participants-count">
                {a.unlimited ? `${a.participants_count} • مفتوح العدد` : `${a.participants_count}/${a.max_participants}`}
              </Txt>
            </View>
            <View style={s.track}>
              <View style={[s.fill, { width: `${pct * 100}%`, backgroundColor: a.is_full ? colors.warning : colors.brand }]} />
            </View>
            <PlayersList a={a} />
          </View>

          {isOrg && (
            <View style={{ gap: 12 }} testID="activity-join-requests">
              <Txt weight="bold" size={16}>
                طلبات الانضمام {reqs.data?.length ? `(${reqs.data.length})` : ""}
              </Txt>
              {reqs.data?.length ? (
                reqs.data.map((r) => <RequestRow key={r.id} r={r} />)
              ) : (
                <Txt size={13} color={colors.muted}>
                  {tr("لا توجد طلبات معلقة", "No pending requests")}
                </Txt>
              )}
            </View>
          )}
        </View>
      </KeyboardAwareScrollView>

      <View style={[s.footer, { paddingBottom: insets.bottom + 12 }]}>
        {!a.is_organizer && !a.is_participant && !cancelled && fitWarnings(a, user).length > 0 && (
          <Txt size={12} color={colors.warning} testID="activity-fit-warning" style={{ textAlign: "center", marginBottom: 6 }}>
            ⚠︎ {fitWarnings(a, user).join(" • ")} — يمكنك الإرسال والمنظم يقرر
          </Txt>
        )}
        <Button
          testID="activity-join-button"
          title={cta.title}
          icon={cta.icon}
          variant={cta.variant}
          disabled={cta.disabled}
          loading={join.isPending}
          onPress={() => (a.audience !== "open" && user && !user.gender ? router.push("/profile-edit?complete=1") : join.mutate())}
        />
      </View>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  hero: { flexDirection: L.ROW, alignItems: "center", gap: 16, paddingHorizontal: 16 },
  tag: { borderWidth: 1, borderColor: c.brandSecondary, borderRadius: 999, paddingHorizontal: 10, height: 24, justifyContent: "center" },
  card: { backgroundColor: c.surfaceSecondary, borderRadius: 20, borderWidth: 1, borderColor: c.border, padding: 16, gap: 14 },
  infoRow: { flexDirection: L.ROW, alignItems: "center", gap: 12 },
  infoIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: c.brandTertiary, alignItems: "center", justifyContent: "center" },
  map: { height: 180, borderRadius: 20, borderWidth: 1, borderColor: c.border },
  track: { height: 8, borderRadius: 4, backgroundColor: c.surfaceTertiary, overflow: "hidden", flexDirection: L.ROW },
  fill: { height: 8, borderRadius: 4 },
  player: { flexDirection: L.ROW, alignItems: "center", gap: 10 },
  avatar: { width: 36, height: 36, borderRadius: 18, backgroundColor: c.brandTertiary, alignItems: "center", justifyContent: "center" },
  footer: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 16,
    paddingTop: 12,
    backgroundColor: c.header,
    borderTopWidth: 1,
    borderTopColor: c.border,
  },
}));
