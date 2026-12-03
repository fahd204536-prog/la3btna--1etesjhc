import { Image } from "expo-image";
import { tr } from "@/src/i18n";
import { LinearGradient } from "expo-linear-gradient";
import { Pressable, View } from "react-native";

import { Game } from "@/src/api";
import { makeStyles, useTheme } from "@/src/theme";
import { Icon, IconName, Txt } from "@/src/ui";

// Photo category card (mockup "فئات الألعاب"); selected = gold border.
export function GameCard({ game, selected, onPress, width = 92, height = 112, testID }: { game?: Game; selected?: boolean; onPress: () => void; width?: number | `${number}%`; height?: number; testID?: string }) {
  const { colors } = useTheme();
  const s = useStyles();
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      style={({ pressed }) => [s.card, { width, height, borderColor: selected ? colors.brand : colors.border, borderWidth: selected ? 2 : 1, transform: [{ scale: pressed ? 0.96 : 1 }] }]}
    >
      {game ? (
        <Image source={{ uri: game.image }} style={s.img} contentFit="cover" transition={200} />
      ) : (
        <View style={[s.img, { backgroundColor: colors.brandPrimary }]} />
      )}
      <LinearGradient colors={["transparent", "rgba(60,10,25,0.75)", "rgba(90,15,38,0.97)"]} locations={[0.3, 0.65, 1]} style={s.img} />
      <View style={s.label}>
        <Icon name={(game?.icon ?? "apps") as IconName} size={20} color={colors.brand} />
        <Txt weight="bold" size={11} color={colors.onBrandPrimary} numberOfLines={1} style={{ textAlign: "center" }}>
          {game ? game.name.split(" / ")[0] : tr("الكل", "All")}
        </Txt>
      </View>
    </Pressable>
  );
}

const useStyles = makeStyles(() => ({
  card: { borderRadius: 12, overflow: "hidden", flexShrink: 0 },
  img: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
  label: { position: "absolute", bottom: 6, left: 4, right: 4, alignItems: "center", gap: 0 },
}));
