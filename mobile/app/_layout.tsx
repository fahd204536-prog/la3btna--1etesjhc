import { QueryClientProvider } from "@tanstack/react-query";
import { useFonts } from "expo-font";
import { useEffect, useState } from "react";
import { LanguagePicker } from "@/src/components/LanguagePicker";
import { changeLang, Lang, loadLang, onLang } from "@/src/i18n";
import { Stack } from "expo-router";

import { PledgeGate } from "@/src/components/Pledge";
import { StatusBar } from "expo-status-bar";
import { LogBox, StyleSheet } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { KeyboardProvider } from "react-native-keyboard-controller";

import { AuthProvider } from "@/src/auth";
import { CartProvider } from "@/src/cart";
import { AppGate } from "@/src/components/AppGate";
import { ErrorBoundary } from "@/src/components/error-boundary";
import { installGlobalErrorHandler } from "@/src/crash";
import { queryClient } from "@/src/query-client";
import { colors } from "@/src/theme";
import { ToastProvider } from "@/src/toast";

LogBox.ignoreAllLogs(true);
installGlobalErrorHandler();

export default function RootLayout() {
  const [loaded, error] = useFonts({
    Cairo: require("../assets/fonts/Cairo-400.ttf"),
    CairoSemi: require("../assets/fonts/Cairo-600.ttf"),
    CairoBold: require("../assets/fonts/Cairo-800.ttf"),
    MaterialDesignIcons: require("@react-native-vector-icons/material-design-icons/fonts/MaterialDesignIcons.ttf"),
  });

  const [lang, setLang] = useState<Lang | null | undefined>(undefined); // undefined = loading, null = not chosen yet
  useEffect(() => {
    loadLang().then(setLang);
    onLang((l) => { setLang(l); queryClient.invalidateQueries(); }); // stay on the current screen; refetch localized data
  }, []);

  if ((!loaded && !error) || lang === undefined) return null;
  if (lang === null)
    return (
      <GestureHandlerRootView style={styles.root}>
        <LanguagePicker onPick={(l) => changeLang(l)} />
      </GestureHandlerRootView>
    );

  return (
    <GestureHandlerRootView style={styles.root}>
      <ErrorBoundary>
        <QueryClientProvider client={queryClient}>
          <KeyboardProvider>
            <AuthProvider>
              <CartProvider>
                <ToastProvider>
                  <StatusBar style="light" />
                  <AppGate>
                    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.surface } }} />
                    <PledgeGate />
                  </AppGate>
                </ToastProvider>
              </CartProvider>
            </AuthProvider>
          </KeyboardProvider>
        </QueryClientProvider>
      </ErrorBoundary>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surface },
});
