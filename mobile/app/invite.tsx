import { useQuery } from "@tanstack/react-query";
import * as Linking from "expo-linking";
import { router } from "expo-router";
import { Platform, Share, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "@/src/api";
import { sar } from "@/src/cart";
import { makeStyles, useTheme } from "@/src/theme";
import { useToast } from "@/src/toast";
import { Button, Icon, Loader, ScreenBackground, ScreenHeader, Txt, L } from "@/src/ui";

type Ref = { code: string; count: number; earned: number; pending: number; reward: number };

const inviteLink = (code: string) => (Platform.OS === "web" ? `${window.location.origin}/auth?ref=${code}` : Linking.createURL("auth", { queryParams: { ref: code } }));

// «ادعُ أصدقاءك» — personal invite code + link, reward stats
export default function Invite() {
  const { colors } = useTheme();
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const q = useQuery({ queryKey: ["referrals"], queryFn: () => api<Ref>("/me/referrals") });
  if (!q.data) return <Loader />;
  const d = q.data;
  const link = inviteLink(d.code);
  const text = `انضم لي في لعبتنا — نلقى بعض ونلعب ⚽ سجّل بكود الدعوة ${d.code}: ${link}`;
  const share = async () => {
    if (Platform.OS === "web") {
      const nav: any = navigator;
      if (nav.share) return nav.share({ text }).catch(() => {});
      try {
        await nav.clipboard.writeText(text);
      } catch {
        return window.prompt("انسخ النص", text);
      }
      return toast("تم نسخ رابط الدعوة");
    }
    Share.share({ message: text }).catch(() => {});
  };
  return (
    <View style={s.root}>
      <ScreenBackground variant="silk" />
      <ScreenHeader title="ادعُ أصدقاءك" subtitle="شارك واربح رصيداً لرسوم الجدية" onBack={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)/profile"))} />
      <View style={{ padding: 16, gap: 16, paddingBottom: insets.bottom + 24 }}>
        <View style={s.hero} testID="invite-code-card">
          <Txt size={13} color={colors.onSurfaceSecondary}>كود دعوتك</Txt>
          <Txt weight="bold" size={34} color={colors.brand} testID="invite-code" style={{ letterSpacing: 4, writingDirection: "ltr" }}>{d.code}</Txt>
          <Txt size={13} color={colors.onSurfaceSecondary} style={{ textAlign: "center" }}>
            لكل صديق يسجّل ويؤكد بريده بكودك تربح {sar(d.reward)} رصيداً يُستخدم تلقائياً في رسوم الجدية.
          </Txt>
        </View>
        <Button testID="invite-share-button" title="مشاركة رابط الدعوة" icon="share-variant-outline" onPress={share} />
        <View style={{ flexDirection: L.ROW, gap: 8 }}>
          {[
            { l: "أصدقاء انضموا", v: d.count, id: "invite-count", icon: "account-multiple-check-outline" as const },
            { l: "رصيد ربحته", v: sar(d.earned), id: "invite-earned", icon: "wallet-giftcard" as const },
            { l: "بانتظار التأكيد", v: d.pending, id: "invite-pending", icon: "account-clock-outline" as const },
          ].map((x) => (
            <View key={x.id} style={s.stat} testID={x.id}>
              <Icon name={x.icon} size={20} color={colors.brand} />
              <Txt weight="bold" size={18}>{x.v}</Txt>
              <Txt size={11} color={colors.muted}>{x.l}</Txt>
            </View>
          ))}
        </View>
      </View>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  hero: { alignItems: "center", gap: 6, padding: 20, borderRadius: 20, borderWidth: 1, borderColor: c.borderStrong, backgroundColor: c.brandTertiary },
  stat: { flex: 1, alignItems: "center", gap: 2, padding: 12, borderRadius: 14, borderWidth: 1, borderColor: c.border, backgroundColor: c.surfaceSecondary },
}));
