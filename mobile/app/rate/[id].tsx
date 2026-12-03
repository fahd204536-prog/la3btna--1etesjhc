import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ActivityDetail, api } from "@/src/api";
import { useAuth } from "@/src/auth";
import { useExtras } from "@/src/components/ActivityExtras";
import { Avatar } from "@/src/components/Avatar";
import { makeStyles, useTheme } from "@/src/theme";
import { useToast } from "@/src/toast";
import { Button, EmptyState, Icon, Input, Loader, ScreenBackground, ScreenHeader, Txt, L } from "@/src/ui";

function RateRow({ aid, p, photo, done }: { aid: string; p: { id: string; name: string; is_organizer: boolean }; photo?: string; done: boolean }) {
  const { colors } = useTheme();
  const s = useStyles();
  const toast = useToast();
  const qc = useQueryClient();
  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!stars) return toast("اختر عدد النجوم", "error");
    setBusy(true);
    try {
      await api(`/activities/${aid}/ratings`, { method: "POST", body: { ratee_id: p.id, stars, comment: comment.trim() } });
      toast(`تم تقييم ${p.name}`);
      qc.invalidateQueries({ queryKey: ["activity-extras", aid] });
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={s.card} testID={`rate-row-${p.id}`}>
      <View style={{ flexDirection: L.ROW, alignItems: "center", gap: 10 }}>
        <Avatar name={p.name} photo={photo} size={40} />
        <Txt weight="bold" size={15} style={{ flex: 1 }}>
          {p.name}
          {p.is_organizer ? " (المنظم)" : ""}
        </Txt>
        {done && <Txt color={colors.success}>✓ تم التقييم</Txt>}
      </View>
      {!done && (
        <>
          <View style={{ flexDirection: L.ROW, gap: 4, justifyContent: "center" }}>
            {[1, 2, 3, 4, 5].map((n) => (
              <Pressable key={n} testID={`rate-star-${p.id}-${n}`} onPress={() => setStars(n)} hitSlop={4} style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}>
                <Icon name={n <= stars ? "star" : "star-outline"} size={32} color={colors.brand} />
              </Pressable>
            ))}
          </View>
          <Input testID={`rate-comment-${p.id}`} label="تعليق (اختياري)" value={comment} onChangeText={setComment} maxLength={300} />
          <Button testID={`rate-submit-${p.id}`} title="إرسال التقييم" small loading={busy} onPress={submit} />
        </>
      )}
    </View>
  );
}

export default function RatePlayers() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const act = useQuery({ queryKey: ["activity", id], queryFn: () => api<ActivityDetail>(`/activities/${id}`) });
  const ex = useExtras(id);
  if (!act.data || !ex.data) return <View style={s.root}><Loader /></View>;
  const me = user ? user.id : "";
  const others = act.data.players.filter((p) => p.id !== me);
  return (
    <View style={s.root}>
      <ScreenBackground variant="silk" />
      <ScreenHeader title="قيّم لاعبي المباراة" subtitle={act.data.title} onBack={() => (router.canGoBack() ? router.back() : router.replace(`/activity/${id}`))} />
      <KeyboardAwareScrollView bottomOffset={24} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: insets.bottom + 24 }}>
        {!ex.data.ended ? (
          <EmptyState testID="rate-not-ended" icon="timer-sand" title="التقييم متاح بعد انتهاء الفعالية" />
        ) : (
          others.map((p) => <RateRow key={p.id} aid={id} p={p} photo={ex.data!.people[p.id]?.photo} done={ex.data!.rated_ids.includes(p.id)} />)
        )}
      </KeyboardAwareScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  card: { gap: 10, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: c.border, backgroundColor: c.surfaceSecondary },
}));
