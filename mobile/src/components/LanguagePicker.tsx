import { Image } from "expo-image";
import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Lang } from "@/src/i18n";
import { colors } from "@/src/theme";
import { FONT, Txt } from "@/src/ui";

const BG = require("../../assets/images/bg-main.jpg");
const LOGO = require("../../assets/images/logo-wide.png");

// First launch: «اختر اللغة / Choose language»
export function LanguagePicker({ onPick }: { onPick: (l: Lang) => void }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[s.root, { paddingTop: insets.top + 40, paddingBottom: insets.bottom + 24 }]} testID="language-picker">
      <Image source={BG} style={StyleSheet.absoluteFill} contentFit="cover" />
      <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.overlay }]} />
      <Image testID="lang-picker-logo" source={LOGO} style={s.logo} contentFit="contain" />
      <Txt weight="bold" size={30} color={colors.brand} style={{ textAlign: "center", lineHeight: 46 }}>لعبتنا</Txt>
      <Txt size={15} color={colors.onSurfaceSecondary} style={{ textAlign: "center" }}>اختر اللغة • Choose your language</Txt>
      <View style={{ gap: 12, width: "100%", marginTop: 24 }}>
        <Pressable testID="lang-pick-ar" onPress={() => onPick("ar")} style={({ pressed }) => [s.btn, s.primary, pressed && { opacity: 0.85 }]}>
          <Txt style={[s.btnTxt, { color: colors.onBrandPrimary }]}>العربية</Txt>
        </Pressable>
        <Pressable testID="lang-pick-en" onPress={() => onPick("en")} style={({ pressed }) => [s.btn, pressed && { opacity: 0.85 }]}>
          <Txt style={[s.btnTxt, { fontFamily: FONT.semi }]}>English</Txt>
        </Pressable>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, alignItems: "center", gap: 8, paddingHorizontal: 24, backgroundColor: colors.surface },
  logo: { width: 240, height: 110 },
  btn: { height: 56, borderRadius: 16, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: colors.borderStrong, backgroundColor: colors.surfaceSecondary },
  primary: { backgroundColor: colors.brandPrimary, borderColor: colors.brand },
  btnTxt: { fontSize: 18, textAlign: "center", color: colors.onSurface },
});
