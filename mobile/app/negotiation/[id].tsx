import { useQuery, useQueryClient } from "@tanstack/react-query";
import { isEn } from "@/src/i18n";
import dayjs from "dayjs";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { I18nManager, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, Negotiation } from "@/src/api";
import { durationLabel, sar } from "@/src/cart";
import { NEG_STATUS } from "@/src/components/SubscriptionCards";
import { draftFrom, parseTerms, TermsDraft, TermsForm } from "@/src/components/TermsForm";
import { payByCard } from "@/src/payments";
import { makeStyles, useTheme } from "@/src/theme";
import { useToast } from "@/src/toast";
import { Badge, Button, EmptyState, Loader, ScreenBackground, ScreenHeader, Txt, L } from "@/src/ui";

export default function NegotiationThread() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors } = useTheme();
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["negotiation", id], queryFn: () => api<Negotiation>(`/negotiations/${id}`), refetchInterval: 10000 });
  const [counter, setCounter] = useState<TermsDraft | null>(null);
  const [busy, setBusy] = useState("");

  if (q.isLoading) return <View style={s.root}><Loader /></View>;
  if (!q.data) return <View style={s.root}><EmptyState testID="negotiation-missing" icon="handshake-outline" title="التفاوض غير موجود" /></View>;
  const n = q.data;
  const role = n.my_role;
  const last = n.offers[n.offers.length - 1];
  const myTurn = n.status === "open" && n.awaiting === role;

  const respond = async (action: "accept" | "reject" | "counter" | "withdraw") => {
    let terms;
    if (action === "counter") {
      const t = parseTerms(counter!);
      if (typeof t === "string") return toast(t, "error");
      terms = t;
    }
    setBusy(action);
    try {
      const r = await api<Negotiation>(`/negotiations/${id}/respond`, { method: "POST", body: { action, terms } });
      qc.setQueryData(["negotiation", id], r);
      qc.invalidateQueries({ queryKey: ["my-negotiations"] });
      qc.invalidateQueries({ queryKey: ["venue-negotiations"] });
      setCounter(null);
      toast({ accept: "تم قبول العرض", reject: "تم رفض العرض", counter: "تم إرسال العرض المقابل", withdraw: "تم الانسحاب" }[action], action === "accept" || action === "counter" ? "success" : "info");
    } catch (e: any) {
      toast(e.message, "error");
      q.refetch();
    } finally {
      setBusy("");
    }
  };

  const pay = async () => {
    setBusy("pay");
    try {
      await payByCard(`/negotiations/${id}/pay`, {}, "subscription", "subscription");
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setBusy("");
    }
  };

  return (
    <View style={s.root}>
      <ScreenBackground variant="silk" />
      <ScreenHeader title={n.plan_title} subtitle={role === "venue" ? `مع ${n.user_name}` : n.venue_name} onBack={() => (router.canGoBack() ? router.back() : router.replace("/subscriptions"))} />
      <KeyboardAwareScrollView bottomOffset={24} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: insets.bottom + 24 }}>
        <View style={{ flexDirection: L.ROW, alignItems: "center", gap: 8 }}>
          <Badge label={NEG_STATUS[n.status]} color={n.status === "open" ? colors.brand : n.status === "agreed" || n.status === "paid" ? colors.success : colors.error} testID="negotiation-status" />
          {n.plan && (
            <Txt size={12} color={colors.muted}>
              السعر المعلن {sar(n.plan.price)}
            </Txt>
          )}
        </View>

        {n.offers.map((o, i) => {
          const mine = o.by === role;
          return (
            <View key={i} style={[s.bubble, mine ? s.mine : s.theirs]} testID={`offer-${i}`}>
              <Txt weight="bold" size={12} color={colors.brand}>
                {o.by === "user" ? (role === "user" ? "أنت" : n.user_name) : role === "venue" ? "أنت (الملعب)" : n.venue_name}
                {i > 0 ? " • عرض مقابل" : " • العرض الأول"}
              </Txt>
              <Txt weight="bold" size={18}>
                {sar(o.price)}
              </Txt>
              <Txt size={13} color={colors.onSurfaceSecondary}>
                {o.people} شخص • {durationLabel(o.duration_value, o.duration_unit)}
              </Txt>
              {o.notes ? <Txt size={13}>{o.notes}</Txt> : null}
              <Txt size={10} color={colors.muted}>
                {dayjs(o.at).format("D MMM h:mm A")}
              </Txt>
            </View>
          );
        })}

        {n.status === "open" && !myTurn && role !== "viewer" && (
          <Txt size={13} color={colors.muted} style={{ textAlign: "center" }} testID="negotiation-waiting">
            بانتظار رد {role === "user" ? "الملعب" : "اللاعب"}...
          </Txt>
        )}

        {myTurn && !counter && (
          <View style={{ gap: 8 }}>
            <Button testID="negotiation-accept" title={`قبول ${sar(last.price)}`} icon="check" loading={busy === "accept"} onPress={() => respond("accept")} />
            <View style={{ flexDirection: L.ROW, gap: 8 }}>
              <Button testID="negotiation-counter" title="عرض مقابل" icon="swap-horizontal" variant="secondary" style={{ flex: 1 }} onPress={() => setCounter(draftFrom(last))} />
              {role === "venue" && <Button testID="negotiation-reject" title="رفض" icon="close" variant="danger" style={{ flex: 1 }} loading={busy === "reject"} onPress={() => respond("reject")} />}
            </View>
          </View>
        )}

        {counter && (
          <View style={s.card}>
            <Txt weight="bold" size={15} color={colors.brand}>
              عرضك المقابل
            </Txt>
            <TermsForm d={counter} onChange={setCounter} prefix="negotiation-counter" />
            <View style={{ flexDirection: L.ROW, gap: 8 }}>
              <Button testID="negotiation-counter-send" title="إرسال" icon="send-outline" style={{ flex: 1 }} loading={busy === "counter"} onPress={() => respond("counter")} />
              <Button testID="negotiation-counter-cancel" title="إلغاء" variant="ghost" onPress={() => setCounter(null)} />
            </View>
          </View>
        )}

        {role === "user" && n.status === "agreed" && (
          <View style={s.card}>
            <Txt weight="bold" size={15}>
              تم الاتفاق على {sar(last.price)}
            </Txt>
            <Txt size={13} color={colors.onSurfaceSecondary}>
              ادفع الآن ليتم تفعيل اشتراكك فوراً.
            </Txt>
            <Button testID="negotiation-pay" title={`ادفع ${sar(last.price)}`} icon="credit-card-outline" loading={busy === "pay"} onPress={pay} />
          </View>
        )}
        {role === "venue" && n.status === "agreed" && (
          <Txt size={13} color={colors.success} style={{ textAlign: "center" }}>
            تم الاتفاق — بانتظار دفع اللاعب
          </Txt>
        )}
        {n.status === "paid" && (
          <Button testID="negotiation-open-subscriptions" title={role === "user" ? "عرض اشتراكاتي" : "تم تفعيل الاشتراك"} icon="card-account-details-star-outline" variant="secondary" onPress={() => role === "user" && router.push("/subscriptions")} />
        )}
        {role === "user" && (n.status === "open" || n.status === "agreed") && (
          <Button testID="negotiation-withdraw" title="الانسحاب من التفاوض" variant="ghost" loading={busy === "withdraw"} onPress={() => respond("withdraw")} />
        )}
      </KeyboardAwareScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  bubble: { maxWidth: "85%", gap: 2, padding: 12, borderRadius: 16, borderWidth: 1 },
  mine: { alignSelf: (!!I18nManager.isRTL !== isEn()) ? "flex-start" : "flex-end", backgroundColor: c.brandTertiary, borderColor: c.brand },
  theirs: { alignSelf: (!!I18nManager.isRTL !== isEn()) ? "flex-end" : "flex-start", backgroundColor: c.surfaceSecondary, borderColor: c.border },
  card: { gap: 10, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: c.borderStrong, backgroundColor: c.surfaceSecondary },
}));
