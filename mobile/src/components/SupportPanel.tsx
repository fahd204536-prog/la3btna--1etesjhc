// Owner admin: customer support inbox (tickets from backend/support.py).
import { useQuery } from "@tanstack/react-query";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, View } from "react-native";

import { api } from "@/src/api";
import { formatAgo } from "@/src/hooks";
import { STATUS_LABEL, SUPPORT_CATEGORIES, SupportStatus, SupportTicket } from "@/src/support";
import { makeStyles, useTheme } from "@/src/theme";
import { Badge, Chip, EmptyState, Loader, Txt, L } from "@/src/ui";

export function SupportPanel() {
  const { colors } = useTheme();
  const s = useStyles();
  const [status, setStatus] = useState<"" | SupportStatus>("");
  const q = useQuery({ queryKey: ["admin-support", status], queryFn: () => api<SupportTicket[]>(`/admin/support${status ? `?status=${status}` : ""}`) });
  useFocusEffect(useCallback(() => void q.refetch(), [])); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <View style={{ gap: 10 }} testID="admin-support">
      <View style={{ flexDirection: L.ROW, flexWrap: "wrap", gap: 8 }}>
        {([["", "المفتوحة"], ["open", "بانتظار الرد"], ["answered", "تم الرد"], ["closed", "مغلقة"]] as const).map(([k, label]) => (
          <Chip key={k || "all"} testID={`admin-support-filter-${k || "all"}`} label={label} selected={status === k} onPress={() => setStatus(k)} />
        ))}
      </View>
      {q.isLoading ? (
        <Loader />
      ) : !q.data?.length ? (
        <EmptyState testID="admin-support-empty" icon="lifebuoy" title="لا توجد تذاكر" />
      ) : (
        q.data.map((t) => (
          <Pressable key={t.id} testID={`admin-support-${t.id}`} onPress={() => router.push(`/support/${t.id}`)} style={[s.card, t.unread_owner && { borderColor: colors.brand }]}>
            <View style={{ flexDirection: L.ROW, alignItems: "center", gap: 8 }}>
              <Txt weight="bold" size={14} style={{ flex: 1 }} numberOfLines={1}>{t.subject}</Txt>
              {t.unread_owner && <View style={s.dot} />}
              <Badge label={STATUS_LABEL[t.status]} color={t.status === "open" ? colors.brand : t.status === "answered" ? colors.success : colors.muted} />
            </View>
            <Txt size={12} color={colors.onSurfaceSecondary}>
              {t.user_name} · {SUPPORT_CATEGORIES.find((c) => c.key === t.category)?.label ?? t.category} · {formatAgo(t.updated_at)}
            </Txt>
            <Txt size={13} numberOfLines={2}>{t.last_message}</Txt>
          </Pressable>
        ))
      )}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  card: { gap: 6, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: c.border, backgroundColor: c.surfaceSecondary },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: c.brand },
}));
