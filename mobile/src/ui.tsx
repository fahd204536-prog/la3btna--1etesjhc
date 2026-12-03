import { MaterialDesignIcons } from "@react-native-vector-icons/material-design-icons";
import { Image } from "expo-image";
import { ComponentProps, ReactNode, useRef } from "react";
import {
  ActivityIndicator,
  I18nManager,
  Pressable,
  ScrollView,
  ScrollViewProps,
  StyleProp,
  StyleSheet,
  Text,
  TextInput,
  TextInputProps,
  TextProps,
  View,
  ViewStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { isEn, onLang, trAuto, useLang } from "@/src/i18n";
import { makeStyles, useTheme } from "@/src/theme";

// Layout direction follows the chosen language (Arabic = RTL, English = LTR) whether or not the native I18nManager is RTL.
// Live bindings, updated by applyLang() before the tree (re)mounts.
export let ROW = (I18nManager.isRTL ? "row" : "row-reverse") as "row" | "row-reverse";
export let ALIGN: "right" | "left" = "right";
export let WDIR: "rtl" | "ltr" = "rtl";
// Other modules must read direction through this object (property reads stay live after a language switch).
export const L = { ROW, ALIGN, WDIR };
// ui.tsx may be evaluated lazily (after the language was loaded), so apply the current language now and on every change.
const syncDir = (l: "ar" | "en") => {
  const rtl = l === "ar";
  ROW = (!!I18nManager.isRTL === rtl ? "row" : "row-reverse") as "row" | "row-reverse";
  ALIGN = rtl ? "right" : "left";
  WDIR = rtl ? "rtl" : "ltr";
  Object.assign(L, { ROW, ALIGN, WDIR });
};
onLang(syncDir);
syncDir(isEn() ? "en" : "ar");
export const FONT = { regular: "Cairo", semi: "CairoSemi", bold: "CairoBold" } as const;

export const Icon = MaterialDesignIcons;
export type IconName = ComponentProps<typeof MaterialDesignIcons>["name"];

type TxtProps = TextProps & { weight?: keyof typeof FONT; size?: number; color?: string };

const trNode = (c: ReactNode): ReactNode => (typeof c === "string" ? trAuto(c) : c);

export function Txt({ style, weight = "regular", size = 14, color, children, ...p }: TxtProps) {
  const { colors } = useTheme();
  useLang(); // re-render (and re-translate) on language switch
  const kids = Array.isArray(children) ? children.map(trNode) : trNode(children);
  return (
    <Text
      {...p}
      children={kids}
      style={[
        { fontFamily: FONT[weight], fontSize: size, color: color ?? colors.onSurface, textAlign: ALIGN, writingDirection: WDIR },
        style,
      ]}
    />
  );
}

// Horizontal scroller that starts at the right edge (RTL) on every platform.
export function HScroll({ children, contentContainerStyle, ...p }: ScrollViewProps) {
  const ref = useRef<any>(null);
  return (
    <ScrollView
      ref={ref}
      horizontal
      showsHorizontalScrollIndicator={false}
      onContentSizeChange={() => {
        if (!!I18nManager.isRTL === isEn()) ref.current?.scrollToEnd({ animated: false });
      }}
      contentContainerStyle={[{ flexDirection: ROW, flexGrow: 1 }, contentContainerStyle]}
      {...p}
    >
      {children}
    </ScrollView>
  );
}

type BtnProps = {
  title: string;
  onPress?: () => void;
  variant?: "primary" | "secondary" | "danger" | "ghost";
  loading?: boolean;
  disabled?: boolean;
  icon?: IconName;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  small?: boolean;
};

export function Button({ title, onPress, variant = "primary", loading, disabled, icon, style, testID, small }: BtnProps) {
  const { colors } = useTheme();
  const s = useStyles();
  const bg = { primary: colors.brandPrimary, secondary: colors.surfaceTertiary, danger: colors.surfaceTertiary, ghost: "transparent" }[variant];
  const fg = { primary: colors.onBrandPrimary, secondary: colors.onSurface, danger: colors.error, ghost: colors.brandPrimary }[variant];
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        s.btn,
        small && s.btnSmall,
        { backgroundColor: bg, opacity: disabled ? 0.45 : 1, transform: [{ scale: pressed ? 0.97 : 1 }] },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <>
          {icon && <Icon name={icon} size={small ? 18 : 20} color={fg} />}
          <Txt weight="bold" size={small ? 14 : 16} color={fg}>
            {title}
          </Txt>
        </>
      )}
    </Pressable>
  );
}

const BG = { main: require("../assets/images/bg-main.jpg"), silk: require("../assets/images/bg-silk.jpg") };

// Full-bleed luxury background photo + dark overlay. Place as first child of a screen root.
export function ScreenBackground({ variant = "main" }: { variant?: keyof typeof BG }) {
  const { colors } = useTheme();
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Image source={BG[variant]} style={StyleSheet.absoluteFill} contentFit="cover" />
      <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.overlay }]} />
    </View>
  );
}

export function Chip({ label, selected, onPress, icon, testID, tall }: { label: string; selected?: boolean; onPress?: () => void; icon?: IconName; testID?: string; tall?: boolean }) {
  const { colors } = useTheme();
  const s = useStyles();
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      style={[s.chip, tall && { height: 44 }, selected ? { backgroundColor: colors.brandPrimary, borderColor: colors.brand } : null]}
    >
      {icon && <Icon name={icon} size={16} color={selected ? colors.brand : colors.onSurfaceSecondary} />}
      <Txt weight="semi" size={13} color={selected ? colors.onBrandPrimary : colors.onSurfaceSecondary} numberOfLines={1}>
        {label}
      </Txt>
    </Pressable>
  );
}

export function GameIcon({ icon, size = 44 }: { icon?: string; size?: number }) {
  const { colors } = useTheme();
  return (
    <View style={{ width: size, height: size, borderRadius: 12, backgroundColor: colors.brandTertiary, borderWidth: 1, borderColor: colors.border, alignItems: "center", justifyContent: "center" }}>
      <Icon name={(icon ?? "trophy-outline") as IconName} size={size * 0.55} color={colors.brand} />
    </View>
  );
}

export function ScreenHeader({ title, subtitle, left, onBack, transparent = true }: { title: string; subtitle?: string; left?: ReactNode; onBack?: () => void; transparent?: boolean }) {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const s = useStyles();
  return (
    <View style={[s.header, { paddingTop: insets.top + 8 }, transparent ? { backgroundColor: "transparent" } : null]}>
      {onBack && (
        <Pressable testID="header-back-button" onPress={onBack} style={s.iconBtn} hitSlop={8}>
          <Icon name={!!I18nManager.isRTL !== isEn() ? "arrow-left" : "arrow-right"} size={24} color={colors.onSurface} />
        </Pressable>
      )}
      <View style={{ flex: 1 }}>
        <Txt weight="bold" size={24}>
          {title}
        </Txt>
        {subtitle ? (
          <Txt size={13} color={colors.onSurfaceSecondary}>
            {subtitle}
          </Txt>
        ) : null}
      </View>
      {left}
    </View>
  );
}

export function Segmented<T extends string>({ options, value, onChange, testID }: { options: { key: T; label: string; badge?: number }[]; value: T; onChange: (v: T) => void; testID?: string }) {
  const { colors } = useTheme();
  const s = useStyles();
  return (
    <View style={s.seg} testID={testID}>
      {options.map((o) => {
        const active = o.key === value;
        return (
          <Pressable key={o.key} testID={`${testID}-${o.key}`} onPress={() => onChange(o.key)} style={[s.segItem, active && { backgroundColor: colors.brandPrimary }]}>
            <Txt weight="bold" size={14} color={active ? colors.onBrandPrimary : colors.onSurfaceSecondary}>
              {o.label}
            </Txt>
            {o.badge ? (
              <View style={[s.segBadge, { backgroundColor: active ? colors.onBrandPrimary : colors.brandPrimary }]}>
                <Txt weight="bold" size={11} color={active ? colors.brandPrimary : colors.onBrandPrimary}>
                  {o.badge}
                </Txt>
              </View>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

export function EmptyState({ icon, title, subtitle, action, testID }: { icon: IconName; title: string; subtitle?: string; action?: ReactNode; testID?: string }) {
  const { colors } = useTheme();
  return (
    <View testID={testID} style={{ alignItems: "center", paddingVertical: 48, paddingHorizontal: 24, gap: 8 }}>
      <View style={{ width: 72, height: 72, borderRadius: 20, backgroundColor: colors.brandTertiary, alignItems: "center", justifyContent: "center", marginBottom: 8 }}>
        <Icon name={icon} size={36} color={colors.brand} />
      </View>
      <Txt weight="bold" size={16} style={{ textAlign: "center" }}>
        {title}
      </Txt>
      {subtitle ? (
        <Txt size={13} color={colors.onSurfaceSecondary} style={{ textAlign: "center" }}>
          {subtitle}
        </Txt>
      ) : null}
      {action}
    </View>
  );
}

export function Input({ label, error, testID, style, ...p }: TextInputProps & { label: string; error?: string; testID: string }) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: 6 }}>
      <Txt weight="semi" size={13} color={colors.onSurfaceSecondary}>
        {label}
      </Txt>
      <TextInput
        testID={testID}
        placeholderTextColor={colors.muted}
        style={[
          {
            minHeight: 50,
            borderRadius: 12,
            backgroundColor: colors.surfaceTertiary,
            borderWidth: 1,
            borderColor: error ? colors.error : colors.border,
            paddingHorizontal: 14,
            color: colors.onSurface,
            fontFamily: FONT.regular,
            fontSize: 15,
            textAlign: ALIGN,
          },
          p.multiline ? { height: 96, paddingTop: 12, textAlignVertical: "top" } : null,
          style,
        ]}
        {...p}
        placeholder={p.placeholder ? trAuto(p.placeholder) : p.placeholder}
      />
      {error ? (
        <Txt size={12} color={colors.error} testID={`${testID}-error`}>
          {error}
        </Txt>
      ) : null}
    </View>
  );
}

export function Badge({ label, color, testID }: { label: string; color: string; testID?: string }) {
  return (
    <View testID={testID} style={{ borderWidth: 1, borderColor: color, borderRadius: 999, paddingHorizontal: 10, height: 24, justifyContent: "center", alignSelf: "flex-start" }}>
      <Txt weight="bold" size={11} color={color}>
        {label}
      </Txt>
    </View>
  );
}

export function Loader() {
  const { colors } = useTheme();
  return (
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 32 }}>
      <ActivityIndicator color={colors.brand} size="large" />
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  btn: {
    height: 52,
    borderRadius: 12,
    flexDirection: ROW,
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 16,
  },
  btnSmall: { height: 40, borderRadius: 10, paddingHorizontal: 12 },
  chip: {
    height: 36,
    flexShrink: 0,
    flexDirection: ROW,
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.surfaceSecondary,
  },
  header: {
    flexDirection: ROW,
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingBottom: 12,
    backgroundColor: c.header,
  },
  iconBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: c.surfaceSecondary,
    alignItems: "center",
    justifyContent: "center",
  },
  seg: {
    flexDirection: ROW,
    backgroundColor: c.surfaceSecondary,
    borderRadius: 12,
    padding: 4,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: c.border,
  },
  segItem: {
    flex: 1,
    height: 40,
    borderRadius: 9,
    flexDirection: ROW,
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  segBadge: { minWidth: 20, height: 20, borderRadius: 10, alignItems: "center", justifyContent: "center", paddingHorizontal: 5 },
}));
