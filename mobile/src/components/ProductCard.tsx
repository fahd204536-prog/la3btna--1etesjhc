import { Image } from "expo-image";
import { router } from "expo-router";
import { Pressable, View } from "react-native";

import { fileUrl, Product } from "@/src/api";
import { sar } from "@/src/cart";
import { makeStyles, useTheme } from "@/src/theme";
import { Icon, Txt, L } from "@/src/ui";

export function ProductCard({ p }: { p: Product }) {
  const { colors } = useTheme();
  const s = useStyles();
  const brand = p.source === "brand";
  return (
    <Pressable testID={`product-card-${p.id}`} onPress={() => router.push(`/product/${p.id}`)} style={({ pressed }) => [s.card, { transform: [{ scale: pressed ? 0.97 : 1 }] }]}>
      <View style={s.imgWrap}>
        <Image source={{ uri: fileUrl(p.images[0]) }} style={s.img} contentFit="cover" transition={200} />
        {p.discount_percent > 0 && (
          <View style={s.discount} testID={`product-discount-${p.id}`}>
            <Txt weight="bold" size={11} color={colors.onBrandPrimary}>
              خصم {p.discount_percent}%
            </Txt>
          </View>
        )}
        {p.stock <= 0 && (
          <View style={s.soldOut}>
            <Txt weight="bold" size={12} color={colors.onSurface} style={{ textAlign: "center" }}>
              نفدت الكمية
            </Txt>
          </View>
        )}
      </View>
      <View style={{ padding: 10, gap: 2 }}>
        <View style={{ flexDirection: L.ROW, alignItems: "center", gap: 4 }}>
          <Icon name={brand ? "crown" : "storefront-outline"} size={12} color={colors.brand} />
          <Txt weight="semi" size={11} color={colors.brand} numberOfLines={1} style={{ flex: 1 }}>
            {p.partner_name}
          </Txt>
        </View>
        <Txt weight="bold" size={14} numberOfLines={2} style={{ minHeight: 44 }}>
          {p.name}
        </Txt>
        <View style={{ flexDirection: L.ROW, alignItems: "baseline", gap: 6 }}>
          <Txt weight="bold" size={15} color={colors.onSurface}>
            {sar(p.final_price)}
          </Txt>
          {p.discount_percent > 0 && (
            <Txt size={12} color={colors.muted} style={{ textDecorationLine: "line-through" }}>
              {sar(p.price)}
            </Txt>
          )}
        </View>
      </View>
    </Pressable>
  );
}

const useStyles = makeStyles((c) => ({
  card: { flex: 1, backgroundColor: c.surfaceSecondary, borderRadius: 16, borderWidth: 1, borderColor: c.border, overflow: "hidden" },
  imgWrap: { aspectRatio: 1, backgroundColor: c.surfaceTertiary },
  img: { width: "100%", height: "100%" },
  discount: { position: "absolute", top: 8, right: 8, backgroundColor: c.brandPrimary, borderRadius: 999, paddingHorizontal: 8, height: 24, justifyContent: "center", borderWidth: 1, borderColor: c.brand },
  soldOut: { position: "absolute", bottom: 0, left: 0, right: 0, backgroundColor: c.scrim, paddingVertical: 6 },
}));
