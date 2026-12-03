import { useQuery } from "@tanstack/react-query";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { I18nManager, Linking, Pressable, StyleSheet, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Academy, AcademyRegistration, Announcement, api, fileUrl, Program } from "@/src/api";
import { useGames } from "@/src/hooks";
import { makeStyles, useTheme } from "@/src/theme";
import { useToast } from "@/src/toast";
import { Badge, Button, Chip, HScroll, Icon, Input, Loader, ROW, ScreenBackground, Txt } from "@/src/ui";

type Detail = Academy & { programs: Program[]; announcements: Announcement[]; my_registrations: AcademyRegistration[]; can_register: boolean };
const REG_STATUS: Record<string, string> = { pending: "قيد المراجعة", accepted: "مقبول", rejected: "مرفوض" };

export default function AcademyDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors } = useTheme();
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const { data: games } = useGames();
  const q = useQuery({ queryKey: ["academy", id], queryFn: () => api<Detail>(`/academies/${id}`) });
  const [form, setForm] = useState<{ program_id: string | null; player_name: string; player_age: string; phone: string; note: string } | null>(null);
  const [busy, setBusy] = useState(false);
  if (q.isLoading || !q.data) return <Loader />;
  const a = q.data;
  const gname = (k: string) => games?.find((g) => g.key === k)?.name ?? k;
  const open = (program_id: string | null) => setForm({ program_id, player_name: "", player_age: "", phone: "", note: "" });
  const submit = async () => {
    if (!form) return;
    setBusy(true);
    try {
      await api(`/academies/${id}/register`, { method: "POST", body: { ...form, player_age: Number(form.player_age) } });
      toast("تم إرسال طلب التسجيل — ستصلك الموافقة بإشعار");
      setForm(null);
      q.refetch();
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setBusy(false);
    }
  };
  const valid = form && form.player_name.trim().length >= 2 && Number(form.player_age) >= 3 && form.phone.length >= 8;

  return (
    <View style={s.root}>
      <ScreenBackground />
      <KeyboardAwareScrollView bottomOffset={24} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: insets.bottom + 24 }} testID="academy-detail">
        <View style={s.cover}>
          <Image source={{ uri: fileUrl(a.cover) }} style={StyleSheet.absoluteFill} contentFit="cover" />
          <LinearGradient colors={["rgba(14,12,13,0.3)", "rgba(14,12,13,0.95)"]} style={StyleSheet.absoluteFill} />
          <Pressable testID="header-back-button" onPress={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)"))} style={[s.back, { top: insets.top + 8 }]}>
            <Icon name={I18nManager.isRTL ? "arrow-left" : "arrow-right"} size={24} color={colors.onSurface} />
          </Pressable>
          <View style={{ padding: 16, gap: 6 }}>
            <View style={{ flexDirection: ROW, gap: 6 }}>
              <Badge label={a.gender_label} color={colors.brand} testID="academy-gender" />
              <Badge label={`${a.age_min}-${a.age_max} سنة`} color={colors.onSurfaceSecondary} />
              {a.is_demo && <Badge label="تجريبي" color={colors.warning} />}
            </View>
            <View style={{ flexDirection: ROW, alignItems: "center", gap: 10 }}>
              {a.logo ? <Image source={{ uri: fileUrl(a.logo) }} style={s.logo} contentFit="cover" /> : null}
              <Txt weight="bold" size={24} style={{ flex: 1, lineHeight: 36 }} testID="academy-name">
                {a.name}
              </Txt>
            </View>
            <Txt size={13} color={colors.onSurfaceSecondary}>
              {a.region} • {a.city}
              {a.district ? ` • ${a.district}` : ""}
            </Txt>
          </View>
        </View>
        <View style={{ padding: 16, gap: 14 }}>
          {a.description ? <Txt size={14} color={colors.onSurfaceSecondary}>{a.description}</Txt> : null}
          <HScroll contentContainerStyle={{ gap: 8 }}>
            {a.sports.map((k) => (
              <Chip key={k} label={gname(k)} icon="trophy-outline" />
            ))}
          </HScroll>
          <View style={{ flexDirection: ROW, gap: 8 }}>
            {a.phone ? <Button testID="academy-call" title="اتصال" small icon="phone-outline" variant="secondary" style={{ flex: 1 }} onPress={() => Linking.openURL(`tel:${a.phone}`)} /> : null}
            {a.lat != null && a.lng != null ? (
              <Button testID="academy-map" title="الموقع" small icon="map-marker-outline" variant="secondary" style={{ flex: 1 }} onPress={() => Linking.openURL(`https://maps.google.com/?q=${a.lat},${a.lng}`)} />
            ) : null}
          </View>
          {!a.can_register && (
            <View style={s.note} testID="academy-gender-note">
              <Icon name="information-outline" size={18} color={colors.warning} />
              <Txt size={13} color={colors.onSurfaceSecondary} style={{ flex: 1 }}>
                هذه الأكاديمية مخصصة لـ{a.gender_label} فقط — التسجيل غير متاح لحسابك.
              </Txt>
            </View>
          )}

          {a.announcements.length > 0 && (
            <>
              <Txt weight="bold" size={17} color={colors.brand}>الإعلانات</Txt>
              {a.announcements.map((x) => (
                <View key={x.id} style={s.card} testID={`academy-ann-${x.id}`}>
                  <Badge label={x.kind_label} color={colors.brand} />
                  <Txt weight="bold" size={15}>{x.title}</Txt>
                  {x.body ? <Txt size={13} color={colors.onSurfaceSecondary}>{x.body}</Txt> : null}
                </View>
              ))}
            </>
          )}

          <Txt weight="bold" size={17} color={colors.brand}>البرامج</Txt>
          {a.programs.length === 0 && <Txt color={colors.muted}>لا توجد برامج بعد</Txt>}
          {a.programs.map((p) => (
            <View key={p.id} style={s.card} testID={`academy-program-${p.id}`}>
              <View style={{ flexDirection: ROW, alignItems: "center", gap: 8 }}>
                <Txt weight="bold" size={15} style={{ flex: 1 }}>{p.title}</Txt>
                <Badge label={`${p.age_min}-${p.age_max} سنة`} color={colors.brand} />
              </View>
              <Txt size={12} color={colors.onSurfaceSecondary}>
                {gname(p.sport)}
                {p.schedule ? ` • ${p.schedule}` : ""}
              </Txt>
              {p.description ? <Txt size={12} color={colors.muted}>{p.description}</Txt> : null}
              {p.price_info ? <Txt size={13} color={colors.brand}>{p.price_info}</Txt> : null}
              {a.can_register && <Button testID={`academy-register-${p.id}`} title="طلب تسجيل" small icon="account-plus-outline" onPress={() => open(p.id)} />}
            </View>
          ))}
          {a.can_register && !form && <Button testID="academy-register-general" title="طلب تسجيل عام في الأكاديمية" icon="school-outline" variant="secondary" onPress={() => open(null)} />}

          {form && (
            <View style={[s.card, { borderColor: colors.borderStrong }]} testID="academy-register-form">
              <Txt weight="bold" size={16} color={colors.brand}>
                طلب تسجيل{form.program_id ? ` — ${a.programs.find((p) => p.id === form.program_id)?.title}` : ""}
              </Txt>
              <Txt size={12} color={colors.muted}>لا يوجد دفع داخل التطبيق — تتواصل معك الأكاديمية بعد القبول.</Txt>
              <Input testID="register-player-name" label="اسم اللاعب" value={form.player_name} onChangeText={(v) => setForm({ ...form, player_name: v })} />
              <View style={{ flexDirection: ROW, gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <Input testID="register-player-age" label="العمر" keyboardType="number-pad" value={form.player_age} onChangeText={(v) => setForm({ ...form, player_age: v })} />
                </View>
                <View style={{ flex: 2 }}>
                  <Input testID="register-phone" label="جوال التواصل" keyboardType="phone-pad" value={form.phone} onChangeText={(v) => setForm({ ...form, phone: v })} />
                </View>
              </View>
              <Input testID="register-note" label="ملاحظة (اختياري)" value={form.note} onChangeText={(v) => setForm({ ...form, note: v })} />
              <View style={{ flexDirection: ROW, gap: 8 }}>
                <Button testID="register-submit" title="إرسال الطلب" icon="send-outline" style={{ flex: 1 }} loading={busy} disabled={!valid} onPress={submit} />
                <Button testID="register-cancel" title="إلغاء" variant="ghost" onPress={() => setForm(null)} />
              </View>
            </View>
          )}

          {a.my_registrations.length > 0 && (
            <>
              <Txt weight="bold" size={17} color={colors.brand}>طلباتي</Txt>
              {a.my_registrations.map((r) => (
                <View key={r.id} style={[s.card, { flexDirection: ROW, alignItems: "center" }]} testID={`my-registration-${r.id}`}>
                  <View style={{ flex: 1 }}>
                    <Txt weight="semi">{r.player_name} • {r.player_age} سنة</Txt>
                    <Txt size={11} color={colors.muted}>{r.program_title || "تسجيل عام"}{r.decision_note ? ` • ${r.decision_note}` : ""}</Txt>
                  </View>
                  <Badge label={REG_STATUS[r.status]} color={r.status === "accepted" ? colors.success : r.status === "rejected" ? colors.error : colors.warning} testID={`my-registration-status-${r.id}`} />
                </View>
              ))}
            </>
          )}
        </View>
      </KeyboardAwareScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  cover: { height: 300, justifyContent: "flex-end" },
  back: { position: "absolute", right: 16, width: 44, height: 44, borderRadius: 12, backgroundColor: c.scrim, alignItems: "center", justifyContent: "center" },
  logo: { width: 52, height: 52, borderRadius: 14, borderWidth: 1, borderColor: c.brand },
  card: { gap: 8, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: c.border, backgroundColor: c.surfaceSecondary },
  note: { flexDirection: ROW, alignItems: "center", gap: 8, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: c.warning, backgroundColor: c.surfaceSecondary },
}));
