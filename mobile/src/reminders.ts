import * as Notifications from "expo-notifications";
import { Platform } from "react-native";

import { storage } from "@/src/utils/storage";

// Local device reminder 1 hour before a confirmed match (remote push isn't available in Expo Go).
if (Platform.OS !== "web") {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
  });
}

type A = { id: string; title: string; starts_at: string; status: string; city?: string };

export async function syncMatchReminder(a: A) {
  if (Platform.OS === "web") return;
  const id = `reminder-${a.id}`;
  const key = `reminder:${a.id}`;
  const at = new Date(new Date(a.starts_at).getTime() - 60 * 60 * 1000);
  const saved = await storage.getItem(key, "");
  if (a.status !== "confirmed" || at.getTime() <= Date.now()) {
    if (saved) {
      await Notifications.cancelScheduledNotificationAsync(id).catch(() => {});
      await storage.removeItem(key);
    }
    return;
  }
  if (saved === a.starts_at) return; // already scheduled for this time
  let perm = await Notifications.getPermissionsAsync();
  if (!perm.granted && perm.canAskAgain) perm = await Notifications.requestPermissionsAsync();
  if (!perm.granted) return; // in-app reminder still arrives from the server
  await Notifications.cancelScheduledNotificationAsync(id).catch(() => {});
  await Notifications.scheduleNotificationAsync({
    identifier: id,
    content: { title: "مباراتك بعد ساعة — لا تتأخر ⏰", body: `«${a.title}»${a.city ? ` • ${a.city}` : ""}`, data: { activity_id: a.id } },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at },
  });
  await storage.setItem(key, a.starts_at);
}
