import { useQuery } from "@tanstack/react-query";
import { isEn } from "@/src/i18n";
import { AdSlot } from "@/src/components/Ads";
import { Image } from "expo-image";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, RefreshControl, ScrollView, View } from "react-native";

import { api, Category, fileUrl, Product, Storefront } from "@/src/api";
import { useAuth } from "@/src/auth";
import { useCart } from "@/src/cart";
import { PartnerCard } from "@/src/components/PartnerCard";
import { ProductCard } from "@/src/components/ProductCard";
import { ProductGrid, SportChips } from "@/src/components/StoreBits";
import { makeStyles, useTheme } from "@/src/theme";
import { Button, EmptyState, HScroll, Icon, IconName, Loader, ScreenBackground, ScreenHeader, Txt, L } from "@/src/ui";

type Home = { categories: Category[]; partners: Storefront[]; brand: Product[]; latest: Product[] };

function SectionTitle({ title, onAll, testID }: { title: string; onAll?: () => void; testID: string }) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: L.ROW, alignItems: "center", justifyContent: "space-between" }}>
      <Txt weight="bold" size={18} color={colors.brand}>
        {title}
      </Txt>
      {onAll && (
        <Pressable testID={testID} onPress={onAll} hitSlop={8} style={{ flexDirection: L.ROW, alignItems: "center", minHeight: 44 }}>
          <Txt weight="semi" size={13} color={colors.onSurfaceSecondary}>
            عرض الكل
          </Txt>
          <Icon name={isEn() ? "chevron-right" : "chevron-left"} size={18} color={colors.onSurfaceSecondary} />
        </Pressable>
      )}
    </View>
  );
}

export default function Store() {
  const { colors } = useTheme();
  const s = useStyles();
  const { user, refresh } = useAuth();
  const { count } = useCart();
  const [sport, setSport] = useState("");
  const home = useQuery({ queryKey: ["store-home"], queryFn: () => api<Home>("/store/home") });
  const bySport = useQuery({ queryKey: ["products", "sport", sport], queryFn: () => api<Product[]>(`/products?sport=${sport}`), enabled: !!sport });
  useFocusEffect(
    useCallback(() => {
      home.refetch();
      refresh();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []),
  );
  if (!user) return null;
  const d = home.data;

  const roleAction =
    user.role === "owner"
      ? { label: "إدارة المتجر", icon: "shield-crown-outline" as IconName, href: "/admin" as const, id: "store-admin-button" }
      : user.role === "partner"
        ? { label: "لوحة الشريك", icon: "view-dashboard-outline" as IconName, href: "/partner/dashboard" as const, id: "store-partner-dashboard-button" }
        : { label: "انضم كشريك", icon: "handshake-outline" as IconName, href: "/partner/apply" as const, id: "store-apply-partner-button" };

  const soon = (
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
  );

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
          <Icon name={isEn() ? "chevron-right" : "chevron-left"} size={20} color={colors.muted} />
        </Pressable>
        <SportChips sport={sport} onChange={setSport} />
      </View>
      {home.isLoading ? (
        <Loader />
      ) : (
        <ScrollView
          testID="store-home"
          contentContainerStyle={{ padding: 16, gap: 18, paddingBottom: 24 }}
          refreshControl={<RefreshControl refreshing={home.isRefetching} onRefresh={() => { home.refetch(); if (sport) bySport.refetch(); }} tintColor={colors.brand} />}
        >
          <AdSlot placement="store" game={sport ?? ""} />
          {sport ? (
            bySport.isLoading ? (
              <Loader />
            ) : bySport.data?.length ? (
              <ProductGrid items={bySport.data} testID="store-sport-products" />
            ) : (
              <EmptyState testID="store-empty-filtered" icon="shopping-search" title="لا توجد منتجات لهذه الرياضة حالياً" />
            )
          ) : (
            <>
              <SectionTitle title="التصنيفات" testID="store-categories-title" />
              <View style={s.catGrid} testID="store-categories">
                {(d?.categories ?? []).map((c) => (
                  <Pressable key={c.id} testID={`store-cat-${c.key}`} onPress={() => router.push(`/store/list?category=${c.key}&title=${encodeURIComponent(c.name)}`)} style={({ pressed }) => [s.cat, { transform: [{ scale: pressed ? 0.96 : 1 }] }]}>
                    {c.image ? (
                      <Image source={{ uri: fileUrl(c.image) }} style={s.catImg} contentFit="cover" />
                    ) : (
                      <View style={s.catIcon}>
                        <Icon name={c.icon as IconName} size={24} color={colors.brand} />
                      </View>
                    )}
                    <Txt weight="semi" size={11} numberOfLines={2} style={{ textAlign: "center", lineHeight: 16 }}>
                      {c.name}
                    </Txt>
                  </Pressable>
                ))}
              </View>

              <SectionTitle title="الشركات" testID="store-partners-all" onAll={d?.partners.length ? () => router.push("/store/partners") : undefined} />
              {d?.partners.length ? (
                <HScroll contentContainerStyle={{ gap: 12 }} testID="store-partners-row">
                  {d.partners.map((p) => (
                    <PartnerCard key={p.id} p={p} />
                  ))}
                </HScroll>
              ) : (
                <Txt size={13} color={colors.muted}>
                  لا توجد شركات شريكة بعد
                </Txt>
              )}

              <SectionTitle title="براند لعبتنا" testID="store-brand-all" onAll={() => router.push(`/store/list?source=brand&title=${encodeURIComponent("براند لعبتنا")}`)} />
              {d?.brand.length ? (
                <HScroll contentContainerStyle={{ gap: 12 }} testID="store-brand-row">
                  {d.brand.map((p) => (
                    <View key={p.id} style={{ width: 160 }}>
                      <ProductCard p={p} />
                    </View>
                  ))}
                </HScroll>
              ) : (
                <View style={s.brandSoon} testID="store-brand-empty">
                  <Icon name="crown-outline" size={22} color={colors.brand} />
                  <Txt size={13} color={colors.onSurfaceSecondary} style={{ flex: 1 }}>
                    منتجات براند لعبتنا الحصرية قريباً
                  </Txt>
                </View>
              )}

              <SectionTitle title="وصل حديثاً" testID="store-latest-title" />
              {d?.latest.length ? <ProductGrid items={d.latest} testID="products-list" /> : soon}
            </>
          )}
        </ScrollView>
      )}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  chrome: { gap: 4, paddingTop: 4, backgroundColor: c.header, borderBottomWidth: 1, borderBottomColor: c.border },
  iconBtn: { width: 44, height: 44, borderRadius: 12, backgroundColor: c.surfaceSecondary, borderWidth: 1, borderColor: c.border, alignItems: "center", justifyContent: "center" },
  badge: { position: "absolute", top: -4, left: -4, minWidth: 20, height: 20, borderRadius: 10, backgroundColor: c.brandPrimary, borderWidth: 1, borderColor: c.brand, alignItems: "center", justifyContent: "center", paddingHorizontal: 4 },
  roleBar: { flexDirection: L.ROW, alignItems: "center", gap: 10, marginHorizontal: 16, paddingHorizontal: 14, height: 48, borderRadius: 12, backgroundColor: c.brandTertiary, borderWidth: 1, borderColor: c.border },
  catGrid: { flexDirection: L.ROW, flexWrap: "wrap", gap: 8 },
  cat: { width: "23.5%", alignItems: "center", gap: 6, paddingVertical: 10, paddingHorizontal: 4, borderRadius: 14, borderWidth: 1, borderColor: c.border, backgroundColor: c.surfaceSecondary, minHeight: 104 },
  catIcon: { width: 48, height: 48, borderRadius: 14, backgroundColor: c.brandTertiary, borderWidth: 1, borderColor: c.borderStrong, alignItems: "center", justifyContent: "center" },
  catImg: { width: 48, height: 48, borderRadius: 14 },
  brandSoon: { flexDirection: L.ROW, alignItems: "center", gap: 10, padding: 14, borderRadius: 14, borderWidth: 1, borderColor: c.borderStrong, backgroundColor: c.brandTertiary },
  soon: { padding: 24, gap: 8, alignItems: "center", backgroundColor: c.surfaceSecondary, borderRadius: 20, borderWidth: 1, borderColor: c.borderStrong },
}));
