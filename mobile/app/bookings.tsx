import { useQuery } from "@tanstack/react-query";
import { router, useFocusEffect } from "expo-router";
import { useCallback } from "react";
import { FlatList, RefreshControl, View } from "react-native";

import { api, Booking } from "@/src/api";
import { BookingCard } from "@/src/components/BookingCard";
import { makeStyles, useTheme } from "@/src/theme";
import { Button, EmptyState, Loader, ScreenBackground, ScreenHeader } from "@/src/ui";

export default function MyBookings() {
  const { colors } = useTheme();
  const s = useStyles();
  const q = useQuery({ queryKey: ["my-bookings"], queryFn: () => api<Booking[]>("/bookings/mine") });
  useFocusEffect(
    useCallback(() => {
      q.refetch();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []),
  );
  return (
    <View style={s.root}>
      <ScreenBackground variant="silk" />
      <ScreenHeader title="حجوزاتي" subtitle="حجوزات الملاعب بالساعة" onBack={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)/profile"))} />
      {q.isLoading ? (
        <Loader />
      ) : (
        <FlatList
          testID="my-bookings-list"
          data={q.data}
          keyExtractor={(b) => b.id}
          contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 32 }}
          refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => { q.refetch(); }} tintColor={colors.brand} />}
          renderItem={({ item }) => <BookingCard b={item} mode="user" />}
          ListEmptyComponent={
            <EmptyState
              testID="my-bookings-empty"
              icon="calendar-blank-outline"
              title="لا توجد حجوزات بعد"
              action={<Button testID="my-bookings-browse" title="تصفح الملاعب" small onPress={() => router.replace("/(tabs)?mode=venues")} style={{ marginTop: 8 }} />}
            />
          }
        />
      )}
    </View>
  );
}

const useStyles = makeStyles((c) => ({ root: { flex: 1, backgroundColor: c.surface } }));
