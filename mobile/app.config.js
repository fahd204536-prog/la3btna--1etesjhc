// Dynamic Expo config: app.json holds the static settings; this file adds what must come from the
// environment at build time, so no key is ever committed.
//
// Google Maps (optional). Set these as EAS environment variables (expo.dev → project → Environment
// variables, visibility "Sensitive") or in a local, git-ignored .env for `expo run`:
//   GOOGLE_MAPS_ANDROID_KEY  key restricted to "Maps SDK for Android" + package com.le3batna.app + SHA-1
//   GOOGLE_MAPS_IOS_KEY      key restricted to "Maps SDK for iOS" + bundle ID com.le3batna.app
// They are written to AndroidManifest.xml (com.google.android.geo.API_KEY) and Info.plist (GMSApiKey)
// during the native build. Without a key the app keeps the free OSM map.
//
// Push notifications on Android (Firebase Cloud Messaging, free): upload google-services.json to EAS as a
// "file" environment variable named GOOGLE_SERVICES_JSON (EAS gives the build its path), or put the file at
// mobile/google-services.json locally (git-ignored). The FCM V1 service-account key goes to `eas credentials`.
const fs = require("fs");
const path = require("path");

function googleServicesFile() {
  const fromEnv = (process.env.GOOGLE_SERVICES_JSON || "").trim();
  if (fromEnv && fs.existsSync(fromEnv)) return fromEnv;
  const local = path.join(__dirname, "google-services.json");
  return fs.existsSync(local) ? "./google-services.json" : undefined;
}

module.exports = ({ config }) => {
  const gsf = googleServicesFile();
  const androidKey = (process.env.GOOGLE_MAPS_ANDROID_KEY || "").trim();
  const iosKey = (process.env.GOOGLE_MAPS_IOS_KEY || "").trim();
  return {
    ...config,
    // Android: Expo writes android.config.googleMaps.apiKey to the manifest and strips it from the
    // public config, so the key does not end up in the JavaScript manifest.
    android: { ...config.android, ...(gsf ? { googleServicesFile: gsf } : {}), config: { ...(config.android?.config || {}), ...(androidKey ? { googleMaps: { apiKey: androidKey } } : {}) } },
    ios: { ...config.ios, config: { ...(config.ios?.config || {}), ...(iosKey ? { googleMapsApiKey: iosKey } : {}) } },
    // iOS also needs the Google Maps pods, which the react-native-maps plugin adds when given the key.
    plugins: [...(config.plugins || []), ["react-native-maps", iosKey ? { iosGoogleMapsApiKey: iosKey } : {}]],
    extra: {
      ...(config.extra || {}),
      // Only whether a key was set (never the key itself) is visible to the JavaScript side.
      googleMaps: { android: !!androidKey, ios: !!iosKey },
      // Whether this Android build carries Firebase (needed for remote push on Android).
      fcm: !!gsf,
    },
  };
};
