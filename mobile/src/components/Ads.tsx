import { useQuery } from "@tanstack/react-query";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { useEffect, useState } from "react";
import { Linking, Pressable, StyleSheet, View } from "react-native";

import { api, fileUrl } from "@/src/api";
import { useAuth } from "@/src/auth";
import { makeStyles, useTheme } from "@/src/theme";
import { Icon, Txt, L } from "@/src/ui";

export type AdItem = { id: string; advertiser: string; image: string; title: string; text: string; action: "link" | "call" | "whatsapp" | "none"; target: string };
const seen = new Set<string>(); // one impression call per ad per app session (server dedupes per day)

export function openAd(a: AdItem) {
  api(`/ads/${a.id}/click`, { method: "POST" }).catch(() => {});
  const digits = a.target.replace(/\D/g, "");
  if (a.action === "link") Linking.openURL(a.target);
  else if (a.action === "call") Linking.openURL(`tel:${a.target}`);
  else if (a.action === "whatsapp") Linking.openURL(`https://wa.me/${digits.startsWith("0") ? "966" + digits.slice(1) : digits}`);
}

// Owner-sold ad (only active + targeted ones come from the server). Rotates when several match.
export function AdSlot({ placement, slot = 0, region = "", city = "", game = "" }: { placement: "home" | "feed" | "store" | "academies"; slot?: number; region?: string; city?: string; game?: string }) {
  const { colors } = useTheme();
  const s = useStyles();
  const { user } = useAuth();
  const params = new URLSearchParams({ placement, region, city, game }).toString();
  const q = useQuery({ queryKey: ["ads", params], queryFn: () => api<AdItem[]>(`/ads?${params}`), enabled: !!user, staleTime: 60_000 });
  const [tick, setTick] = useState(0);
  const list = q.data ?? [];
  useEffect(() => {
    if (list.length < 2) return;
    const t = setInterval(() => setTick((x) => x + 1), 7000);
    return () => clearInterval(t);
  }, [list.length]);
  const ad = list.length ? list[(slot + tick) % list.length] : null;
  useEffect(() => {
    if (ad && !seen.has(ad.id)) {
      seen.add(ad.id);
      api(`/ads/${ad.id}/impression`, { method: "POST" }).catch(() => {});
    }
  }, [ad]);
  if (!ad) return null;
  return (
    <Pressable testID={`ad-${placement}-${ad.id}`} onPress={() => openAd(ad)} style={({ pressed }) => [s.card, { transform: [{ scale: pressed ? 0.98 : 1 }] }]}>
      <Image source={{ uri: fileUrl(ad.image) }} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} />
      <LinearGradient colors={["transparent", "rgba(14,12,13,0.92)"]} style={StyleSheet.absoluteFill} />
      <View style={s.label}>
        <Txt weight="bold" size={10} color={colors.onBrand}>إعلان</Txt>
      </View>
      <View style={{ padding: 14, gap: 2 }}>
        <Txt weight="bold" size={16} numberOfLines={1}>{ad.title}</Txt>
        {ad.text ? <Txt size={12} color={colors.onSurfaceSecondary} numberOfLines={2}>{ad.text}</Txt> : null}
        <View style={{ flexDirection: L.ROW, alignItems: "center", gap: 6, marginTop: 4 }}>
          <Txt size={11} color={colors.brand} style={{ flex: 1 }} numberOfLines={1}>{ad.advertiser}</Txt>
          {ad.action !== "none" && (
            <View style={s.cta}>
              <Icon name={ad.action === "call" ? "phone" : ad.action === "whatsapp" ? "whatsapp" : "open-in-new"} size={14} color={colors.onBrandPrimary} />
              <Txt weight="bold" size={11} color={colors.onBrandPrimary}>{ad.action === "call" ? "اتصال" : ad.action === "whatsapp" ? "واتساب" : "زيارة"}</Txt>
            </View>
          )}
        </View>
      </View>
    </Pressable>
  );
}

const useStyles = makeStyles((c) => ({
  card: { height: 150, borderRadius: 18, overflow: "hidden", borderWidth: 1, borderColor: c.borderStrong, justifyContent: "flex-end", backgroundColor: c.surfaceSecondary },
  label: { position: "absolute", top: 10, right: 10, paddingHorizontal: 8, height: 20, borderRadius: 6, justifyContent: "center", backgroundColor: c.brand },
  cta: { flexDirection: L.ROW, alignItems: "center", gap: 4, paddingHorizontal: 10, height: 28, borderRadius: 999, backgroundColor: c.brandPrimary, borderWidth: 1, borderColor: c.brand },
}));
