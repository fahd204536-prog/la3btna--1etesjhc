import { useQuery, useQueryClient } from "@tanstack/react-query";
import { isEn } from "@/src/i18n";
import dayjs from "dayjs";
import { router } from "expo-router";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { Activity, api, Extras } from "@/src/api";
import { useAuth } from "@/src/auth";
import { sar } from "@/src/cart";
import { Avatar } from "@/src/components/Avatar";
import { makeStyles, useTheme } from "@/src/theme";
import { useToast } from "@/src/toast";
import { Badge, Button, Chip, HScroll, Icon, Input, Txt, L } from "@/src/ui";

type A = Activity & { is_organizer: boolean; players: { id: string; name: string; is_organizer: boolean }[] };
const DAYS = Array.from({ length: 14 }, (_, i) => dayjs().startOf("day").add(i, "day"));
const HOURS = Array.from({ length: 36 }, (_, i) => ({ h: 6 + Math.floor(i / 2), m: (i % 2) * 30 }));
const ksa = (d: dayjs.Dayjs, t: { h: number; m: number }) => `${d.format("YYYY-MM-DD")}T${String(t.h).padStart(2, "0")}:${String(t.m).padStart(2, "0")}:00+03:00`;

export function useExtras(id: string) {
  return useQuery({ queryKey: ["activity-extras", id], queryFn: () => api<Extras>(`/activities/${id}/extras`), refetchInterval: 15000 });
}

function ConfirmBox({ a, onDone }: { a: A; onDone: () => void }) {
  const { colors } = useTheme();
  const s = useStyles();
  const toast = useToast();
  const [edit, setEdit] = useState(false);
  const [day, setDay] = useState(0);
  const [time, setTime] = useState(-1);
  const [busy, setBusy] = useState(false);
  const confirm = async () => {
    if (edit && time < 0) return toast("اختر الوقت الجديد", "error");
    setBusy(true);
    try {
      await api(`/activities/${a.id}/confirm`, { method: "POST", body: edit ? { starts_at: ksa(DAYS[day], HOURS[time]) } : {} });
      toast("تم تأكيد المباراة وإشعار اللاعبين ✓");
      onDone();
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={[s.card, { borderColor: colors.warning }]} testID="activity-confirm-banner">
      <View style={{ flexDirection: L.ROW, alignItems: "center", gap: 8 }}>
        <Icon name="account-check" size={22} color={colors.warning} />
        <Txt weight="bold" size={15} style={{ flex: 1 }}>
          اكتمل العدد — أكّد المباراة
        </Txt>
      </View>
      <View style={{ flexDirection: L.ROW, gap: 8 }}>
        <Chip tall testID="confirm-keep-time" label="نفس الموعد" selected={!edit} onPress={() => setEdit(false)} />
        <Chip tall testID="confirm-edit-time" label="تعديل الموعد" selected={edit} onPress={() => setEdit(true)} />
      </View>
      {edit && (
        <>
          <HScroll contentContainerStyle={{ gap: 8 }}>
            {DAYS.map((d, i) => (
              <Chip key={i} tall testID={`confirm-day-${i}`} label={i === 0 ? "اليوم" : i === 1 ? "غداً" : d.format("ddd D/M")} selected={day === i} onPress={() => setDay(i)} />
            ))}
          </HScroll>
          <HScroll contentContainerStyle={{ gap: 8 }}>
            {HOURS.map((t, i) => (
              <Chip key={i} tall testID={`confirm-time-${i}`} label={dayjs().hour(t.h).minute(t.m).format("h:mm A")} selected={time === i} onPress={() => setTime(i)} />
            ))}
          </HScroll>
        </>
      )}
      <Button testID="activity-confirm-button" title="تأكيد اللعب" icon="check-decagram" loading={busy} onPress={confirm} />
    </View>
  );
}

// Info only: the venue rental is paid in cash to the venue owner.
function CostSplit({ a, ex, refetch }: { a: A; ex: Extras; refetch: () => void }) {
  const { colors } = useTheme();
  const s = useStyles();
  const toast = useToast();
  const [share, setShare] = useState("");
  const [busy, setBusy] = useState(false);
  const c = ex.cost!;
  const saveShare = async () => {
    if (!(Number(share) > 0)) return toast("أدخل مبلغاً صحيحاً", "error");
    if (Number(share) > c.total) return toast("النصيب لا يمكن أن يتجاوز تكلفة الحجز", "error");
    setBusy(true);
    try {
      await api(`/activities/${a.id}/share`, { method: "PATCH", body: { amount: Number(share) } });
      setShare("");
      toast("تم تحديث نصيب اللاعب");
      refetch();
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={s.card} testID="activity-cost-split">
      <View style={{ flexDirection: L.ROW, justifyContent: "space-between", alignItems: "center" }}>
        <Txt weight="bold" size={16}>
          تكلفة الحجز
        </Txt>
        <Txt weight="bold" size={16} color={colors.brand} testID="cost-total">
          {sar(c.total)}
        </Txt>
      </View>
      <Txt size={14} testID="cost-share">
        نصيب كل لاعب: {sar(c.share)}
      </Txt>
      <View style={{ flexDirection: L.ROW, alignItems: "center", gap: 6 }}>
        <Icon name="cash" size={18} color={colors.brand} />
        <Txt size={12} color={colors.onSurfaceSecondary} testID="cost-cash-note">
          يُدفع نقداً لصاحب الملعب
        </Txt>
      </View>
      {c.booking_cancelled && (
        <Txt size={13} color={colors.error} testID="cost-booking-cancelled">
          أُلغي حجز الملعب
        </Txt>
      )}
      {a.is_organizer && !c.booking_cancelled && (
        <View style={{ flexDirection: L.ROW, gap: 8, alignItems: "flex-end" }}>
          <View style={{ flex: 1 }}>
            <Input testID="cost-share-input" label="تعديل نصيب اللاعب (ر.س)" keyboardType="decimal-pad" value={share} onChangeText={setShare} placeholder={String(c.share)} />
          </View>
          <Button testID="cost-share-save" title="حفظ" small style={{ height: 50 }} loading={busy} onPress={saveShare} />
        </View>
      )}
      {ex.is_member && (
        <Pressable testID="cost-dues-link" onPress={() => router.push("/dues")} style={{ flexDirection: L.ROW, alignItems: "center", gap: 6, minHeight: 44 }}>
          <Icon name="check-decagram" size={18} color={colors.success} />
          <Txt size={12} color={colors.onSurfaceSecondary} style={{ flex: 1 }}>
            مشاركتك مؤكدة ✓ — رسوم الجدية تُضاف إلى «مستحقاتي»
          </Txt>
          <Icon name={isEn() ? "chevron-right" : "chevron-left"} size={18} color={colors.muted} />
        </Pressable>
      )}
    </View>
  );
}

export function ActivityTop({ a }: { a: A }) {
  const { colors } = useTheme();
  const s = useStyles();
  const qc = useQueryClient();
  const { user } = useAuth();
  const ex = useExtras(a.id);
  if (!ex.data) return null;
  const d = ex.data;
  const refresh = () => {
    ex.refetch();
    qc.invalidateQueries({ queryKey: ["activity", a.id] });
  };
  const me = user ? user.id : "";
  const toRate = d.ended && d.is_member && a.players.some((p) => p.id !== me && !d.rated_ids.includes(p.id));
  return (
    <View style={{ gap: 12 }}>
      {a.status === "confirmed" && (
        <View style={[s.card, { borderColor: colors.success, flexDirection: L.ROW, alignItems: "center" }]} testID="activity-confirmed">
          <Icon name="check-decagram" size={22} color={colors.success} />
          <Txt weight="bold" size={15} color={colors.success}>
            المباراة مؤكدة ✓
          </Txt>
        </View>
      )}
      {a.is_organizer && d.is_full && a.status !== "confirmed" && !d.ended && <ConfirmBox a={a} onDone={refresh} />}
      {d.is_member ? (
        <Pressable testID="activity-chat-button" onPress={() => router.push(`/chat/${a.id}`)} style={[s.card, { flexDirection: L.ROW, alignItems: "center" }]}>
          <Icon name="chat-processing-outline" size={24} color={colors.brand} />
          <Txt weight="bold" size={15} style={{ flex: 1 }}>
            دردشة الفعالية
          </Txt>
          {d.unread > 0 && <Badge label={`${d.unread} جديدة`} color={colors.warning} testID="activity-chat-unread" />}
          <Icon name={isEn() ? "chevron-right" : "chevron-left"} size={20} color={colors.muted} />
        </Pressable>
      ) : (
        <View style={[s.card, { flexDirection: L.ROW, alignItems: "center" }]} testID="activity-chat-locked">
          <Icon name="lock-outline" size={22} color={colors.muted} />
          <Txt size={14} color={colors.muted}>
            انضم لتشارك في الدردشة
          </Txt>
        </View>
      )}
      {d.cost && <CostSplit a={a} ex={d} refetch={refresh} />}
      {toRate && <Button testID="activity-rate-button" title="قيّم لاعبي المباراة" icon="star-outline" onPress={() => router.push(`/rate/${a.id}`)} />}
    </View>
  );
}

export function PlayersList({ a }: { a: A }) {
  const { colors } = useTheme();
  const s = useStyles();
  const { user } = useAuth();
  const ex = useExtras(a.id);
  const me = user ? user.id : "";
  return (
    <>
      {a.players.map((p) => {
        const info = ex.data?.people[p.id];
        return (
          <Pressable key={p.id} style={s.player} testID={`activity-player-${p.id}`} onPress={() => router.push(`/user/${p.id}`)}>
            <Avatar name={p.name} photo={info?.photo} size={36} testID={`activity-player-avatar-${p.id}`} />
            <View style={{ flex: 1 }}>
              <Txt weight="semi" size={14}>
                {p.name}
              </Txt>
              {info?.rating.count ? (
                <Txt size={11} color={colors.brand}>
                  ★ {info.rating.avg} ({info.rating.count})
                </Txt>
              ) : null}
            </View>
            {p.is_organizer && (
              <Txt size={11} color={colors.brand}>
                المنظم
              </Txt>
            )}
            {p.id !== me && (
              <Pressable testID={`activity-player-report-${p.id}`} hitSlop={8} onPress={() => router.push(`/report?user_id=${p.id}&activity_id=${a.id}&name=${encodeURIComponent(p.name)}`)} style={s.iconBtn}>
                <Icon name="flag-outline" size={18} color={colors.muted} />
              </Pressable>
            )}
          </Pressable>
        );
      })}
    </>
  );
}

const useStyles = makeStyles((c) => ({
  card: { gap: 10, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: c.border, backgroundColor: c.surfaceSecondary },
  track: { height: 8, borderRadius: 4, backgroundColor: c.surfaceTertiary, overflow: "hidden" },
  fill: { height: "100%", backgroundColor: c.success },
  player: { flexDirection: L.ROW, alignItems: "center", gap: 10, minHeight: 44 },
  iconBtn: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
}));
