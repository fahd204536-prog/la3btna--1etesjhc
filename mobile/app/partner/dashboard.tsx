import { useQuery } from "@tanstack/react-query";
import { Redirect, router } from "expo-router";
import { useState } from "react";
import { ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, Partner } from "@/src/api";
import { useAuth } from "@/src/auth";
import { OrdersManager, ProductsManager } from "@/src/components/StoreManagers";
import { makeStyles, useTheme } from "@/src/theme";
import { ScreenBackground, ScreenHeader, Segmented, Txt } from "@/src/ui";

export default function PartnerDashboard() {
  const { colors } = useTheme();
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const [tab, setTab] = useState<"products" | "orders">("products");
  const mine = useQuery({ queryKey: ["partner-me"], queryFn: () => api<Partner | null>("/partners/me") });
  if (!user) return <Redirect href="/auth" />;
  if (user.role !== "partner") return <Redirect href="/partner/apply" />;
  const c = mine.data?.contract;

  return (
    <View style={s.root}>
      <ScreenBackground variant="silk" />
      <ScreenHeader title="لوحة الشريك" subtitle={mine.data?.company_name} onBack={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)/profile"))} />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: insets.bottom + 24 }}>
        {c && (
          <View style={s.contract} testID="partner-contract">
            <Txt weight="bold" size={14} color={colors.brand}>
              شروط العقد
            </Txt>
            <Txt size={13} color={colors.onSurfaceSecondary}>
              عمولة لعبتنا {c.commission_percent}% • الخصم المتفق عليه {c.discount_percent}% • يبدأ {c.start_date}
            </Txt>
            {c.notes ? <Txt size={12} color={colors.muted}>{c.notes}</Txt> : null}
          </View>
        )}
        <Segmented
          testID="partner-tabs"
          value={tab}
          onChange={setTab}
          options={[
            { key: "products", label: "منتجاتي" },
            { key: "orders", label: "الطلبات" },
          ]}
        />
        {tab === "products" ? <ProductsManager emptyTitle="لم تضف منتجات بعد" /> : <OrdersManager showCommission />}
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  contract: { gap: 4, padding: 14, borderRadius: 14, borderWidth: 1, borderColor: c.borderStrong, backgroundColor: c.brandTertiary },
}));
