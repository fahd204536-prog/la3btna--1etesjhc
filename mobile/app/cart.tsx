import { Image } from "expo-image";
import { router } from "expo-router";
import { FlatList, Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { fileUrl } from "@/src/api";
import { sar, useCart } from "@/src/cart";
import { makeStyles, useTheme } from "@/src/theme";
import { Button, EmptyState, Icon, ScreenBackground, ScreenHeader, Txt, L } from "@/src/ui";

export default function CartScreen() {
  const { colors } = useTheme();
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const { items, total, setQty, remove } = useCart();
  const back = () => (router.canGoBack() ? router.back() : router.replace("/(tabs)/store"));

  return (
    <View style={s.root}>
      <ScreenBackground variant="silk" />
      <ScreenHeader title="السلة" onBack={back} />
      <FlatList
        testID="cart-list"
        data={items}
        keyExtractor={(i) => i.key}
        contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 140 + insets.bottom }}
        ListEmptyComponent={
          <EmptyState
            testID="cart-empty"
            icon="cart-outline"
            title="سلتك فارغة"
            subtitle="تصفح متجر لعبتنا وأضف منتجاتك المفضلة"
            action={<Button testID="cart-browse-button" title="تصفح المتجر" small onPress={() => router.replace("/(tabs)/store")} style={{ marginTop: 8 }} />}
          />
        }
        renderItem={({ item }) => (
          <View style={s.row} testID={`cart-item-${item.key}`}>
            <Image source={{ uri: fileUrl(item.image) }} style={s.img} contentFit="cover" />
            <View style={{ flex: 1, gap: 2 }}>
              <Txt weight="bold" size={14} numberOfLines={2}>
                {item.name}
              </Txt>
              <Txt size={11} color={colors.brand}>
                {item.partner_name}
                {item.size ? ` • مقاس ${item.size}` : ""}
              </Txt>
              <Txt weight="bold" size={14}>
                {sar(item.unit_price * item.qty)}
              </Txt>
              <View style={{ flexDirection: L.ROW, alignItems: "center", gap: 8, marginTop: 4 }}>
                <Pressable testID={`cart-dec-${item.key}`} onPress={() => setQty(item.key, item.qty - 1)} style={s.stepBtn}>
                  <Icon name="minus" size={18} color={colors.onSurface} />
                </Pressable>
                <Txt weight="bold" size={15} testID={`cart-qty-${item.key}`}>
                  {item.qty}
                </Txt>
                <Pressable testID={`cart-inc-${item.key}`} onPress={() => setQty(item.key, item.qty + 1)} style={s.stepBtn}>
                  <Icon name="plus" size={18} color={colors.onSurface} />
                </Pressable>
                <View style={{ flex: 1 }} />
                <Pressable testID={`cart-remove-${item.key}`} onPress={() => remove(item.key)} style={s.stepBtn}>
                  <Icon name="trash-can-outline" size={18} color={colors.error} />
                </Pressable>
              </View>
            </View>
          </View>
        )}
      />
      {items.length > 0 && (
        <View style={[s.footer, { paddingBottom: insets.bottom + 12 }]}>
          <View style={{ flexDirection: L.ROW, justifyContent: "space-between", marginBottom: 10 }}>
            <Txt weight="semi" size={15}>
              الإجمالي
            </Txt>
            <Txt weight="bold" size={18} color={colors.brand} testID="cart-total">
              {sar(total)}
            </Txt>
          </View>
          <Button testID="cart-checkout-button" title="إتمام الطلب" icon="credit-card-outline" onPress={() => router.push("/checkout")} />
        </View>
      )}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  row: { flexDirection: L.ROW, gap: 12, backgroundColor: c.surfaceSecondary, borderRadius: 16, borderWidth: 1, borderColor: c.border, padding: 10 },
  img: { width: 92, height: 92, borderRadius: 12, backgroundColor: c.surfaceTertiary },
  stepBtn: { width: 44, height: 44, borderRadius: 10, backgroundColor: c.surfaceTertiary, alignItems: "center", justifyContent: "center" },
  footer: { position: "absolute", bottom: 0, left: 0, right: 0, paddingHorizontal: 16, paddingTop: 12, backgroundColor: c.header, borderTopWidth: 1, borderTopColor: c.border },
}));
