// Design tokens for this app (dark gaming theme). Keys match the "color" block of /app/design_guidelines.json.
import { useLang } from "@/src/i18n";
import { useMemo } from "react";
import { Appearance, StyleSheet, TextStyle, ViewStyle } from "react-native";

export type ColorScheme = "light" | "dark";

const dark = {
  surface: "#0E0C0D",
  onSurface: "#F5EFE6",
  surfaceSecondary: "rgba(26,21,23,0.82)", // translucent cards so the luxury background shows through
  onSurfaceSecondary: "#CFC5B8",
  surfaceTertiary: "rgba(44,36,39,0.92)",
  onSurfaceTertiary: "#E6DDD0",
  surfaceInverse: "#F5EFE6",
  onSurfaceInverse: "#0E0C0D",
  muted: "#A0958A",

  brand: "#D9B46C", // champagne gold accent (text, icons, active states)
  onBrand: "#1A1214",
  brandPrimary: "#7D1A35", // deep burgundy (عنابي) primary CTA
  onBrandPrimary: "#FFFFFF",
  brandSecondary: "#B8924A",
  onBrandSecondary: "#120E0F",
  brandTertiary: "rgba(125,26,53,0.38)",
  onBrandTertiary: "#EBD39C",

  success: "#3FB57A",
  onSuccess: "#FFFFFF",
  warning: "#E0A43A",
  onWarning: "#000000",
  error: "#F0646A",
  onError: "#FFFFFF",
  info: "#7FA7E0",
  onInfo: "#0E0C0D",

  border: "rgba(217,180,108,0.28)",
  borderStrong: "rgba(217,180,108,0.6)",
  divider: "rgba(255,255,255,0.08)",
  scrim: "rgba(0,0,0,0.6)",
  overlay: "rgba(10,7,8,0.62)", // dark overlay above background photos
  header: "rgba(14,12,13,0.9)", // sticky chrome over background
  logoSurface: "#22292F", // background baked into the brand logo artwork
};

export type ThemeColors = typeof dark;

export const defaultScheme = "dark" satisfies ColorScheme;

export const themes: { light: ThemeColors; dark?: ThemeColors } = { light: dark, dark };

export const colors = dark;

export function setColorScheme(scheme: ColorScheme | null) {
  Appearance.setColorScheme?.(scheme ?? "unspecified");
}

setColorScheme?.("dark");

export function useTheme(): { scheme: ColorScheme; colors: ThemeColors } {
  return { scheme: "dark", colors: dark };
}

export function makeStyles<const T extends Record<string, ViewStyle & TextStyle>>(factory: (colors: ThemeColors) => T): () => T {
  return function useStyles(): T {
    const { colors } = useTheme();
    const lang = useLang(); // direction-dependent styles (L.ROW / L.ALIGN) rebuild on language switch
    return useMemo(() => StyleSheet.create(factory(colors)) as T, [colors, lang]); // eslint-disable-line react-hooks/exhaustive-deps
  };
}
