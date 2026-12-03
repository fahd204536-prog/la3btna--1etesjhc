// Design tokens for this app (dark gaming theme). Keys match the "color" block of /app/design_guidelines.json.
import { useMemo } from "react";
import { Appearance, StyleSheet, TextStyle, ViewStyle } from "react-native";

export type ColorScheme = "light" | "dark";

const dark = {
  surface: "#09090B",
  onSurface: "#FAFAFA",
  surfaceSecondary: "#18181B",
  onSurfaceSecondary: "#A1A1AA",
  surfaceTertiary: "#27272A",
  onSurfaceTertiary: "#D4D4D8",
  surfaceInverse: "#FAFAFA",
  onSurfaceInverse: "#09090B",
  muted: "#71717A",

  brand: "#00FF66",
  onBrand: "#000000",
  brandPrimary: "#00E65B",
  onBrandPrimary: "#000000",
  brandSecondary: "#00B347",
  onBrandSecondary: "#000000",
  brandTertiary: "#003314",
  onBrandTertiary: "#00FF66",

  success: "#10B981",
  onSuccess: "#FFFFFF",
  warning: "#F59E0B",
  onWarning: "#000000",
  error: "#EF4444",
  onError: "#FFFFFF",
  info: "#3B82F6",
  onInfo: "#FFFFFF",

  border: "#27272A",
  borderStrong: "#3F3F46",
  divider: "#27272A",
  scrim: "rgba(0,0,0,0.6)",
  logoSurface: "#23282E", // background baked into the brand logo artwork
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
    return useMemo(() => StyleSheet.create(factory(colors)) as T, [colors]);
  };
}
