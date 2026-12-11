import * as Linking from "expo-linking";
import { router } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { Platform } from "react-native";

import { api } from "@/src/api";

export const paymentReturnUrl = () => (Platform.OS === "web" ? `${window.location.origin}/payment-result` : Linking.createURL("payment-result"));

// Starts a hosted card checkout (Moyasar or Stripe, chosen by the server) for a booking / subscription and routes to the result screen.
export async function payByCard(path: string, body: object, kind: "booking" | "subscription" | "share" | "dues" | "featured" | "ann_feature", refKey: string) {
  const returnUrl = paymentReturnUrl();
  const res = await api<{ checkout_url: string; session_id: string } & Record<string, any>>(path, { method: "POST", body: { ...body, return_url: returnUrl } });
  const ref = res[refKey]?.id ?? "";
  if (Platform.OS === "web") {
    window.location.href = res.checkout_url;
    return;
  }
  await WebBrowser.openAuthSessionAsync(res.checkout_url, returnUrl);
  router.replace(`/payment-result?session_id=${res.session_id}&kind=${kind}&ref=${ref}`);
}
