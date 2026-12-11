import { useQuery } from "@tanstack/react-query";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api } from "@/src/api";
import { formatAgo } from "@/src/hooks";
import { isEn, tr } from "@/src/i18n";
import { STATUS_LABEL, SupportTicket } from "@/src/support";
import { makeStyles, useTheme } from "@/src/theme";
import { Badge, Button, Icon, Loader, ScreenBackground, ScreenHeader, Txt, L } from "@/src/ui";

export default function Support() {
  const { colors } = useTheme();
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const [open, setOpen] = useState<number | null>(null);
  const faq = useQuery({ queryKey: ["support-faq", isEn()], queryFn: () => api<{ q: string; a: string }[]>(`/support/faq?lang=${isEn() ? "en" : "ar"}`) });
  const tickets = useQuery({ queryKey: ["support-tickets"], queryFn: () => api<SupportTicket[]>("/support/tickets") });
  useFocusEffect(useCallback(() => void tickets.refetch(), [])); // eslint-disable-line react-hooks/exhaustive-deps
  const statusColor = (t: SupportTicket) => (t.status === "answered" ? colors.success : t.status === "open" ? colors.brand : colors.muted);
  return (
    <View style={s.root}>
      <ScreenBackground variant="silk" />
      <ScreenHeader title="خدمة العملاء" subtitle={tr("نرد عليك داخل التطبيق", "We reply inside the app")} onBack={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)/profile"))} />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: insets.bottom + 24 }}>
        <Button testID="support-new" title="تواصل معنا" icon="message-plus-outline" onPress={() => router.push("/support/new")} />

        <Txt weight="bold" size={16}>تذاكري</Txt>
        {tickets.isLoading ? (
          <Loader />
        ) : !tickets.data?.length ? (
          <Txt size={13} color={colors.muted}>ما عندك تذاكر. إذا واجهتك مشكلة اضغط «تواصل معنا».</Txt>
        ) : (
          tickets.data.map((t) => (
            <Pressable key={t.id} testID={`support-ticket-${t.id}`} onPress={() => router.push(`/support/${t.id}`)} style={[s.card, t.unread_user && { borderColor: colors.brand }]}>
              <View style={{ flexDirection: L.ROW, alignItems: "center", gap: 8 }}>
                <Txt weight="bold" size={14} style={{ flex: 1 }} numberOfLines={1}>{t.subject}</Txt>
                <Badge label={tr(STATUS_LABEL[t.status], t.status)} color={statusColor(t)} />
              </View>
              <Txt size={12} color={colors.onSurfaceSecondary} numberOfLines={2}>{t.last_message}</Txt>
              <Txt size={11} color={colors.muted}>{formatAgo(t.updated_at)}</Txt>
            </Pressable>
          ))
        )}

        <Txt weight="bold" size={16} style={{ marginTop: 8 }}>أسئلة شائعة</Txt>
        {faq.isLoading ? (
          <Loader />
        ) : (
          faq.data?.map((f, i) => (
            <Pressable key={i} testID={`support-faq-${i}`} onPress={() => setOpen(open === i ? null : i)} style={s.card}>
              <View style={{ flexDirection: L.ROW, alignItems: "center", gap: 8 }}>
                <Txt weight="semi" size={14} style={{ flex: 1 }}>{f.q}</Txt>
                <Icon name={open === i ? "chevron-up" : "chevron-down"} size={20} color={colors.muted} />
              </View>
              {open === i && <Txt size={13} color={colors.onSurfaceSecondary} style={{ lineHeight: 22 }}>{f.a}</Txt>}
            </Pressable>
          ))
        )}
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  card: { gap: 6, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: c.border, backgroundColor: c.surfaceSecondary },
}));
