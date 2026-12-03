import { useQuery } from "@tanstack/react-query";
import { Image } from "expo-image";
import { router, useFocusEffect } from "expo-router";
import { useCallback } from "react";
import { Pressable, View } from "react-native";

import { api, fileUrl, Order, Product } from "@/src/api";
import { sar } from "@/src/cart";
import { OrderCard } from "@/src/components/OrderCard";
import { makeStyles, useTheme } from "@/src/theme";
import { Badge, Button, EmptyState, Icon, Loader, ROW, Txt } from "@/src/ui";

export function ProductsManager({ emptyTitle }: { emptyTitle: string }) {
  const { colors } = useTheme();
  const s = useStyles();
  const q = useQuery({ queryKey: ["manage-products"], queryFn: () => api<Product[]>("/manage/products") });
  useFocusEffect(
    useCallback(() => {
      q.refetch();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []),
  );
  return (
    <View style={{ gap: 12 }}>
      <Button testID="manage-add-product" title="إضافة منتج" icon="plus" onPress={() => router.push("/manage/product")} />
      {q.isLoading ? (
        <Loader />
      ) : !q.data?.length ? (
        <EmptyState testID="manage-products-empty" icon="package-variant-closed" title={emptyTitle} />
      ) : (
        q.data.map((p) => (
          <Pressable key={p.id} testID={`manage-product-${p.id}`} onPress={() => router.push(`/manage/product?id=${p.id}`)} style={s.row}>
            <Image source={{ uri: fileUrl(p.images[0]) }} style={s.img} contentFit="cover" />
            <View style={{ flex: 1, gap: 2 }}>
              <Txt weight="bold" size={14} numberOfLines={1}>
                {p.name}
              </Txt>
              <Txt size={12} color={colors.onSurfaceSecondary}>
                {sar(p.final_price)}
                {p.discount_percent ? ` (خصم ${p.discount_percent}%)` : ""} • المخزون {p.stock}
              </Txt>
              <View style={{ flexDirection: ROW, gap: 6 }}>
                <Badge label={p.category_name} color={colors.brand} />
                {!p.active && <Badge label="مخفي" color={colors.muted} />}
              </View>
            </View>
            <Icon name="pencil-outline" size={20} color={colors.brand} />
          </Pressable>
        ))
      )}
    </View>
  );
}

export function OrdersManager({ showCommission }: { showCommission?: boolean }) {
  const q = useQuery({ queryKey: ["manage-orders"], queryFn: () => api<Order[]>("/manage/orders") });
  useFocusEffect(
    useCallback(() => {
      q.refetch();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []),
  );
  if (q.isLoading) return <Loader />;
  if (!q.data?.length) return <EmptyState testID="manage-orders-empty" icon="package-variant" title="لا توجد طلبات بعد" />;
  return (
    <View style={{ gap: 12 }}>
      {q.data.map((o) => (
        <OrderCard key={o.id} o={o} manage showCommission={showCommission} />
      ))}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  row: { flexDirection: ROW, alignItems: "center", gap: 12, padding: 10, borderRadius: 14, borderWidth: 1, borderColor: c.border, backgroundColor: c.surfaceSecondary },
  img: { width: 64, height: 64, borderRadius: 10, backgroundColor: c.surfaceTertiary },
}));
