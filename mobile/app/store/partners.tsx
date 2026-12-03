import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { FlatList, View } from "react-native";

import { api, Storefront } from "@/src/api";
import { PartnerCard } from "@/src/components/PartnerCard";
import { makeStyles } from "@/src/theme";
import { EmptyState, Loader, ScreenBackground, ScreenHeader, L } from "@/src/ui";

export default function Partners() {
  const s = useStyles();
  const q = useQuery({ queryKey: ["store-partners"], queryFn: () => api<Storefront[]>("/store/partners") });
  return (
    <View style={s.root}>
      <ScreenBackground variant="silk" />
      <ScreenHeader title="الشركات" subtitle="شركاؤنا المعتمدون بخصومات حصرية" onBack={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)/store"))} />
      {q.isLoading ? (
        <Loader />
      ) : (
        <FlatList
          testID="partners-grid"
          data={q.data}
          keyExtractor={(p) => p.id}
          numColumns={2}
          columnWrapperStyle={{ gap: 12, flexDirection: L.ROW }}
          contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 32 }}
          renderItem={({ item }) => (
            <View style={{ flex: 1, maxWidth: "50%" }}>
              <PartnerCard p={item} width="100%" />
            </View>
          )}
          ListEmptyComponent={<EmptyState testID="partners-empty" icon="handshake-outline" title="لا توجد شركات شريكة بعد" />}
        />
      )}
    </View>
  );
}

const useStyles = makeStyles((c) => ({ root: { flex: 1, backgroundColor: c.surface } }));
