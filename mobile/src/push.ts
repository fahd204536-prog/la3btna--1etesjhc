import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";

import { api } from "@/src/api";
import { reportError } from "@/src/crash";
import { openNotification } from "@/src/notifRoute";
import { storage } from "@/src/utils/storage";

const PUSH_KEY = "leabatna_push_token";

/** Ask permission, get this device's Expo push token and register it for the signed-in user. Never throws. */
export async function registerPush(): Promise<string | null> {
  if (Platform.OS === "web") return null;
  try {
    if (Platform.OS === "android") {
      await Notifications.setNotificationChannelAsync("default", { name: "لعبتنا", importance: Notifications.AndroidImportance.HIGH });
    }
    let perm = await Notifications.getPermissionsAsync();
    if (!perm.granted && perm.canAskAgain) perm = await Notifications.requestPermissionsAsync();
    if (!perm.granted) return null;
    const projectId = Constants.expoConfig?.extra?.eas?.projectId;
    // Android needs Firebase (FCM) in the build; without it there is no push token, only in-app notifications.
    if (Platform.OS === "android" && !Constants.expoConfig?.extra?.fcm) return null;
    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
    await api("/me/push-token", { method: "POST", body: { token, platform: Platform.OS } });
    await storage.setItem(PUSH_KEY, token);
    return token;
  } catch (e) {
    console.warn("push registration skipped:", e);
    // e.g. a device without Google Play services, or Firebase/FCM credentials missing on EAS
    reportError(e instanceof Error ? new Error(`Push: ${e.message}`) : new Error("Push: registration failed"), { screen: "push" });
    return null;
  }
}

/** Detach this device from the account (call while still signed in). */
export async function unregisterPush() {
  if (Platform.OS === "web") return;
  const token = await storage.getItem<string>(PUSH_KEY, "");
  if (!token) return;
  await storage.removeItem(PUSH_KEY); // first: a 401 here triggers logout again, which must find nothing to do
  await api("/me/push-token/remove", { method: "POST", body: { token, platform: Platform.OS } }).catch(() => {});
}

/** Open the right screen when the user taps a push (including the tap that launched the app). Returns an unsubscribe. */
export function listenPushTaps(): () => void {
  if (Platform.OS === "web") return () => {};
  const open = (r: Notifications.NotificationResponse | null) => {
    const d = (r?.notification.request.content.data ?? {}) as { type?: string; activity_id?: string | null };
    if (d.type) openNotification(d.type, d.activity_id);
  };
  Notifications.getLastNotificationResponseAsync().then(open).catch(() => {});
  const sub = Notifications.addNotificationResponseReceivedListener(open);
  return () => sub.remove();
}
