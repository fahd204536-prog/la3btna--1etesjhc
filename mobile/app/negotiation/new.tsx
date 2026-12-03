import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, Negotiation, Plan } from "@/src/api";
import { durationLabel, sar } from "@/src/cart";
import { draftFrom, parseTerms, TermsDraft, TermsForm } from "@/src/components/TermsForm";
import { makeStyles, useTheme } from "@/src/theme";
import { useToast } from "@/src/toast";
import { Button, Loader, ScreenBackground, ScreenHeader, Txt } from "@/src/ui";

export default function NewNegotiation() {
  const { plan_id } = useLocalSearchParams<{ plan_id: string }>();
  const { colors } = useTheme();
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const qc = useQueryClient();
  const venueQ = useQuery({
    queryKey: ["plan", plan_id],
    queryFn: () => api<Plan & { venue_name: string }>(`/plans/${plan_id}`),
  });
  const [d, setD] = useState<TermsDraft | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (venueQ.data && !d) setD(draftFrom({ ...venueQ.data, people: 1 }));
  }, [venueQ.data, d]);
  if (venueQ.isLoading || !d) return <View style={s.root}><Loader /></View>;
  const p = venueQ.data!;
  const submit = async () => {
    const t = parseTerms(d);
    if (typeof t === "string") return toast(t, "error");
    setSaving(true);
    try {
      const n = await api<Negotiation>("/negotiations", { method: "POST", body: { plan_id, ...t } });
      qc.invalidateQueries({ queryKey: ["my-negotiations"] });
      toast("تم إرسال عرضك للملعب");
      router.replace(`/negotiation/${n.id}`);
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setSaving(false);
    }
  };
  return (
    <View style={s.root}>
      <ScreenBackground variant="silk" />
      <ScreenHeader title="تفاوض على باقة" subtitle={p.venue_name} onBack={() => router.back()} />
      <KeyboardAwareScrollView bottomOffset={24} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: insets.bottom + 24 }}>
        <View style={s.card} testID="negotiation-plan-summary">
          <Txt weight="bold" size={16}>
            {p.title}
          </Txt>
          <Txt size={13} color={colors.onSurfaceSecondary}>
            السعر المعلن {sar(p.price)} • {durationLabel(p.duration_value, p.duration_unit)} • {p.sessions ? `${p.sessions} حصة` : "حصص غير محدودة"}
            {p.max_people ? ` • حتى ${p.max_people} أشخاص` : ""}
          </Txt>
        </View>
        <Txt weight="bold" size={16} color={colors.brand}>
          عرضك
        </Txt>
        <TermsForm d={d} onChange={setD} prefix="negotiation-new" />
        <Button testID="negotiation-new-submit" title="إرسال العرض" icon="send-outline" loading={saving} onPress={submit} />
      </KeyboardAwareScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  card: { gap: 6, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: c.borderStrong, backgroundColor: c.surfaceSecondary },
}));
