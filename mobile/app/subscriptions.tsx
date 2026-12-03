import { useQuery } from "@tanstack/react-query";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useState } from "react";
import { RefreshControl, ScrollView, View } from "react-native";

import { api, Negotiation, Subscription } from "@/src/api";
import { NegotiationRow, SubscriptionCard } from "@/src/components/SubscriptionCards";
import { makeStyles, useTheme } from "@/src/theme";
import { EmptyState, Loader, ScreenBackground, ScreenHeader, Segmented } from "@/src/ui";

export default function MySubscriptions() {
  const { colors } = useTheme();
  const s = useStyles();
  const params = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<"subs" | "negs">(params.tab === "negs" ? "negs" : "subs");
  const subs = useQuery({ queryKey: ["my-subscriptions"], queryFn: () => api<Subscription[]>("/subscriptions/mine") });
  const negs = useQuery({ queryKey: ["my-negotiations"], queryFn: () => api<Negotiation[]>("/negotiations/mine") });
  useFocusEffect(
    useCallback(() => {
      subs.refetch();
      negs.refetch();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []),
  );
  const waiting = (negs.data ?? []).filter((n) => (n.status === "open" && n.awaiting === "user") || n.status === "agreed").length;
  return (
    <View style={s.root}>
      <ScreenBackground variant="silk" />
      <ScreenHeader title="اشتراكاتي" subtitle="اشتراكات الملاعب والمفاوضات" onBack={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)/profile"))} />
      <View style={{ paddingHorizontal: 16, paddingBottom: 8 }}>
        <Segmented
          testID="subscriptions-tabs"
          value={tab}
          onChange={setTab}
          options={[
            { key: "subs", label: "اشتراكاتي" },
            { key: "negs", label: "مفاوضاتي", badge: waiting },
          ]}
        />
      </View>
      <ScrollView
        contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 32 }}
        refreshControl={<RefreshControl refreshing={subs.isRefetching || negs.isRefetching} onRefresh={() => { subs.refetch(); negs.refetch(); }} tintColor={colors.brand} />}
      >
        {tab === "subs" ? (
          subs.isLoading ? (
            <Loader />
          ) : subs.data?.length ? (
            subs.data.map((x) => <SubscriptionCard key={x.id} s={x} />)
          ) : (
            <EmptyState testID="my-subscriptions-empty" icon="card-account-details-outline" title="لا توجد اشتراكات بعد" subtitle="اشترك في باقة ملعب أو تفاوض على سعر يناسبك" />
          )
        ) : negs.isLoading ? (
          <Loader />
        ) : negs.data?.length ? (
          negs.data.map((n) => <NegotiationRow key={n.id} n={n} side="user" />)
        ) : (
          <EmptyState testID="my-negotiations-empty" icon="handshake-outline" title="لا توجد مفاوضات بعد" />
        )}
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({ root: { flex: 1, backgroundColor: c.surface } }));
