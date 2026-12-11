import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { api } from "@/src/api";
import { sar } from "@/src/cart";
import { DIGITAL_PURCHASES_ENABLED } from "@/src/flags";
import { payByCard } from "@/src/payments";
import { makeStyles, useTheme } from "@/src/theme";
import { useToast } from "@/src/toast";
import { Button, Icon, Txt, L } from "@/src/ui";

type Data = { packages: { days: number; price: number }[]; is_featured: boolean; featured_until: string | null; history: { days: number; price: number; paid_at: string }[] };

// «باقات التمييز» — the venue buys featured placement itself (card checkout).
export function FeaturedPackages() {
  const { colors } = useTheme();
  const s = useStyles();
  const toast = useToast();
  const q = useQuery({ queryKey: ["venue-packages"], queryFn: () => api<Data>("/manage/venue/featured-packages"), enabled: DIGITAL_PURCHASES_ENABLED });
  const [days, setDays] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  if (!DIGITAL_PURCHASES_ENABLED || !q.data) return null;
  const buy = async () => {
    if (!days) return;
    setBusy(true);
    try {
      await payByCard("/manage/venue/featured-packages/buy", { days }, "featured", "purchase");
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={s.box} testID="featured-packages-buy">
      <View style={{ flexDirection: L.ROW, alignItems: "center", gap: 6 }}>
        <Icon name="crown" size={20} color={colors.brand} />
        <Txt weight="bold" size={16} color={colors.brand}>
          باقات التمييز
        </Txt>
      </View>
      <Txt size={12} color={colors.onSurfaceSecondary}>
        ملعبك يظهر أعلى قائمة الملاعب بشارة «مميز». {q.data.is_featured ? `مميز حالياً حتى ${(q.data.featured_until ?? "").slice(0, 10)} — الشراء يمدّد المدة.` : "يبدأ التمييز فور الدفع."} تبقى رسوم التمييز لكل لاعب سارية أثناء التمييز.
      </Txt>
      <View style={{ flexDirection: L.ROW, gap: 8 }}>
        {q.data.packages.map((p) => {
          const sel = days === p.days;
          return (
            <Pressable key={p.days} testID={`package-${p.days}`} onPress={() => setDays(p.days)} style={[s.pkg, sel && { borderColor: colors.brand, backgroundColor: colors.brandPrimary }]}>
              <Txt weight="bold" size={20} color={sel ? colors.onBrandPrimary : colors.onSurface}>
                {p.days}
              </Txt>
              <Txt size={11} color={sel ? colors.onBrandPrimary : colors.muted}>
                يوم
              </Txt>
              <Txt weight="bold" size={14} color={sel ? colors.onBrandPrimary : colors.brand}>
                {sar(p.price)}
              </Txt>
            </Pressable>
          );
        })}
      </View>
      <Button testID="package-buy-button" title={days ? `ادفع ${sar(q.data.packages.find((p) => p.days === days)?.price ?? 0)}` : "اختر باقة"} icon="credit-card-outline" loading={busy} disabled={!days} onPress={buy} />
      {q.data.history.map((h, i) => (
        <Txt key={i} size={11} color={colors.muted}>
          ✓ باقة {h.days} يوم • {sar(h.price)} • {h.paid_at.slice(0, 10)}
        </Txt>
      ))}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  box: { gap: 10, padding: 14, borderRadius: 18, borderWidth: 1, borderColor: c.borderStrong, backgroundColor: c.brandTertiary },
  pkg: { flex: 1, alignItems: "center", gap: 2, paddingVertical: 12, borderRadius: 14, borderWidth: 1, borderColor: c.border, backgroundColor: c.surfaceSecondary },
}));
