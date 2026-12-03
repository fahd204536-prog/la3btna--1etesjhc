import dayjs from "dayjs";
import { View } from "react-native";

import { makeStyles, useTheme } from "@/src/theme";
import { Icon, ROW, Txt } from "@/src/ui";

export function RatingSummary({ rating, played }: { rating: { avg: number | null; count: number }; played: number }) {
  const { colors } = useTheme();
  const s = useStyles();
  const items = [
    { label: "التقييم", value: rating.avg != null ? `★ ${rating.avg}` : "—", id: "rating-avg" },
    { label: "عدد التقييمات", value: String(rating.count), id: "rating-count" },
    { label: "مباريات لعبها", value: String(played), id: "played-count" },
  ];
  return (
    <View style={{ flexDirection: ROW, gap: 8 }}>
      {items.map((i) => (
        <View key={i.id} style={s.stat} testID={i.id}>
          <Txt weight="bold" size={20} color={colors.brand}>
            {i.value}
          </Txt>
          <Txt size={11} color={colors.onSurfaceSecondary}>
            {i.label}
          </Txt>
        </View>
      ))}
    </View>
  );
}

export function UserComments({ comments }: { comments: { stars: number; comment: string; rater_name: string; activity_title: string; created_at: string }[] }) {
  const { colors } = useTheme();
  const s = useStyles();
  if (!comments.length) return null;
  return (
    <View style={{ gap: 8 }} testID="user-comments">
      <Txt weight="bold" size={16} color={colors.brand}>
        آخر التعليقات
      </Txt>
      {comments.map((c, i) => (
        <View key={i} style={s.comment}>
          <View style={{ flexDirection: ROW, alignItems: "center", gap: 4 }}>
            <Icon name="star" size={14} color={colors.brand} />
            <Txt weight="bold" size={13}>
              {c.stars} • {c.rater_name}
            </Txt>
            <Txt size={11} color={colors.muted} style={{ flex: 1 }} numberOfLines={1}>
              {" "}
              • {c.activity_title} • {dayjs(c.created_at).format("D MMM")}
            </Txt>
          </View>
          <Txt size={13}>{c.comment}</Txt>
        </View>
      ))}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  stat: { flex: 1, alignItems: "center", gap: 2, paddingVertical: 12, borderRadius: 14, borderWidth: 1, borderColor: c.border, backgroundColor: c.surfaceSecondary },
  comment: { gap: 4, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: c.border, backgroundColor: c.surfaceSecondary },
}));
