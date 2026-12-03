import { useQuery } from "@tanstack/react-query";
import { Image } from "expo-image";
import { router } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";

import { Activity, api, fileUrl } from "@/src/api";
import { useAuth } from "@/src/auth";
import { ActivityCard } from "@/src/components/ActivityCard";
import { makeStyles, useTheme } from "@/src/theme";
import { HScroll, Icon, ROW, Txt } from "@/src/ui";

type Data = { activities: Activity[]; venues: { id: string; name: string; city: string; image: string }[] };

// «فعاليات نسائية مميزة» — shown only to female users.
export function WomenFeatured() {
  const { colors } = useTheme();
  const s = useStyles();
  const { user } = useAuth();
  const female = !!user && user.gender === "female";
  const q = useQuery({ queryKey: ["featured-women"], queryFn: () => api<Data>("/featured/women"), enabled: female });
  if (!female || !q.data || (!q.data.activities.length && !q.data.venues.length)) return null;
  return (
    <View style={s.box} testID="women-featured">
      <View style={{ flexDirection: ROW, alignItems: "center", gap: 6 }}>
        <Icon name="crown" size={20} color={colors.brand} />
        <Txt weight="bold" size={17} color={colors.brand}>
          فعاليات نسائية مميزة
        </Txt>
      </View>
      <HScroll contentContainerStyle={{ gap: 12 }}>
        {q.data.activities.map((a) => (
          <View key={a.id} style={{ width: 290 }}>
            <ActivityCard a={a} />
          </View>
        ))}
        {q.data.venues.map((v) => (
          <Pressable key={v.id} testID={`women-featured-venue-${v.id}`} onPress={() => router.push(`/venue/${v.id}`)} style={s.venue}>
            {v.image ? <Image source={{ uri: fileUrl(v.image) }} style={StyleSheet.absoluteFill} contentFit="cover" /> : null}
            <View style={s.venueText}>
              <Txt weight="bold" size={14} numberOfLines={1}>
                {v.name}
              </Txt>
              <Txt size={11} color={colors.onSurfaceSecondary}>
                ملاعب للنساء • {v.city}
              </Txt>
            </View>
          </Pressable>
        ))}
      </HScroll>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  box: { gap: 10, padding: 12, borderRadius: 18, borderWidth: 1, borderColor: c.brand, backgroundColor: c.brandTertiary },
  venue: { width: 200, height: 150, borderRadius: 16, overflow: "hidden", justifyContent: "flex-end", backgroundColor: c.surfaceTertiary, borderWidth: 1, borderColor: c.borderStrong },
  venueText: { padding: 10, backgroundColor: c.scrim },
}));
