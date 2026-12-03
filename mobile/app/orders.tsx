import { useQuery } from "@tanstack/react-query";
import { router, useFocusEffect } from "expo-router";
import { useCallback } from "react";
import { FlatList, RefreshControl, View } from "react-native";

import { api, Order } from "@/src/api";
import { OrderCard } from "@/src/components/OrderCard";
import { makeStyles, useTheme } from "@/src/theme";
import { Button, EmptyState, Loader, ScreenBackground, ScreenHeader } from "@/src/ui";

export default function MyOrders() {
  const { colors } = useTheme();
  const s = useStyles();
  const q = useQuery({ queryKey: ["my-orders"], queryFn: () => api<Order[]>("/orders/mine") });
  useFocusEffect(
    useCallback(() => {
      q.refetch();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []),
  );
  return (
    <View style={s.root}>
      <ScreenBackground variant="silk" />
      <ScreenHeader title="طلباتي" onBack={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)/profile"))} />
      {q.isLoading ? (
        <Loader />
      ) : (
        <FlatList
          testID="my-orders-list"
          data={q.data}
          keyExtractor={(o) => o.id}
          contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 32 }}
          refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => { q.refetch(); }} tintColor={colors.brand} />}
          renderItem={({ item }) => <OrderCard o={item} />}
          ListEmptyComponent={
            <EmptyState
              testID="my-orders-empty"
              icon="package-variant"
              title="لا توجد طلبات بعد"
              action={<Button testID="my-orders-store-button" title="تصفح المتجر" small onPress={() => router.replace("/(tabs)/store")} style={{ marginTop: 8 }} />}
            />
          }
        />
      )}
    </View>
  );
}

const useStyles = makeStyles((c) => ({ root: { flex: 1, backgroundColor: c.surface } }));
