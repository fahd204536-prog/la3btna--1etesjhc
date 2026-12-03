import { useQuery } from "@tanstack/react-query";
import { isEn } from "@/src/i18n";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { router, useLocalSearchParams } from "expo-router";
import { FlatList, Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, fileUrl, Product, Storefront } from "@/src/api";
import { ProductCard } from "@/src/components/ProductCard";
import { makeStyles, useTheme } from "@/src/theme";
import { Badge, EmptyState, Icon, Loader, Txt, L } from "@/src/ui";

export default function PartnerStorefront() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors } = useTheme();
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const p = useQuery({ queryKey: ["storefront", id], queryFn: () => api<Storefront>(`/store/partners/${id}`) });
  const products = useQuery({ queryKey: ["products", "partner", id], queryFn: () => api<Product[]>(`/products?partner=${id}`) });
  if (p.isLoading) return <View style={s.root}><Loader /></View>;
  if (!p.data) return <View style={s.root}><EmptyState testID="storefront-missing" icon="storefront-outline" title="الشريك غير موجود" /></View>;
  const sf = p.data;
  return (
    <View style={s.root}>
      <FlatList
        testID="storefront"
        data={products.data ?? []}
        keyExtractor={(x) => x.id}
        numColumns={2}
        columnWrapperStyle={{ gap: 12, flexDirection: L.ROW, paddingHorizontal: 16 }}
        contentContainerStyle={{ gap: 12, paddingBottom: insets.bottom + 24 }}
        ListHeaderComponent={
          <View style={{ gap: 12 }}>
            <View style={s.cover}>
              {sf.cover ? <Image source={{ uri: fileUrl(sf.cover) }} style={StyleSheet.absoluteFill} contentFit="cover" /> : null}
              <LinearGradient colors={["rgba(14,12,13,0.3)", "rgba(14,12,13,0.95)"]} style={StyleSheet.absoluteFill} />
              <Pressable testID="header-back-button" onPress={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)/store"))} style={[s.back, { top: insets.top + 8 }]}>
                <Icon name={isEn() ? "arrow-left" : "arrow-right"} size={24} color={colors.onSurface} />
              </Pressable>
              <View style={s.coverRow}>
                <View style={s.logo}>
                  {sf.logo ? <Image source={{ uri: fileUrl(sf.logo) }} style={{ width: "100%", height: "100%" }} contentFit="cover" /> : <Icon name="storefront-outline" size={30} color={colors.brand} />}
                </View>
                <View style={{ flex: 1, gap: 4 }}>
                  <Txt weight="bold" size={22} testID="storefront-name">
                    {sf.company_name}
                  </Txt>
                  <View style={{ flexDirection: L.ROW, gap: 6 }}>
                    <Badge label={sf.business_type} color={colors.brand} />
                    {sf.discount_percent > 0 && <Badge label={`خصومات الشراكة حتى ${sf.discount_percent}%`} color={colors.success} testID="storefront-discount" />}
                  </View>
                </View>
              </View>
            </View>
            <View style={{ paddingHorizontal: 16, gap: 6 }}>
              <Txt size={14} color={colors.onSurfaceSecondary} testID="storefront-description">
                {sf.description}
              </Txt>
              <Txt weight="bold" size={18} color={colors.brand} style={{ marginTop: 6 }}>
                منتجات {sf.company_name} ({sf.products_count})
              </Txt>
            </View>
          </View>
        }
        renderItem={({ item }) => (
          <View style={{ flex: 1, maxWidth: "50%" }}>
            <ProductCard p={item} />
          </View>
        )}
        ListEmptyComponent={products.isLoading ? <Loader /> : <EmptyState testID="storefront-empty" icon="package-variant-closed" title="لا توجد منتجات بعد" subtitle="سيضيف الشريك منتجاته قريباً" />}
      />
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  cover: { height: 240, justifyContent: "flex-end", backgroundColor: c.brandTertiary },
  back: { position: "absolute", ...(isEn() ? { left: 16 } : { right: 16 }), width: 44, height: 44, borderRadius: 12, backgroundColor: c.scrim, alignItems: "center", justifyContent: "center" },
  coverRow: { flexDirection: L.ROW, alignItems: "center", gap: 12, padding: 16 },
  logo: { width: 64, height: 64, borderRadius: 32, overflow: "hidden", borderWidth: 2, borderColor: c.brand, backgroundColor: c.surfaceTertiary, alignItems: "center", justifyContent: "center" },
}));
