import { Redirect, router, Tabs } from "expo-router";
import { isEn, tr, useLang } from "@/src/i18n";
import { useEffect } from "react";
import { NativeTabs } from "expo-router/unstable-native-tabs";
import { I18nManager, Platform } from "react-native";

import { useAuth } from "@/src/auth";
import { useUnread } from "@/src/hooks";
import { colors } from "@/src/theme";
import { FONT, Icon, IconName, Loader } from "@/src/ui";

export const unstable_settings = { initialRouteName: "index" };

let promptedOnce = false;

const isIOS26 = Platform.OS === "ios" && parseInt(String(Platform.Version), 10) >= 26;

const tabs = (): { name: string; title: string; icon: IconName; sf: string }[] => [
  { name: "index", title: tr("استكشف", "Explore"), icon: "compass-outline", sf: "safari" },
  { name: "create", title: tr("إنشاء", "Create"), icon: "plus-circle-outline", sf: "plus.circle" },
  { name: "store", title: tr("المتجر", "Store"), icon: "shopping-outline", sf: "bag" },
  { name: "notifications", title: tr("الإشعارات", "Alerts"), icon: "bell-outline", sf: "bell" },
  { name: "profile", title: tr("حسابي", "Me"), icon: "account-outline", sf: "person.crop.circle" },
];

export default function TabsLayout() {
  useLang();
  const { user } = useAuth();
  const { data } = useUnread();
  const badge = data?.count ?? 0;

  const incomplete = !!user && (!user.dob || !user.gender);
  useEffect(() => {
    // one-time (per app session) prompt for accounts created before DOB/gender existed
    if (incomplete && !promptedOnce) {
      promptedOnce = true;
      setTimeout(() => router.push("/profile-edit?complete=1"), 300);
    }
  }, [incomplete]);

  if (user === null) return <Loader />;
  if (!user) return <Redirect href="/auth" />;

  if (isIOS26) {
    return (
      <NativeTabs tintColor={colors.brand}>
        {tabs().map((t) => (
          <NativeTabs.Trigger key={t.name} name={t.name}>
            <NativeTabs.Trigger.Icon sf={t.sf as any} />
            <NativeTabs.Trigger.Label>{t.title}</NativeTabs.Trigger.Label>
            {t.name === "notifications" && badge > 0 ? <NativeTabs.Trigger.Badge>{String(badge)}</NativeTabs.Trigger.Badge> : null}
          </NativeTabs.Trigger>
        ))}
      </NativeTabs>
    );
  }

  // Classic tabs render left-to-right; reverse when the native layout is LTR so "استكشف" sits on the right.
  const ordered = !!I18nManager.isRTL === !isEn() ? tabs() : [...tabs()].reverse();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.brand,
        tabBarInactiveTintColor: colors.muted,
        tabBarStyle: {
          backgroundColor: colors.header,
          borderTopColor: colors.border,
          ...(Platform.OS === "web" ? { height: 64 } : {}),
        },
        tabBarItemStyle: { alignSelf: "center" },
        tabBarLabelStyle: { fontFamily: FONT.semi, fontSize: 11 },
        sceneStyle: { backgroundColor: colors.surface },
        tabBarActiveBackgroundColor: colors.brandTertiary,
      }}
    >
      {ordered.map((t) => (
        <Tabs.Screen
          key={t.name}
          name={t.name}
          options={{
            title: t.title,
            tabBarButtonTestID: `tab-${t.name}`,
            tabBarIcon: ({ color, size }) => <Icon name={t.icon} size={size} color={color} />,
            ...(t.name === "notifications" && badge > 0
              ? { tabBarBadge: badge, tabBarBadgeStyle: { backgroundColor: colors.brandPrimary, color: colors.onBrandPrimary, borderWidth: 1, borderColor: colors.brand, fontFamily: FONT.bold, fontSize: 10 } }
              : {}),
          }}
        />
      ))}
    </Tabs>
  );
}
