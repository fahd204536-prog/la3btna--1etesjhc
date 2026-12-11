// Remote switches read on start and whenever the app returns to the foreground (GET /api/app/config):
// a version older than the owner's minimum must update from the store, and maintenance mode pauses the app
// for everyone except the owner. If the config cannot be loaded the app runs normally.
import Constants from "expo-constants";
import { ReactNode, useCallback, useEffect, useState } from "react";
import { AppState, Linking, Platform, View } from "react-native";

import { api } from "@/src/api";
import { useAuth } from "@/src/auth";
import { setCrashUser } from "@/src/crash";
import { isEn, tr } from "@/src/i18n";
import { makeStyles, useTheme } from "@/src/theme";
import { Button, Icon, IconName, Txt } from "@/src/ui";

type AppConfig = {
  maintenance: boolean;
  maintenance_message: string;
  update_required?: boolean;
  ios_url: string;
  android_url: string;
};

const VERSION = Constants.expoConfig?.version ?? "";

export function AppGate({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [cfg, setCfg] = useState<AppConfig | null>(null);
  const load = useCallback(() => {
    api<AppConfig>(`/app/config?version=${encodeURIComponent(VERSION)}&lang=${isEn() ? "en" : "ar"}`)
      .then(setCfg)
      .catch(() => {}); // keep the last known config; never block the app because this call failed
  }, []);
  useEffect(() => {
    load();
    const sub = AppState.addEventListener("change", (s) => s === "active" && load());
    return () => sub.remove();
  }, [load]);
  useEffect(() => {
    setCrashUser(user ? user.id : null);
  }, [user]);

  if (cfg?.update_required && Platform.OS !== "web") {
    const url = Platform.OS === "ios" ? cfg.ios_url : cfg.android_url;
    return (
      <Blocker
        testID="update-required"
        icon="cellphone-arrow-down"
        title={tr("تحديث مطلوب", "Update required")}
        message={tr("نزّل آخر إصدار من لعبتنا عشان تكمل. التحديث فيه إصلاحات ومزايا جديدة.", "Please install the latest version of Leabatna to continue.")}
        action={url ? { title: tr("حدّث الآن", "Update now"), onPress: () => Linking.openURL(url) } : undefined}
      />
    );
  }
  if (cfg?.maintenance && !(user && user.role === "owner")) {
    return (
      <Blocker
        testID="maintenance"
        icon="tools"
        title={tr("صيانة مؤقتة", "Temporary maintenance")}
        message={cfg.maintenance_message}
        action={{ title: tr("إعادة المحاولة", "Try again"), onPress: load }}
      />
    );
  }
  return <>{children}</>;
}

function Blocker({ icon, title, message, action, testID }: { icon: IconName; title: string; message: string; action?: { title: string; onPress: () => void }; testID: string }) {
  const { colors } = useTheme();
  const s = useStyles();
  return (
    <View style={s.root} testID={testID}>
      <Icon name={icon} size={64} color={colors.brand} />
      <Txt weight="bold" size={22} style={{ textAlign: "center" }}>{title}</Txt>
      <Txt size={15} color={colors.onSurfaceSecondary} style={{ textAlign: "center", lineHeight: 26 }}>{message}</Txt>
      {action && <Button testID={`${testID}-action`} title={action.title} onPress={action.onPress} style={{ minWidth: 200, marginTop: 8 }} />}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, alignItems: "center", justifyContent: "center", gap: 14, padding: 32, backgroundColor: c.surface },
}));
