import { useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, Court, fileUrl, Venue } from "@/src/api";
import { useAuth } from "@/src/auth";
import { AUDIENCE_LABEL, durationLabel, sar } from "@/src/cart";
import { FeePrompt, FeeResult } from "@/src/components/FeePrompt";
import * as Linking from "expo-linking";
import LeafletMap from "@/src/components/LeafletMap";
import { DirectionsButtons } from "@/src/components/MapTools";
import { ShareButton } from "@/src/components/ShareCard";
import { SUBSCRIPTIONS_ENABLED } from "@/src/flags";
import { useGames } from "@/src/hooks";
import { payByCard } from "@/src/payments";
import { makeStyles, useTheme } from "@/src/theme";
import { useToast } from "@/src/toast";
import {
  Badge,
  Button,
  Chip,
  EmptyState,
  HScroll,
  Icon,
  IconName,
  Loader,
  ROW,
  Txt,
} from "@/src/ui";

const DAYS = Array.from({ length: 14 }, (_, i) =>
  dayjs().startOf("day").add(i, "day"),
);
const GENDER_FOR: Record<string, string> = { male: "men", female: "women" };

function Section({
  title,
  children,
  testID,
}: {
  title: string;
  children: React.ReactNode;
  testID?: string;
}) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: 10 }} testID={testID}>
      <Txt weight="bold" size={18} color={colors.brand}>
        {title}
      </Txt>
      {children}
    </View>
  );
}

export default function VenueDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors } = useTheme();
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const qc = useQueryClient();
  const { user } = useAuth();
  const { data: games } = useGames();
  const q = useQuery({
    queryKey: ["venue", id],
    queryFn: () => api<Venue>(`/venues/${id}`),
  });
  const [court, setCourt] = useState<Court | null>(null);
  const [day, setDay] = useState(0);
  const [slot, setSlot] = useState("");
  const [fee, setFee] = useState<FeeResult | null>(null);
  const [hours, setHours] = useState(1);
  const [busy, setBusy] = useState("");
  const date = DAYS[day].format("YYYY-MM-DD");
  const slots = useQuery({
    queryKey: ["slots", court?.id, date],
    queryFn: () =>
      api<{ start: string; end: string; price: number }[]>(
        `/courts/${court!.id}/slots?date=${date}`,
      ),
    enabled: !!court,
  });

  if (q.isLoading)
    return (
      <View style={s.root}>
        <Loader />
      </View>
    );
  if (!q.data)
    return (
      <View style={s.root}>
        <EmptyState
          testID="venue-missing"
          icon="stadium-variant"
          title="الملعب غير موجود"
        />
      </View>
    );
  const v = q.data;
  const gameName = (k: string) => games?.find((g) => g.key === k)?.name ?? k;
  const myAud = user && user.gender ? GENDER_FOR[user.gender] : "";
  const allowed = (c: Court) => c.gender === "open" || c.gender === myAud;

  const book = async () => {
    if (!court || !slot) return;
    setBusy("book");
    try {
      const r = await api<{ fee: FeeResult }>("/bookings", {
        method: "POST",
        body: {
          court_id: court.id,
          date,
          start: slot,
          hours,
          payment_method: "venue",
        },
      });
      toast(
        r.fee.from_credit
          ? `تم تأكيد حجزك ✓ — خُصمت رسوم الجدية من رصيدك`
          : "تم تأكيد حجزك ✓",
      );
      qc.invalidateQueries({ queryKey: ["my-bookings"] });
      if (r.fee.added_to_dues) setFee(r.fee);
      else router.push("/bookings");
      setSlot("");
      slots.refetch();
    } catch (e: any) {
      toast(e.message, "error");
      if (String(e.message).includes("مستحقات")) router.push("/dues");
      slots.refetch();
    } finally {
      setBusy("");
    }
  };

  const subscribe = async (planId: string) => {
    setBusy(planId);
    try {
      await payByCard(
        "/subscriptions",
        { plan_id: planId, people: 1 },
        "subscription",
        "subscription",
      );
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setBusy("");
    }
  };

  return (
    <View style={s.root}>
      <ScrollView
        contentContainerStyle={{ paddingBottom: insets.bottom + 32 }}
        testID="venue-detail"
      >
        <View style={s.cover}>
          <Image
            source={{ uri: fileUrl(v.image) }}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
          />
          <LinearGradient
            colors={["rgba(14,12,13,0.25)", "rgba(14,12,13,0.96)"]}
            style={StyleSheet.absoluteFill}
          />
          <Pressable
            testID="header-back-button"
            onPress={() =>
              router.canGoBack() ? router.back() : router.replace("/(tabs)")
            }
            style={[s.back, { top: insets.top + 8 }]}
          >
            <Icon name="arrow-right" size={24} color={colors.onSurface} />
          </Pressable>
          <View style={{ padding: 16, gap: 6 }}>
            {v.is_demo && (
              <Badge
                label="حساب تجريبي"
                color={colors.brand}
                testID="venue-demo-badge"
              />
            )}
            <Txt weight="bold" size={24} testID="venue-name">
              {v.name}
            </Txt>
            <View style={{ flexDirection: ROW, alignItems: "center", gap: 4 }}>
              <Icon name="map-marker-outline" size={16} color={colors.brand} />
              <Txt size={13} color={colors.onSurfaceSecondary}>
                {v.region} • {v.city}
                {v.district ? ` • ${v.district}` : ""}
              </Txt>
            </View>
          </View>
        </View>

        <View style={{ padding: 16, gap: 22 }}>
          {v.photos.length > 1 && (
            <HScroll contentContainerStyle={{ gap: 8 }}>
              {v.photos.map((p, i) => (
                <Image
                  key={p + i}
                  source={{ uri: fileUrl(p) }}
                  style={s.photo}
                  contentFit="cover"
                />
              ))}
            </HScroll>
          )}
          {v.description ? (
            <Txt size={14} color={colors.onSurfaceSecondary}>
              {v.description}
            </Txt>
          ) : null}
          <View style={{ flexDirection: ROW, flexWrap: "wrap", gap: 6 }}>
            {v.sports.map((k) => (
              <Badge key={k} label={gameName(k)} color={colors.brand} />
            ))}
            {v.amenities.map((a) => (
              <Badge key={a} label={a} color={colors.onSurfaceSecondary} />
            ))}
          </View>
          <LeafletMap
            testID="venue-map"
            style={s.map}
            center={{ lat: v.lat, lng: v.lng }}
            zoom={14}
            pins={[{ id: v.id, lat: v.lat, lng: v.lng, label: v.name }]}
          />
          <DirectionsButtons lat={v.lat} lng={v.lng} testID="venue-directions" />
          <ShareButton
            testID="venue-share"
            info={{
              image: v.image,
              title: v.name,
              badge: v.is_featured ? "مميز" : undefined,
              lines: [
                { icon: "map-marker-outline", text: [v.district, v.city].filter(Boolean).join("، ") },
                { icon: "trophy-outline", text: v.sports.map(gameName).join(" • ") },
              ],
              highlight: v.min_price ? `يبدأ من ${sar(v.min_price)} للساعة` : "احجز بالساعة",
              text: `احجز في ${v.name} عبر لعبتنا: ${Linking.createURL(`venue/${v.id}`)}`,
            }}
          />

          <Section title="احجز ملعباً" testID="venue-booking">
            {v.courts.length === 0 && (
              <Txt color={colors.muted}>لا توجد ملاعب متاحة للحجز حالياً</Txt>
            )}
            {v.courts.map((c) => {
              const ok = allowed(c);
              const sel = court?.id === c.id;
              return (
                <Pressable
                  key={c.id}
                  testID={`court-${c.id}`}
                  onPress={() => {
                    if (!ok)
                      return toast(
                        `هذا الملعب مخصص ${c.gender === "men" ? "للرجال" : "للنساء"} فقط`,
                        "error",
                      );
                    setCourt(c);
                    setSlot("");
                  }}
                  style={[
                    s.court,
                    sel && {
                      borderColor: colors.brand,
                      backgroundColor: colors.brandTertiary,
                    },
                    !ok && { opacity: 0.5 },
                  ]}
                >
                  <Icon
                    name={sel ? "radiobox-marked" : "radiobox-blank"}
                    size={22}
                    color={sel ? colors.brand : colors.muted}
                  />
                  <View style={{ flex: 1 }}>
                    <Txt weight="bold" size={15}>
                      {c.name}
                    </Txt>
                    <Txt size={12} color={colors.onSurfaceSecondary}>
                      {gameName(c.sport)}
                      {c.size_label ? ` • ${c.size_label}` : ""}
                      {c.capacity ? ` • يتسع ${c.capacity} لاعب` : ""} •{" "}
                      {ok
                        ? AUDIENCE_LABEL[c.gender]
                        : `مخصص ${c.gender === "men" ? "للرجال" : "للنساء"}`}
                    </Txt>
                  </View>
                  <Txt weight="bold" size={15} color={colors.brand}>
                    {sar(c.price_per_hour)}/ساعة
                  </Txt>
                </Pressable>
              );
            })}
            {court && (
              <>
                <HScroll contentContainerStyle={{ gap: 8 }}>
                  {DAYS.map((d, i) => (
                    <Chip
                      key={i}
                      tall
                      testID={`booking-day-${i}`}
                      label={
                        i === 0
                          ? "اليوم"
                          : i === 1
                            ? "غداً"
                            : d.format("ddd D/M")
                      }
                      selected={day === i}
                      onPress={() => {
                        setDay(i);
                        setSlot("");
                      }}
                    />
                  ))}
                </HScroll>
                {slots.isLoading ? (
                  <Loader />
                ) : slots.data?.length ? (
                  <View
                    style={{ flexDirection: ROW, flexWrap: "wrap", gap: 8 }}
                    testID="booking-slots"
                  >
                    {slots.data.map((x) => (
                      <Chip
                        key={x.start}
                        tall
                        testID={`slot-${x.start}`}
                        label={`${x.start} - ${x.end}`}
                        selected={slot === x.start}
                        onPress={() => {
                          setSlot(x.start);
                          setHours(1);
                        }}
                      />
                    ))}
                  </View>
                ) : (
                  <Txt color={colors.muted} testID="booking-no-slots">
                    لا توجد مواعيد متاحة في هذا اليوم
                  </Txt>
                )}
                {slot ? (
                  <View style={{ gap: 8 }}>
                    <Txt weight="semi" size={13} color={colors.onSurfaceSecondary}>
                      المدة (ساعات متتالية بحجز واحد)
                    </Txt>
                    <View style={{ flexDirection: ROW, gap: 8 }}>
                      {[1, 2, 3, 4]
                        .filter((n) => Array.from({ length: n }, (_, i) => `${String(parseInt(slot, 10) + i).padStart(2, "0")}:00`).every((t) => slots.data?.some((x) => x.start === t)))
                        .map((n) => (
                          <Chip key={n} tall testID={`booking-hours-${n}`} label={n === 1 ? "ساعة" : n === 2 ? "ساعتان" : `${n} ساعات`} selected={hours === n} onPress={() => setHours(n)} />
                        ))}
                    </View>
                    <View style={s.court} testID="booking-cash-note">
                      <Icon name="cash" size={22} color={colors.brand} />
                      <Txt size={13} style={{ flex: 1 }}>
                        إيجار الملعب يُدفع نقداً لصاحب الملعب. تأكيد الحجز برسوم
                        جدية بسيطة داخل التطبيق.
                      </Txt>
                    </View>
                    <Button
                      testID="booking-confirm"
                      title={`تأكيد الحجز • ${sar(court.price_per_hour * hours)} في الملعب`}
                      icon="calendar-check"
                      loading={busy === "book"}
                      onPress={book}
                    />
                  </View>
                ) : null}
              </>
            )}
          </Section>

          {SUBSCRIPTIONS_ENABLED && (
            <Section title="الباقات والاشتراكات" testID="venue-plans">
              {!v.plans?.length && (
                <Txt color={colors.muted}>لا توجد باقات حالياً</Txt>
              )}
              {v.plans?.map((p) => (
                <View key={p.id} style={s.plan} testID={`plan-${p.id}`}>
                  <View
                    style={{
                      flexDirection: ROW,
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 8,
                    }}
                  >
                    <Txt weight="bold" size={16} style={{ flex: 1 }}>
                      {p.title}
                    </Txt>
                    <Txt weight="bold" size={18} color={colors.brand}>
                      {sar(p.price)}
                    </Txt>
                  </View>
                  {p.description ? (
                    <Txt size={13} color={colors.onSurfaceSecondary}>
                      {p.description}
                    </Txt>
                  ) : null}
                  <Txt size={12} color={colors.muted}>
                    {durationLabel(p.duration_value, p.duration_unit)} •{" "}
                    {p.sessions ? `${p.sessions} حصة` : "حصص غير محدودة"}
                    {p.max_people ? ` • حتى ${p.max_people} أشخاص` : ""}
                  </Txt>
                  <View style={{ flexDirection: ROW, gap: 8 }}>
                    <Button
                      testID={`plan-subscribe-${p.id}`}
                      title="اشترك الآن"
                      small
                      icon="credit-card-outline"
                      style={{ flex: 1 }}
                      loading={busy === p.id}
                      onPress={() => subscribe(p.id)}
                    />
                    <Button
                      testID={`plan-negotiate-${p.id}`}
                      title="تفاوض"
                      small
                      variant="secondary"
                      icon="handshake-outline"
                      style={{ flex: 1 }}
                      onPress={() =>
                        router.push(`/negotiation/new?plan_id=${p.id}`)
                      }
                    />
                  </View>
                </View>
              ))}
            </Section>
          )}
        </View>
      </ScrollView>
      <FeePrompt fee={fee} onClose={() => setFee(null)} />
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  cover: {
    height: 260,
    justifyContent: "flex-end",
    backgroundColor: c.brandTertiary,
  },
  back: {
    position: "absolute",
    right: 16,
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: c.scrim,
    alignItems: "center",
    justifyContent: "center",
  },
  photo: {
    width: 140,
    height: 96,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: c.border,
  },
  map: { height: 170, borderRadius: 16, borderWidth: 1, borderColor: c.border },
  court: {
    flexDirection: ROW,
    alignItems: "center",
    gap: 10,
    minHeight: 60,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.surfaceSecondary,
  },
  plan: {
    gap: 8,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: c.borderStrong,
    backgroundColor: c.surfaceSecondary,
  },
}));
