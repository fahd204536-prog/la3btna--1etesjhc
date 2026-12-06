import { useQuery, useQueryClient } from "@tanstack/react-query";
import { tr, trAuto } from "@/src/i18n";
import dayjs from "dayjs";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { FlatList, Pressable, TextInput, View } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ActivityDetail, api, ChatMessage } from "@/src/api";
import { useAuth } from "@/src/auth";
import { Avatar } from "@/src/components/Avatar";
import { makeStyles, useTheme } from "@/src/theme";
import { useToast } from "@/src/toast";
import { EmptyState, FONT, Icon, Loader, ScreenBackground, ScreenHeader, Txt, L } from "@/src/ui";

export default function Chat() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors } = useTheme();
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const qc = useQueryClient();
  const { user } = useAuth();
  const me = user ? user.id : "";
  const list = useRef<FlatList<ChatMessage>>(null);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const act = useQuery({ queryKey: ["activity", id], queryFn: () => api<ActivityDetail>(`/activities/${id}`) });
  // polling every 3s keeps the chat live
  const q = useQuery({ queryKey: ["chat", id], queryFn: () => api<ChatMessage[]>(`/activities/${id}/messages`), refetchInterval: 3000, retry: false });
  const count = q.data?.length ?? 0;
  const PAGE = 200; // must match CHAT_PAGE on the backend
  const [older, setOlder] = useState<ChatMessage[]>([]);
  const [olderDone, setOlderDone] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const loadOlder = async () => {
    const first = older[0] ?? q.data?.[0];
    if (!first || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const page = await api<ChatMessage[]>(`/activities/${id}/messages?before=${encodeURIComponent(first.created_at)}`);
      setOlder((o) => [...page, ...o]);
      if (page.length < PAGE) setOlderDone(true);
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setLoadingOlder(false);
    }
  };
  const messages = older.length ? [...older, ...(q.data ?? []).filter((m) => !older.some((o) => o.id === m.id))] : q.data;
  useEffect(() => {
    if (count) setTimeout(() => list.current?.scrollToEnd({ animated: true }), 50);
    qc.invalidateQueries({ queryKey: ["activity-extras", id] });
  }, [count, id, qc]);

  const send = async () => {
    const t = text.trim();
    if (!t || sending) return;
    setSending(true);
    try {
      const m = await api<ChatMessage>(`/activities/${id}/messages`, { method: "POST", body: { text: t } });
      setText("");
      qc.setQueryData<ChatMessage[]>(["chat", id], (old) => [...(old ?? []), m]);
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setSending(false);
    }
  };

  return (
    <View style={s.root}>
      <ScreenBackground variant="silk" />
      <ScreenHeader title="دردشة الفعالية" subtitle={act.data?.title} onBack={() => (router.canGoBack() ? router.back() : router.replace(`/activity/${id}`))} />
      {q.isLoading ? (
        <Loader />
      ) : q.isError ? (
        <EmptyState testID="chat-locked" icon="lock-outline" title="انضم لتشارك في الدردشة" subtitle="الدردشة متاحة للمنظم واللاعبين المقبولين فقط" />
      ) : (
        <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }} keyboardVerticalOffset={0}>
          <FlatList
            ref={list}
            testID="chat-list"
            data={messages}
            keyExtractor={(m) => m.id}
            ListHeaderComponent={
              count >= PAGE && !olderDone ? (
                <Pressable testID="chat-load-older" onPress={loadOlder} style={{ alignSelf: "center", paddingVertical: 6 }}>
                  <Txt size={13} weight="semi" color={colors.brand}>{loadingOlder ? tr("جارٍ التحميل...", "Loading...") : tr("عرض الرسائل الأقدم", "Show older messages")}</Txt>
                </Pressable>
              ) : undefined
            }
            contentContainerStyle={{ padding: 16, gap: 10, flexGrow: 1 }}
            ListEmptyComponent={<EmptyState testID="chat-empty" icon="chat-outline" title="ابدأ المحادثة" subtitle="اتفقوا على التفاصيل والتكلفة هنا" />}
            renderItem={({ item: m }) => {
              const mine = m.user_id === me;
              if (m.system)
                return (
                  <View style={{ alignItems: "center", paddingVertical: 4 }} testID={`chat-system-${m.id}`}>
                    <View style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, backgroundColor: colors.surfaceTertiary, borderWidth: 1, borderColor: colors.borderStrong, maxWidth: "90%" }}>
                      <Txt size={12} color={colors.brand} style={{ textAlign: "center" }}>{m.text}</Txt>
                    </View>
                  </View>
                );
              return (
                <View style={[s.row, mine && s.rowMine]} testID={`chat-message-${m.id}`}>
                  {!mine && <Avatar name={m.user_name} photo={m.photo} size={32} />}
                  <View style={[s.bubble, mine ? s.mine : s.theirs, m.is_organizer && !mine && s.org]}>
                    {!mine && (
                      <Txt weight="bold" size={12} color={colors.brand}>
                        {m.user_name}
                        {m.is_organizer ? " • المنظم" : ""}
                      </Txt>
                    )}
                    <Txt size={15} style={{ lineHeight: 24 }}>
                      {m.text}
                    </Txt>
                    <Txt size={10} color={colors.muted}>
                      {dayjs(m.created_at).format("h:mm A")}
                    </Txt>
                  </View>
                </View>
              );
            }}
          />
          <View style={[s.composer, { paddingBottom: insets.bottom + 8 }]}>
            <TextInput
              testID="chat-input"
              value={text}
              onChangeText={setText}
              placeholder={trAuto("اكتب رسالة...")}
              placeholderTextColor={colors.muted}
              multiline
              maxLength={1000}
              style={s.input}
            />
            <Pressable testID="chat-send" onPress={send} disabled={!text.trim() || sending} style={[s.send, (!text.trim() || sending) && { opacity: 0.5 }]}>
              <Icon name="send" size={22} color={colors.onBrandPrimary} style={{ transform: [{ scaleX: -1 }] }} />
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      )}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  row: { flexDirection: L.ROW, alignItems: "flex-end", gap: 8 },
  rowMine: { flexDirection: L.ROW === "row" ? "row-reverse" : "row" },
  bubble: { maxWidth: "78%", gap: 2, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 16, borderWidth: 1 },
  mine: { backgroundColor: c.brandPrimary, borderColor: c.brand },
  theirs: { backgroundColor: c.surfaceSecondary, borderColor: c.border },
  org: { borderColor: c.brand, backgroundColor: c.brandTertiary },
  composer: { flexDirection: L.ROW, alignItems: "flex-end", gap: 8, paddingHorizontal: 12, paddingTop: 8, borderTopWidth: 1, borderTopColor: c.border, backgroundColor: c.header },
  input: { flex: 1, minHeight: 44, maxHeight: 120, borderRadius: 22, paddingHorizontal: 16, paddingVertical: 10, backgroundColor: c.surfaceTertiary, color: c.onSurface, fontFamily: FONT.regular, fontSize: 15, textAlign: L.ALIGN },
  send: { width: 44, height: 44, borderRadius: 22, backgroundColor: c.brandPrimary, borderWidth: 1, borderColor: c.brand, alignItems: "center", justifyContent: "center" },
}));
