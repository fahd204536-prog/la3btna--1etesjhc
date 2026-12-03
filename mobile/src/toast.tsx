import { createContext, ReactNode, useCallback, useContext, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { FadeInUp, FadeOutUp } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useTheme } from "@/src/theme";
import { Icon, Txt, L } from "@/src/ui";

type ToastType = "success" | "error" | "info";
const ToastContext = createContext<(msg: string, type?: ToastType) => void>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<{ msg: string; type: ToastType; id: number } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();

  const show = useCallback((msg: string, type: ToastType = "success") => {
    if (timer.current) clearTimeout(timer.current);
    setToast({ msg, type, id: Date.now() });
    timer.current = setTimeout(() => setToast(null), 3000);
  }, []);

  const accent = toast?.type === "error" ? colors.error : toast?.type === "info" ? colors.info : colors.brandPrimary;
  const icon = toast?.type === "error" ? "alert-circle" : toast?.type === "info" ? "information" : "check-circle";

  return (
    <ToastContext.Provider value={show}>
      {children}
      {toast && (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, { paddingTop: insets.top + 8, paddingHorizontal: 16 }]}>
          <Animated.View
            key={toast.id}
            entering={FadeInUp}
            exiting={FadeOutUp}
            testID="toast-message"
            style={{
              flexDirection: L.ROW,
              alignItems: "center",
              gap: 10,
              backgroundColor: colors.surfaceTertiary,
              borderColor: accent,
              borderWidth: 1,
              borderRadius: 12,
              padding: 14,
            }}
          >
            <Icon name={icon} size={22} color={accent} />
            <Txt weight="semi" style={{ flex: 1 }}>
              {toast.msg}
            </Txt>
          </Animated.View>
        </View>
      )}
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);
