import { Image } from "expo-image";
import { router } from "expo-router";
import { DimensionValue, Pressable, StyleSheet, View } from "react-native";

import { fileUrl, Storefront } from "@/src/api";
import { makeStyles, useTheme } from "@/src/theme";
import { Icon, ROW, Txt } from "@/src/ui";

export function PartnerCard({ p, width = 220 }: { p: Storefront; width?: DimensionValue }) {
  const { colors } = useTheme();
  const s = useStyles();
  return (
    <Pressable testID={`partner-card-${p.id}`} onPress={() => router.push(`/store/partner/${p.id}`)} style={({ pressed }) => [s.card, { width, transform: [{ scale: pressed ? 0.97 : 1 }] }]}>
      <View style={s.cover}>
        {p.cover ? <Image source={{ uri: fileUrl(p.cover) }} style={StyleSheet.absoluteFill} contentFit="cover" /> : <Icon name="storefront-outline" size={40} color={colors.brand} />}
        {p.discount_percent > 0 && (
          <View style={s.discount}>
            <Txt weight="bold" size={11} color={colors.onBrandPrimary}>
              خصم {p.discount_percent}%
            </Txt>
          </View>
        )}
      </View>
      <View style={s.body}>
        <View style={s.logo}>
          {p.logo ? <Image source={{ uri: fileUrl(p.logo) }} style={{ width: "100%", height: "100%" }} contentFit="cover" /> : <Icon name="handshake-outline" size={20} color={colors.brand} />}
        </View>
        <View style={{ flex: 1 }}>
          <Txt weight="bold" size={14} numberOfLines={1}>
            {p.company_name}
          </Txt>
          <Txt size={11} color={colors.onSurfaceSecondary} numberOfLines={1}>
            {p.business_type} • {p.city} • {p.products_count} منتج
          </Txt>
        </View>
      </View>
    </Pressable>
  );
}

const useStyles = makeStyles((c) => ({
  card: { borderRadius: 16, overflow: "hidden", borderWidth: 1, borderColor: c.borderStrong, backgroundColor: c.surfaceSecondary },
  cover: { height: 96, backgroundColor: c.brandTertiary, alignItems: "center", justifyContent: "center" },
  discount: { position: "absolute", top: 8, right: 8, backgroundColor: c.brandPrimary, borderRadius: 999, paddingHorizontal: 8, height: 24, justifyContent: "center", borderWidth: 1, borderColor: c.brand },
  body: { flexDirection: ROW, alignItems: "center", gap: 10, padding: 10 },
  logo: { width: 40, height: 40, borderRadius: 20, overflow: "hidden", borderWidth: 1, borderColor: c.brand, backgroundColor: c.surfaceTertiary, alignItems: "center", justifyContent: "center" },
}));
