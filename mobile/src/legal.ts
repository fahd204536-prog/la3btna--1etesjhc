import * as WebBrowser from "expo-web-browser";

import { getLang } from "@/src/i18n";

/** Privacy policy / terms pages are served by the backend (same public URLs used in the store listings). */
export const legalUrl = (kind: "privacy" | "terms") => `${process.env.EXPO_PUBLIC_BACKEND_URL}/api/legal/${kind}?lang=${getLang()}`;

export const openLegal = (kind: "privacy" | "terms") => WebBrowser.openBrowserAsync(legalUrl(kind));
