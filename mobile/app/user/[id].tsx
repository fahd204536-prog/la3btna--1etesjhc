import { useQuery } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, PublicProfile } from "@/src/api";
import { useAuth } from "@/src/auth";
import { Avatar } from "@/src/components/Avatar";
import { RatingSummary, UserComments } from "@/src/components/RatingSummary";
import { makeStyles } from "@/src/theme";
import { Button, EmptyState, Loader, ScreenBackground, ScreenHeader, Txt } from "@/src/ui";

export default function UserProfile() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const q = useQuery({ queryKey: ["user-profile", id], queryFn: () => api<PublicProfile>(`/users/${id}/profile`) });
  return (
    <View style={s.root}>
      <ScreenBackground variant="silk" />
      <ScreenHeader title="ملف اللاعب" onBack={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)"))} />
      {q.isLoading ? (
        <Loader />
      ) : !q.data ? (
        <EmptyState testID="user-missing" icon="account-off-outline" title="المستخدم غير موجود" />
      ) : (
        <ScrollView contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: insets.bottom + 24, alignItems: "stretch" }}>
          <View style={{ alignItems: "center", gap: 8 }}>
            <Avatar name={q.data.name} photo={q.data.photo} size={96} testID="user-avatar" />
            <Txt weight="bold" size={22} testID="user-name">
              {q.data.name}
            </Txt>
          </View>
          <RatingSummary rating={q.data.rating} played={q.data.played} />
          <UserComments comments={q.data.comments} />
          {user && user.id !== id && (
            <Button testID="user-report-button" title="إبلاغ / شكوى" icon="flag-outline" variant="secondary" onPress={() => router.push(`/report?user_id=${id}&name=${encodeURIComponent(q.data!.name)}`)} />
          )}
        </ScrollView>
      )}
    </View>
  );
}

const useStyles = makeStyles((c) => ({ root: { flex: 1, backgroundColor: c.surface } }));
