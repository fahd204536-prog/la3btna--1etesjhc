import { useQuery } from "@tanstack/react-query";
import { Image } from "expo-image";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Dimensions, Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, fileUrl, Product } from "@/src/api";
import { sar, useCart } from "@/src/cart";
import { makeStyles, useTheme } from "@/src/theme";
import { useToast } from "@/src/toast";
import { Badge, Button, Chip, EmptyState, HScroll, Icon, Loader, ScreenBackground, ScreenHeader, Txt, L } from "@/src/ui";

const W = Math.min(Dimensions.get("window").width, 600);

export default function ProductScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors } = useTheme();
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const cart = useCart();
  const q = useQuery({ queryKey: ["product", id], queryFn: () => api<Product>(`/products/${id}`) });
  const [size, setSize] = useState("");
  const [qty, setQty] = useState(1);
  const [page, setPage] = useState(0);
  const back = () => (router.canGoBack() ? router.back() : router.replace("/(tabs)/store"));

  if (q.isLoading) return <View style={s.root}><Loader /></View>;
  const p = q.data;
  if (!p)
    return (
      <View style={s.root}>
        <ScreenHeader title="المنتج" onBack={back} />
        <EmptyState icon="alert-circle-outline" title="المنتج غير متاح" testID="product-error" />
      </View>
    );

  const out = p.stock <= 0;
  const add = () => {
    if (p.sizes.length && !size) return toast("اختر المقاس أولاً", "error");
    cart.add(p, size, qty);
    toast("تمت الإضافة إلى السلة");
  };

  return (
    <View style={s.root}>
      <ScreenBackground variant="silk" />
      <ScrollView contentContainerStyle={{ paddingBottom: 110 + insets.bottom }}>
        <View>
          <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false} onMomentumScrollEnd={(e) => setPage(Math.round(e.nativeEvent.contentOffset.x / W))}>
            {p.images.map((img, i) => (
              <Image key={i} source={{ uri: fileUrl(img) }} style={{ width: W, height: W }} contentFit="cover" testID={`product-image-${i}`} />
            ))}
          </ScrollView>
          <View style={[s.topBar, { top: insets.top + 8 }]}>
            <Pressable testID="product-back-button" onPress={back} style={s.iconBtn}>
              <Icon name="arrow-right" size={22} color={colors.onSurface} />
            </Pressable>
            <Pressable testID="product-cart-button" onPress={() => router.push("/cart")} style={s.iconBtn}>
              <Icon name="cart-outline" size={22} color={colors.brand} />
            </Pressable>
          </View>
          {p.images.length > 1 && (
            <View style={s.dots}>
              {p.images.map((_, i) => (
                <View key={i} style={[s.dot, i === page && { backgroundColor: colors.brand, width: 18 }]} />
              ))}
            </View>
          )}
        </View>

        <View style={{ padding: 16, gap: 14 }}>
          <View style={{ flexDirection: L.ROW, gap: 8, flexWrap: "wrap" }}>
            <Badge label={p.partner_name} color={colors.brand} testID="product-partner" />
            <Badge label={p.category_name} color={colors.onSurfaceSecondary} />
          </View>
          <Txt weight="bold" size={22} style={{ lineHeight: 34 }} testID="product-name">
            {p.name}
          </Txt>
          <View style={{ flexDirection: L.ROW, alignItems: "baseline", gap: 10 }}>
            <Txt weight="bold" size={24} color={colors.brand} testID="product-price">
              {sar(p.final_price)}
            </Txt>
            {p.discount_percent > 0 && (
              <>
                <Txt size={15} color={colors.muted} style={{ textDecorationLine: "line-through" }}>
                  {sar(p.price)}
                </Txt>
                <Badge label={`خصم ${p.discount_percent}%`} color={colors.error} />
              </>
            )}
          </View>
          {p.description ? (
            <Txt size={14} color={colors.onSurfaceSecondary}>
              {p.description}
            </Txt>
          ) : null}

          {p.sizes.length > 0 && (
            <View style={{ gap: 8 }}>
              <Txt weight="bold" size={15}>
                المقاس
              </Txt>
              <HScroll contentContainerStyle={{ gap: 8 }}>
                {p.sizes.map((sz) => (
                  <Chip key={sz} tall testID={`product-size-${sz}`} label={sz} selected={size === sz} onPress={() => setSize(sz)} />
                ))}
              </HScroll>
            </View>
          )}

          <View style={{ flexDirection: L.ROW, alignItems: "center", justifyContent: "space-between" }}>
            <Txt weight="bold" size={15}>
              الكمية
            </Txt>
            <View style={s.stepper}>
              <Pressable testID="product-qty-decrease" onPress={() => setQty(Math.max(1, qty - 1))} style={s.stepBtn}>
                <Icon name="minus" size={20} color={colors.onSurface} />
              </Pressable>
              <Txt weight="bold" size={18} testID="product-qty" style={{ minWidth: 32, textAlign: "center" }}>
                {qty}
              </Txt>
              <Pressable testID="product-qty-increase" onPress={() => setQty(Math.min(p.stock, qty + 1))} style={s.stepBtn}>
                <Icon name="plus" size={20} color={colors.onSurface} />
              </Pressable>
            </View>
          </View>
          <Txt size={12} color={out ? colors.error : colors.muted}>
            {out ? "نفدت الكمية" : `متوفر: ${p.stock}`}
          </Txt>
        </View>
      </ScrollView>
      <View style={[s.footer, { paddingBottom: insets.bottom + 12 }]}>
        <Button testID="product-add-to-cart" title={out ? "نفدت الكمية" : `أضف للسلة • ${sar(p.final_price * qty)}`} icon="cart-plus" disabled={out} onPress={add} />
      </View>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  topBar: { position: "absolute", left: 16, right: 16, flexDirection: L.ROW, justifyContent: "space-between" },
  iconBtn: { width: 44, height: 44, borderRadius: 12, backgroundColor: c.header, borderWidth: 1, borderColor: c.border, alignItems: "center", justifyContent: "center" },
  dots: { position: "absolute", bottom: 12, alignSelf: "center", flexDirection: "row", gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: c.onSurfaceSecondary },
  stepper: { flexDirection: L.ROW, alignItems: "center", gap: 12, backgroundColor: c.surfaceSecondary, borderRadius: 12, borderWidth: 1, borderColor: c.border, padding: 4 },
  stepBtn: { width: 44, height: 44, borderRadius: 10, backgroundColor: c.surfaceTertiary, alignItems: "center", justifyContent: "center" },
  footer: { position: "absolute", bottom: 0, left: 0, right: 0, paddingHorizontal: 16, paddingTop: 12, backgroundColor: c.header, borderTopWidth: 1, borderTopColor: c.border },
}));
