import { useQuery } from "@tanstack/react-query";
import { Redirect, router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { RefreshControl, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, Booking, Negotiation, Subscription, Venue } from "@/src/api";
import { useAuth } from "@/src/auth";
import { SUBSCRIPTIONS_ENABLED } from "@/src/flags";
import { AdminTabs } from "@/src/components/AdminPanels";
import { BookingCard } from "@/src/components/BookingCard";
import {
  NegotiationRow,
  SubscriptionCard,
} from "@/src/components/SubscriptionCards";
import { VenueProfileForm } from "@/src/components/venue/VenueProfileForm";
import { FeaturedPackages } from "@/src/components/venue/FeaturedPackages";
import {
  CourtsManager,
  PlansManager,
} from "@/src/components/venue/VenueManagers";
import { makeStyles, useTheme } from "@/src/theme";
import {
  Button,
  EmptyState,
  IconName,
  Loader,
  ROW,
  ScreenBackground,
  ScreenHeader,
  Txt,
} from "@/src/ui";
import { sar } from "@/src/cart";

type Tab =
  "profile" | "courts" | "bookings" | "plans" | "subs" | "negs" | "owed";
type Owed = {
  is_featured: boolean;
  featured_until: string | null;
  months: { month: string; amount: number; players: number; paid: boolean; paid_amount: number; remaining: number }[];
};

export default function ManageVenue() {
  const { colors } = useTheme();
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const [tab, setTab] = useState<Tab>("bookings");
  const mv = useQuery({
    queryKey: ["manage-venue"],
    queryFn: () =>
      api<{
        venue: Venue | null;
        partner: { company_name: string; city: string };
      }>("/manage/venue"),
    enabled: !!user && user.role === "partner",
  });
  const hasVenue = !!mv.data?.venue;
  const owed = useQuery({
    queryKey: ["venue-owed"],
    queryFn: () => api<Owed>("/manage/venue/owed"),
    enabled: hasVenue,
  });
  const bookings = useQuery({
    queryKey: ["venue-bookings"],
    queryFn: () => api<Booking[]>("/manage/venue/bookings"),
    enabled: hasVenue,
  });
  const subs = useQuery({
    queryKey: ["venue-subscriptions"],
    queryFn: () => api<Subscription[]>("/manage/venue/subscriptions"),
    enabled: hasVenue && SUBSCRIPTIONS_ENABLED,
  });
  const negs = useQuery({
    queryKey: ["venue-negotiations"],
    queryFn: () => api<Negotiation[]>("/manage/venue/negotiations"),
    enabled: hasVenue && SUBSCRIPTIONS_ENABLED,
  });
  useFocusEffect(
    useCallback(() => {
      mv.refetch();
      if (hasVenue) {
        bookings.refetch();
        if (SUBSCRIPTIONS_ENABLED) {
          subs.refetch();
          negs.refetch();
        }
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [hasVenue]),
  );
  if (!user) return <Redirect href="/auth" />;
  if (user.role !== "partner") return <Redirect href="/partner/apply" />;
  const v = mv.data?.venue ?? null;
  const active: Tab = v ? tab : "profile";
  const refetchAll = () => {
    mv.refetch();
    bookings.refetch();
    if (SUBSCRIPTIONS_ENABLED) {
      subs.refetch();
      negs.refetch();
    }
  };

  return (
    <View style={s.root}>
      <ScreenBackground variant="silk" />
      <ScreenHeader
        title="إدارة الملعب"
        subtitle={v?.name ?? mv.data?.partner.company_name}
        onBack={() =>
          router.canGoBack()
            ? router.back()
            : router.replace("/partner/dashboard")
        }
      />
      {v && (
        <AdminTabs
          value={active}
          onChange={setTab}
          options={(
            [
              {
                key: "bookings",
                label: `الحجوزات (${bookings.data?.filter((b) => b.status === "confirmed").length ?? 0})`,
                icon: "calendar-check",
              },
              {
                key: "negs",
                label: `التفاوض (${negs.data?.filter((n) => n.status === "open" && n.awaiting === "venue").length ?? 0})`,
                icon: "handshake-outline",
              },
              {
                key: "subs",
                label: "الاشتراكات",
                icon: "card-account-details-outline",
              },
              {
                key: "courts",
                label: "الملاعب والأسعار",
                icon: "soccer-field",
              },
              {
                key: "plans",
                label: "الباقات",
                icon: "ticket-percent-outline",
              },
              {
                key: "owed",
                label: "المستحق لـ لعبتنا",
                icon: "cash-multiple",
              },
              {
                key: "profile",
                label: "ملف الملعب",
                icon: "store-edit-outline",
              },
            ] as { key: Tab; label: string; icon: IconName }[]
          ).filter(
            (o) =>
              SUBSCRIPTIONS_ENABLED ||
              !["negs", "subs", "plans"].includes(o.key),
          )}
        />
      )}
      {mv.isLoading ? (
        <Loader />
      ) : mv.isError ? (
        <EmptyState
          testID="manage-venue-error"
          icon="stadium-variant"
          title={(mv.error as Error).message}
          action={
            <Button
              testID="manage-venue-back"
              title="لوحة الشريك"
              small
              onPress={() => router.replace("/partner/dashboard")}
            />
          }
        />
      ) : (
        <KeyboardAwareScrollView
          bottomOffset={24}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{
            padding: 16,
            gap: 12,
            paddingBottom: insets.bottom + 24,
          }}
          refreshControl={
            <RefreshControl
              refreshing={false}
              onRefresh={refetchAll}
              tintColor={colors.brand}
            />
          }
        >
          {active === "profile" && (
            <VenueProfileForm
              key={v?.id ?? "new"}
              venue={v}
              defaults={mv.data!.partner}
              onSaved={() => {
                mv.refetch();
                if (!v) setTab("courts");
              }}
            />
          )}
          {active === "courts" && v && <CourtsManager venue={v} />}
          {active === "owed" && owed.data && (
            <View style={{ gap: 10 }} testID="venue-owed">
              <FeaturedPackages />
              <Txt size={13} color={colors.onSurfaceSecondary}>
                {owed.data.is_featured
                  ? `ملعبك مميز حتى ${(owed.data.featured_until ?? "").slice(0, 10)} — رسوم التمييز تُحسب لكل لاعب لكل حجز وتُسدد شهرياً خارج التطبيق.`
                  : "ملعبك غير مميز حالياً. التمييز يضعك أعلى قائمة الملاعب بشارة «مميز»."}
              </Txt>
              {owed.data.months.length === 0 ? (
                <EmptyState
                  testID="venue-owed-empty"
                  icon="cash-check"
                  title="لا توجد مستحقات"
                />
              ) : (
                owed.data.months.map((m) => (
                  <View
                    key={m.month}
                    style={s.owedRow}
                    testID={`venue-owed-${m.month}`}
                  >
                    <Txt weight="bold" size={15} style={{ flex: 1 }}>
                      {m.month} • {m.players} لاعب
                    </Txt>
                    <Txt
                      weight="bold"
                      size={15}
                      color={m.paid ? colors.success : colors.warning}
                    >
                      {m.paid ? `${sar(m.amount)} ✓ مدفوع` : m.paid_amount > 0 ? `متبقي ${sar(m.remaining)}` : sar(m.amount)}
                    </Txt>
                  </View>
                ))
              )}
            </View>
          )}
          {active === "plans" && v && <PlansManager plans={v.plans ?? []} />}
          {active === "bookings" &&
            (bookings.isLoading ? (
              <Loader />
            ) : bookings.data?.length ? (
              bookings.data.map((b) => (
                <BookingCard key={b.id} b={b} mode="venue" />
              ))
            ) : (
              <EmptyState
                testID="venue-bookings-empty"
                icon="calendar-blank-outline"
                title="لا توجد حجوزات بعد"
              />
            ))}
          {active === "subs" &&
            (subs.isLoading ? (
              <Loader />
            ) : subs.data?.length ? (
              subs.data.map((x) => (
                <SubscriptionCard key={x.id} s={x} showUser />
              ))
            ) : (
              <EmptyState
                testID="venue-subs-empty"
                icon="card-account-details-outline"
                title="لا توجد اشتراكات بعد"
              />
            ))}
          {active === "negs" &&
            (negs.isLoading ? (
              <Loader />
            ) : negs.data?.length ? (
              negs.data.map((n) => (
                <NegotiationRow key={n.id} n={n} side="venue" />
              ))
            ) : (
              <EmptyState
                testID="venue-negs-empty"
                icon="handshake-outline"
                title="لا توجد عروض تفاوض بعد"
              />
            ))}
        </KeyboardAwareScrollView>
      )}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  owedRow: {
    flexDirection: ROW,
    alignItems: "center",
    gap: 8,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.surfaceSecondary,
  },
}));
