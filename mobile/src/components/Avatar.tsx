import { Image } from "expo-image";
import { View } from "react-native";

import { fileUrl } from "@/src/api";
import { useTheme } from "@/src/theme";
import { Txt } from "@/src/ui";

// Profile photo (only present when the server allows this viewer to see it) or an initial-letter fallback.
export function Avatar({ name, photo, size = 40, testID }: { name: string; photo?: string; size?: number; testID?: string }) {
  const { colors } = useTheme();
  return (
    <View testID={testID} style={{ width: size, height: size, borderRadius: size / 2, overflow: "hidden", backgroundColor: colors.brandTertiary, borderWidth: 1.5, borderColor: colors.brand, alignItems: "center", justifyContent: "center" }}>
      {photo ? (
        <Image source={{ uri: fileUrl(photo) }} style={{ width: "100%", height: "100%" }} contentFit="cover" />
      ) : (
        <Txt weight="bold" size={size * 0.4} color={colors.onBrandTertiary}>
          {name.slice(0, 1)}
        </Txt>
      )}
    </View>
  );
}
