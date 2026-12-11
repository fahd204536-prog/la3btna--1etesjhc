// Owner admin: remote app switches (forced update, maintenance) and crash reports from the app.
import { useQuery } from "@tanstack/react-query";
import Constants from "expo-constants";
import { useState } from "react";
import { Pressable, Switch, View } from "react-native";

import { api } from "@/src/api";
import { formatAgo } from "@/src/hooks";
import { makeStyles, useTheme } from "@/src/theme";
import { useToast } from "@/src/toast";
import { Badge, Button, EmptyState, Input, Loader, Txt, L } from "@/src/ui";

type Cfg = {
  min_version: string;
  latest_version: string;
  maintenance: boolean;
  maintenance_message: string;
  maintenance_message_en: string;
  ios_url: string;
  android_url: string;
};
type ErrGroup = { fingerprint: string; message: string; screen: string; count: number; fatal: number; last_at: string; versions: string[]; platforms: string[]; users: number };

export function LaunchPanel() {
  return (
    <View style={{ gap: 16 }}>
      <AppConfigForm />
      <ClientErrors />
    </View>
  );
}

function AppConfigForm() {
  const { colors } = useTheme();
  const s = useStyles();
  const toast = useToast();
  const q = useQuery({ queryKey: ["admin-app-config"], queryFn: () => api<Cfg>("/admin/app-config") });
  const [f, setF] = useState<Cfg | null>(null);
  const [busy, setBusy] = useState(false);
  if (q.isLoading || !q.data) return <Loader />;
  const v = f ?? q.data;
  const set = <K extends keyof Cfg>(k: K, val: Cfg[K]) => setF({ ...v, [k]: val });
  const save = async () => {
    setBusy(true);
    try {
      await api("/admin/app-config", { method: "PUT", body: { ...v, ios_url: v.ios_url.trim(), android_url: v.android_url.trim() } });
      toast(v.maintenance ? "تم الحفظ — التطبيق الآن في وضع الصيانة للمستخدمين" : "تم الحفظ");
      setF(null);
      q.refetch();
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={s.card} testID="launch-config">
      <Txt weight="bold" size={16}>التحكم بالتطبيق</Txt>
      <Txt size={12} color={colors.muted}>إصدارك الحالي: {Constants.expoConfig?.version ?? "?"}</Txt>
      <View style={{ flexDirection: L.ROW, gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Input testID="launch-min-version" label="أقل إصدار مسموح" value={v.min_version} onChangeText={(t) => set("min_version", t)} autoCapitalize="none" />
        </View>
        <View style={{ flex: 1 }}>
          <Input testID="launch-latest-version" label="آخر إصدار" value={v.latest_version} onChangeText={(t) => set("latest_version", t)} autoCapitalize="none" />
        </View>
      </View>
      <Txt size={11} color={colors.muted}>
        أي جهاز إصداره أقل من «أقل إصدار مسموح» يُطلب منه التحديث من المتجر ولا يقدر يكمل. ارفعه فقط بعد ما ينزل الإصدار الجديد في المتجرين.
      </Txt>
      <Input testID="launch-android-url" label="رابط Google Play" value={v.android_url} onChangeText={(t) => set("android_url", t)} autoCapitalize="none" />
      <Input testID="launch-ios-url" label="رابط App Store" value={v.ios_url} onChangeText={(t) => set("ios_url", t)} autoCapitalize="none" placeholder="https://apps.apple.com/app/id..." />
      <View style={{ flexDirection: L.ROW, alignItems: "center", gap: 8 }}>
        <Txt weight="semi" size={14} style={{ flex: 1 }}>وضع الصيانة</Txt>
        <Switch testID="launch-maintenance" value={v.maintenance} onValueChange={(on) => set("maintenance", on)} trackColor={{ true: colors.brandPrimary, false: colors.surfaceTertiary }} thumbColor={colors.brand} />
      </View>
      {v.maintenance && <Txt size={12} color={colors.warning}>كل المستخدمين (غيرك) بيشوفون شاشة الصيانة ولا يقدرون يستخدمون التطبيق.</Txt>}
      <Input testID="launch-maintenance-msg" label="رسالة الصيانة" multiline value={v.maintenance_message} onChangeText={(t) => set("maintenance_message", t)} />
      <Input testID="launch-maintenance-msg-en" label="Maintenance message (English)" multiline value={v.maintenance_message_en} onChangeText={(t) => set("maintenance_message_en", t)} />
      <Button testID="launch-save" title="حفظ" icon="content-save-outline" loading={busy} disabled={!f} onPress={save} />
    </View>
  );
}

function ClientErrors() {
  const { colors } = useTheme();
  const s = useStyles();
  const toast = useToast();
  const q = useQuery({ queryKey: ["admin-client-errors"], queryFn: () => api<ErrGroup[]>("/admin/client-errors") });
  const [open, setOpen] = useState<{ fp: string; stack: string } | null>(null);
  const show = async (fp: string) => {
    if (open?.fp === fp) return setOpen(null);
    try {
      const e = await api<{ stack: string }>(`/admin/client-errors/${fp}`);
      setOpen({ fp, stack: e.stack || "—" });
    } catch (err: any) {
      toast(err.message, "error");
    }
  };
  return (
    <View style={{ gap: 10 }} testID="launch-errors">
      <View style={{ flexDirection: L.ROW, alignItems: "center" }}>
        <Txt weight="bold" size={16} style={{ flex: 1 }}>أعطال التطبيق (آخر 14 يوم)</Txt>
        <Pressable onPress={() => q.refetch()} hitSlop={8} testID="launch-errors-refresh">
          <Txt size={13} weight="semi" color={colors.brand}>تحديث</Txt>
        </Pressable>
      </View>
      {q.isLoading ? (
        <Loader />
      ) : !q.data?.length ? (
        <EmptyState testID="launch-errors-empty" icon="check-circle-outline" title="ما فيه أعطال مسجلة" />
      ) : (
        q.data.map((g) => (
          <Pressable key={g.fingerprint} onPress={() => show(g.fingerprint)} style={s.card} testID={`launch-error-${g.fingerprint}`}>
            <View style={{ flexDirection: L.ROW, alignItems: "center", gap: 8 }}>
              <Txt weight="semi" size={13} style={{ flex: 1 }} numberOfLines={2}>{g.message}</Txt>
              <Badge label={`${g.count}×`} color={g.fatal ? colors.error : colors.warning} />
            </View>
            <Txt size={11} color={colors.muted}>
              {g.platforms.join("/")} · v{g.versions.join(", ")} · {g.users} مستخدم · {formatAgo(g.last_at)}
              {g.fatal ? ` · ${g.fatal} انهيار` : ""}
            </Txt>
            {open?.fp === g.fingerprint && (
              <Txt size={10} color={colors.onSurfaceSecondary} selectable>{open.stack}</Txt>
            )}
          </Pressable>
        ))
      )}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  card: { gap: 8, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: c.border, backgroundColor: c.surfaceSecondary },
}));
