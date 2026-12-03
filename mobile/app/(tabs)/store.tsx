import { useQuery } from "@tanstack/react-query";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { FlatList, Pressable, RefreshControl, View } from "react-native";

import { api, Product } from "@/src/api";
import { useAuth } from "@/src/auth";
import { CATEGORIES, useCart } from "@/src/cart";
import { ProductCard } from "@/src/components/ProductCard";
import { makeStyles, useTheme } from "@/src/theme";
import { Button, Chip, EmptyState, HScroll, Icon, IconName, Loader, ROW, ScreenBackground, ScreenHeader, Segmented, Txt } from "@/src/ui";

export default function Store() {
  const { colors } = useTheme();
  const s = useStyles();
  const { user, refresh } = useAuth();
  const { count } = useCart();
  const [source, setSource] = useState<"" | "brand" | "partner">("");
  const [category, setCategory] = useState("");
  const q = useQuery({
    queryKey: ["products", source, category],
    queryFn: () => api<Product[]>(`/products?${new URLSearchParams({ ...(source && { source }), ...(category && { category }) })}`),
  });
  useFocusEffect(
    useCallback(() => {
      q.refetch();
      refresh();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []),
  );
  if (!user) return null;
  const filtered = !!(source || category);

  const roleAction =
    user.role === "owner"
      ? { label: "إدارة المتجر", icon: "shield-crown-outline" as IconName, href: "/admin" as const, id: "store-admin-button" }
      : user.role === "partner"
        ? { label: "لوحة الشريك", icon: "view-dashboard-outline" as IconName, href: "/partner/dashboard" as const, id: "store-partner-dashboard-button" }
        : { label: "انضم كشريك", icon: "handshake-outline" as IconName, href: "/partner/apply" as const, id: "store-apply-partner-button" };

  return (
    <View style={s.root}>
      <ScreenBackground variant="silk" />
      <ScreenHeader
        title="متجر لعبتنا"
        subtitle="براند لعبتنا والمتاجر الشريكة"
        left={
          <Pressable testID="store-cart-button" onPress={() => router.push("/cart")} style={s.iconBtn}>
            <Icon name="cart-outline" size={22} color={colors.brand} />
            {count > 0 && (
              <View style={s.badge}>
                <Txt weight="bold" size={10} color={colors.onBrandPrimary} testID="store-cart-count">
                  {count}
                </Txt>
              </View>
            )}
          </Pressable>
        }
      />
      <View style={s.chrome}>
        <Pressable testID={roleAction.id} onPress={() => router.push(roleAction.href)} style={s.roleBar}>
          <Icon name={roleAction.icon} size={20} color={colors.brand} />
          <Txt weight="semi" size={13} style={{ flex: 1 }}>
            {roleAction.label}
          </Txt>
          <Icon name="chevron-left" size={20} color={colors.muted} />
        </Pressable>
        <View style={{ paddingHorizontal: 16 }}>
          <Segmented
            testID="store-source"
            value={source}
            onChange={setSource}
            options={[
              { key: "", label: "الكل" },
              { key: "brand", label: "براند لعبتنا" },
              { key: "partner", label: "المتاجر الشريكة" },
            ]}
          />
        </View>
        <HScroll style={{ height: 56, flexGrow: 0 }} contentContainerStyle={{ gap: 8, paddingHorizontal: 16, alignItems: "center" }}>
          <Chip testID="store-cat-all" label="كل التصنيفات" selected={!category} onPress={() => setCategory("")} />
          {CATEGORIES.map((c) => (
            <Chip key={c.key} testID={`store-cat-${c.key}`} label={c.name} icon={c.icon as IconName} selected={category === c.key} onPress={() => setCategory(c.key)} />
          ))}
        </HScroll>
      </View>
      {q.isLoading ? (
        <Loader />
      ) : (
        <FlatList
          testID="products-list"
          data={q.data}
          keyExtractor={(p) => p.id}
          numColumns={2}
          columnWrapperStyle={{ gap: 12, flexDirection: ROW }}
          contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 24 }}
          refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => { q.refetch(); }} tintColor={colors.brand} />}
          renderItem={({ item }) => (
            <View style={{ flex: 1, maxWidth: "50%" }}>
              <ProductCard p={item} />
            </View>
          )}
          ListEmptyComponent={
            filtered ? (
              <EmptyState testID="store-empty-filtered" icon="shopping-search" title="لا توجد منتجات هنا حالياً" />
            ) : (
              <View style={s.soon} testID="store-empty">
                <Icon name="crown" size={40} color={colors.brand} />
                <Txt weight="bold" size={22} style={{ textAlign: "center", lineHeight: 34 }}>
                  المتجر قريباً
                </Txt>
                <Txt weight="semi" size={15} color={colors.brand} style={{ textAlign: "center" }}>
                  كن من أوائل الشركاء
                </Txt>
                <Txt size={13} color={colors.onSurfaceSecondary} style={{ textAlign: "center" }}>
                  متاجر رياضية، أندية، ملاعب، مصانع ومستثمرون — اعرض منتجاتك لمجتمع لعبتنا بخصومات حصرية.
                </Txt>
                {user.role === "user" && (
                  <Button testID="store-empty-apply-button" title="انضم كشريك" icon="handshake-outline" onPress={() => router.push("/partner/apply")} style={{ alignSelf: "stretch", marginTop: 8 }} />
                )}
              </View>
            )
          }
        />
      )}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  chrome: { gap: 8, paddingTop: 4, backgroundColor: c.header, borderBottomWidth: 1, borderBottomColor: c.border },
  iconBtn: { width: 44, height: 44, borderRadius: 12, backgroundColor: c.surfaceSecondary, borderWidth: 1, borderColor: c.border, alignItems: "center", justifyContent: "center" },
  badge: { position: "absolute", top: -4, left: -4, minWidth: 20, height: 20, borderRadius: 10, backgroundColor: c.brandPrimary, borderWidth: 1, borderColor: c.brand, alignItems: "center", justifyContent: "center", paddingHorizontal: 4 },
  roleBar: { flexDirection: ROW, alignItems: "center", gap: 10, marginHorizontal: 16, paddingHorizontal: 14, height: 48, borderRadius: 12, backgroundColor: c.brandTertiary, borderWidth: 1, borderColor: c.border },
  soon: { margin: 8, marginTop: 24, padding: 24, gap: 8, alignItems: "center", backgroundColor: c.surfaceSecondary, borderRadius: 20, borderWidth: 1, borderColor: c.borderStrong },
}));
