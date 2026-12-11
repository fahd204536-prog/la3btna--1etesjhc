import { useQuery, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import { router, useLocalSearchParams } from "expo-router";
import { ComponentRef, useEffect, useRef, useState } from "react";
import { Alert, Pressable, ScrollView, TextInput, View } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "@/src/api";
import { useAuth } from "@/src/auth";
import { tr, trAuto } from "@/src/i18n";
import { STATUS_LABEL, SUPPORT_CATEGORIES, SupportTicket } from "@/src/support";
import { makeStyles, useTheme } from "@/src/theme";
import { useToast } from "@/src/toast";
import { EmptyState, FONT, Icon, Loader, ScreenBackground, ScreenHeader, Txt, L } from "@/src/ui";

export default function TicketThread() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors } = useTheme();
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const qc = useQueryClient();
  const { user } = useAuth();
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const q = useQuery({ queryKey: ["support-ticket", id], queryFn: () => api<SupportTicket>(`/support/tickets/${id}`), refetchInterval: 15000 });
  const t = q.data;
  const asSupport = !!t && !!user && user.role === "owner" && t.user_id !== user.id;
  const count = t?.messages?.length ?? 0;
  useEffect(() => {
    if (count) setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 50);
  }, [count]);

  const refresh = (next: SupportTicket) => {
    qc.setQueryData(["support-ticket", id], next);
    qc.invalidateQueries({ queryKey: ["support-tickets"] });
    qc.invalidateQueries({ queryKey: ["admin-support"] });
  };
  const send = async () => {
    const v = text.trim();
    if (!v || sending) return;
    setSending(true);
    try {
      refresh(await api<SupportTicket>(`/support/tickets/${id}/messages`, { method: "POST", body: { text: v } }));
      setText("");
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setSending(false);
    }
  };
  const close = () =>
    Alert.alert(tr("إغلاق التذكرة", "Close ticket"), tr("تبي تغلق التذكرة؟ تقدر تفتح تذكرة جديدة بأي وقت.", "Close this ticket? You can open a new one any time."), [
      { text: tr("إلغاء", "Cancel"), style: "cancel" },
      {
        text: tr("إغلاق", "Close"),
        style: "destructive",
        onPress: async () => {
          try {
            await api(`/support/tickets/${id}/close`, { method: "POST" });
            await q.refetch();
            qc.invalidateQueries({ queryKey: ["support-tickets"] });
            qc.invalidateQueries({ queryKey: ["admin-support"] });
          } catch (e: any) {
            toast(e.message, "error");
          }
        },
      },
    ]);

  const category = SUPPORT_CATEGORIES.find((c) => c.key === t?.category)?.label ?? "";
  return (
    <View style={s.root}>
      <ScreenBackground variant="silk" />
      <ScreenHeader title={t?.subject ?? tr("تذكرة دعم", "Support ticket")} subtitle={t ? `${trAuto(category)} · ${tr(STATUS_LABEL[t.status], t.status)}` : undefined} onBack={() => (router.canGoBack() ? router.back() : router.replace("/support"))} />
      {q.isLoading ? (
        <Loader />
      ) : !t ? (
        <EmptyState testID="support-missing" icon="help-circle-outline" title="التذكرة غير موجودة" />
      ) : (
        <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
          <ScrollView ref={scroll} contentContainerStyle={{ padding: 16, gap: 10 }}>
            {asSupport && (
              <View style={s.info} testID="support-user-info">
                <Txt size={12} color={colors.onSurfaceSecondary}>
                  {t.user_name} · {t.user_email}
                  {t.platform ? ` · ${t.platform}` : ""}
                  {t.app_version ? ` · v${t.app_version}` : ""}
                </Txt>
                <Pressable onPress={() => router.push(`/user/${t.user_id}`)} testID="support-open-user">
                  <Txt size={12} weight="semi" color={colors.brand}>فتح ملف المستخدم</Txt>
                </Pressable>
              </View>
            )}
            {t.messages?.map((m, i) => {
              const mine = asSupport ? m.from === "support" : m.from === "user";
              return (
                <View key={i} style={[s.row, mine && s.rowMine]} testID={`support-msg-${i}`}>
                  <View style={[s.bubble, mine ? s.mine : s.theirs]}>
                    {m.from === "support" && !asSupport && <Txt weight="bold" size={12} color={colors.brand}>خدمة العملاء</Txt>}
                    <Txt size={15} style={{ lineHeight: 24 }}>{m.text}</Txt>
                    <Txt size={10} color={colors.muted}>{dayjs(m.at).format("D/M h:mm A")}</Txt>
                  </View>
                </View>
              );
            })}
            {t.status !== "closed" && (
              <Pressable onPress={close} testID="support-close" style={{ alignSelf: "center", padding: 8 }}>
                <Txt size={13} weight="semi" color={colors.muted}>{asSupport ? "إغلاق التذكرة (تم الحل)" : "انحلت مشكلتي — أغلق التذكرة"}</Txt>
              </Pressable>
            )}
          </ScrollView>
          {t.status === "closed" ? (
            <View style={[s.composer, { paddingBottom: insets.bottom + 8, justifyContent: "center" }]}>
              <Txt size={13} color={colors.muted}>التذكرة مغلقة</Txt>
            </View>
          ) : (
            <View style={[s.composer, { paddingBottom: insets.bottom + 8 }]}>
              <TextInput
                testID="support-reply"
                value={text}
                onChangeText={setText}
                placeholder={tr("اكتب ردك...", "Write a reply...")}
                placeholderTextColor={colors.muted}
                multiline
                maxLength={3000}
                style={s.input}
              />
              <Pressable testID="support-send" onPress={send} disabled={!text.trim() || sending} style={[s.send, (!text.trim() || sending) && { opacity: 0.5 }]}>
                <Icon name="send" size={22} color={colors.onBrandPrimary} style={{ transform: [{ scaleX: -1 }] }} />
              </Pressable>
            </View>
          )}
        </KeyboardAvoidingView>
      )}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  info: { gap: 4, padding: 10, borderRadius: 12, borderWidth: 1, borderColor: c.border, backgroundColor: c.surfaceTertiary },
  row: { flexDirection: L.ROW, alignItems: "flex-end", gap: 8 },
  rowMine: { flexDirection: L.ROW === "row" ? "row-reverse" : "row" },
  bubble: { maxWidth: "82%", gap: 2, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 16, borderWidth: 1 },
  mine: { backgroundColor: c.brandPrimary, borderColor: c.brand },
  theirs: { backgroundColor: c.surfaceSecondary, borderColor: c.border },
  composer: { flexDirection: L.ROW, alignItems: "flex-end", gap: 8, paddingHorizontal: 12, paddingTop: 8, borderTopWidth: 1, borderTopColor: c.border, backgroundColor: c.header },
  input: { flex: 1, minHeight: 44, maxHeight: 120, borderRadius: 22, paddingHorizontal: 16, paddingVertical: 10, backgroundColor: c.surfaceTertiary, color: c.onSurface, fontFamily: FONT.regular, fontSize: 15, textAlign: L.ALIGN },
  send: { width: 44, height: 44, borderRadius: 22, backgroundColor: c.brandPrimary, borderWidth: 1, borderColor: c.brand, alignItems: "center", justifyContent: "center" },
}));
