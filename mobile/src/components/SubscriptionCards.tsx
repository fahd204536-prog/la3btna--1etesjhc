import { router } from "expo-router";
import { isEn } from "@/src/i18n";
import { Pressable, View } from "react-native";

import { Negotiation, Subscription } from "@/src/api";
import { durationLabel, sar } from "@/src/cart";
import { formatAgo } from "@/src/hooks";
import { makeStyles, useTheme } from "@/src/theme";
import { Badge, Icon, Txt, L } from "@/src/ui";

export const NEG_STATUS: Record<Negotiation["status"], string> = {
  open: "قيد التفاوض",
  agreed: "تم الاتفاق — بانتظار الدفع",
  rejected: "مرفوض",
  withdrawn: "منسحب",
  paid: "مدفوع ومفعّل",
};

export function SubscriptionCard({ s: x, showUser }: { s: Subscription; showUser?: boolean }) {
  const { colors } = useTheme();
  const s = useStyles();
  const active = x.status === "active";
  return (
    <View style={s.card} testID={`subscription-${x.id}`}>
      <View style={{ flexDirection: L.ROW, alignItems: "center", gap: 8 }}>
        <Icon name="card-account-details-star-outline" size={22} color={colors.brand} />
        <View style={{ flex: 1 }}>
          <Txt weight="bold" size={15} numberOfLines={1}>
            {x.plan_title}
          </Txt>
          <Txt size={12} color={colors.onSurfaceSecondary} numberOfLines={1}>
            {showUser ? x.user_name : x.venue_name}
            {x.negotiation_id ? " • باتفاق تفاوض" : ""}
          </Txt>
        </View>
        <Badge label={active ? "نشط" : "ملغي"} color={active ? colors.success : colors.error} testID={`subscription-status-${x.id}`} />
      </View>
      <Txt size={13}>
        {sar(x.price)} • {durationLabel(x.duration_value, x.duration_unit)} • {x.sessions ? `${x.sessions} حصة` : "حصص غير محدودة"} • {x.people} شخص
      </Txt>
      {x.start_date && (
        <Txt size={12} color={colors.brand} testID={`subscription-dates-${x.id}`}>
          من {x.start_date} إلى {x.end_date}
        </Txt>
      )}
      {showUser && (
        <Txt size={12} color={colors.muted}>
          عمولة {x.commission_percent}% = {sar(x.commission)}
        </Txt>
      )}
    </View>
  );
}

export function NegotiationRow({ n, side }: { n: Negotiation; side: "user" | "venue" | "admin" }) {
  const { colors } = useTheme();
  const s = useStyles();
  const last = n.offers[n.offers.length - 1];
  const myTurn = n.status === "open" && n.awaiting === side;
  return (
    <Pressable testID={`negotiation-${n.id}`} onPress={() => router.push(`/negotiation/${n.id}`)} style={s.card}>
      <View style={{ flexDirection: L.ROW, alignItems: "center", gap: 8 }}>
        <Icon name="handshake-outline" size={22} color={colors.brand} />
        <View style={{ flex: 1 }}>
          <Txt weight="bold" size={15} numberOfLines={1}>
            {n.plan_title}
          </Txt>
          <Txt size={12} color={colors.onSurfaceSecondary} numberOfLines={1}>
            {side === "user" ? n.venue_name : side === "venue" ? n.user_name : `${n.user_name} ↔ ${n.venue_name}`} • {formatAgo(n.updated_at)}
          </Txt>
        </View>
        <Icon name={isEn() ? "chevron-right" : "chevron-left"} size={20} color={colors.muted} />
      </View>
      <View style={{ flexDirection: L.ROW, alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <Badge label={NEG_STATUS[n.status]} color={n.status === "paid" || n.status === "agreed" ? colors.success : n.status === "open" ? colors.brand : colors.error} />
        {myTurn && <Badge label="بانتظار ردك" color={colors.warning} testID={`negotiation-my-turn-${n.id}`} />}
        <Txt weight="bold" size={14} color={colors.brand}>
          آخر عرض: {sar(last.price)}
        </Txt>
      </View>
    </Pressable>
  );
}

const useStyles = makeStyles((c) => ({
  card: { gap: 8, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: c.border, backgroundColor: c.surfaceSecondary },
}));
