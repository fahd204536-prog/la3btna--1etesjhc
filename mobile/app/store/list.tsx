import { useQuery } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { FlatList, RefreshControl, View } from "react-native";

import { api, Product } from "@/src/api";
import { ProductCard } from "@/src/components/ProductCard";
import { SportChips } from "@/src/components/StoreBits";
import { makeStyles, useTheme } from "@/src/theme";
import { EmptyState, Loader, ScreenBackground, ScreenHeader, L } from "@/src/ui";

export default function StoreList() {
  const { category, source, title } = useLocalSearchParams<{ category?: string; source?: string; title?: string }>();
  const { colors } = useTheme();
  const s = useStyles();
  const [sport, setSport] = useState("");
  const q = useQuery({
    queryKey: ["products", "list", category, source, sport],
    queryFn: () => api<Product[]>(`/products?${new URLSearchParams({ ...(category && { category }), ...(source && { source }), ...(sport && { sport }) })}`),
  });
  return (
    <View style={s.root}>
      <ScreenBackground variant="silk" />
      <ScreenHeader title={title || "المنتجات"} subtitle={source === "brand" ? "منتجات حصرية من لعبتنا" : undefined} onBack={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)/store"))} />
      <View style={s.chrome}>
        <SportChips sport={sport} onChange={setSport} />
      </View>
      {q.isLoading ? (
        <Loader />
      ) : (
        <FlatList
          testID="store-list"
          data={q.data}
          keyExtractor={(p) => p.id}
          numColumns={2}
          columnWrapperStyle={{ gap: 12, flexDirection: L.ROW }}
          contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 32 }}
          refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => { q.refetch(); }} tintColor={colors.brand} />}
          renderItem={({ item }) => (
            <View style={{ flex: 1, maxWidth: "50%" }}>
              <ProductCard p={item} />
            </View>
          )}
          ListEmptyComponent={<EmptyState testID="store-list-empty" icon="shopping-search" title="لا توجد منتجات هنا حالياً" subtitle="ترقب منتجات جديدة قريباً" />}
        />
      )}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  chrome: { backgroundColor: c.header, borderBottomWidth: 1, borderBottomColor: c.border },
}));
