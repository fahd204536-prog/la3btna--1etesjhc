import { Image } from "expo-image";
import { isEn } from "@/src/i18n";
import { tr } from "@/src/i18n";
import { LinearGradient } from "expo-linear-gradient";
import * as Sharing from "expo-sharing";
import { useRef, useState } from "react";
import { I18nManager, Modal, Platform, Pressable, ScrollView, Share, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { captureRef } from "react-native-view-shot";

import { fileUrl } from "@/src/api";
import { makeStyles, useTheme } from "@/src/theme";
import { Button, Icon, IconName, Segmented, Txt, L } from "@/src/ui";

export type ShareInfo = {
  image?: string;
  title: string;
  lines: { icon: IconName; text: string }[];
  badge?: string;
  highlight?: string;
  text: string; // share message (title + link)
};

const W = 300;
const BG = require("../../assets/images/bg-main.jpg");
const LOGO = require("../../assets/images/logo-emblem.png");

function Card({ info, story }: { info: ShareInfo; story: boolean }) {
  const { colors } = useTheme();
  const s = useStyles();
  const H = story ? (W * 16) / 9 : W;
  return (
    <View style={[s.card, { width: W, height: H }]} collapsable={false}>
      <Image source={BG} style={StyleSheet.absoluteFill} contentFit="cover" />
      <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.overlay }]} />
      <View style={{ flexDirection: L.ROW, alignItems: "center", gap: 8 }}>
        <Image source={LOGO} style={s.logo} contentFit="cover" />
        <Txt weight="bold" size={story ? 22 : 18} color={colors.brand} style={{ lineHeight: story ? 34 : 28 }}>
          {tr("لعبتنا", "Leabatna")}
        </Txt>
        <View style={{ flex: 1 }} />
        {!story && info.badge ? (
          <View style={[s.badge, { position: "relative", top: 0, right: 0 }]}>
            <Txt weight="bold" size={12} color={colors.onBrandPrimary}>{info.badge}</Txt>
          </View>
        ) : null}
      </View>
      {info.image && story ? (
        <View style={[s.photo, { height: story ? 150 : 96 }]}>
          <Image source={{ uri: fileUrl(info.image) }} style={StyleSheet.absoluteFill} contentFit="cover" />
          <LinearGradient colors={["transparent", "rgba(14,12,13,0.7)"]} style={StyleSheet.absoluteFill} />
          {info.badge ? (
            <View style={s.badge}>
              <Txt weight="bold" size={12} color={colors.onBrandPrimary}>{info.badge}</Txt>
            </View>
          ) : null}
        </View>
      ) : null}
      <View style={{ gap: story ? 6 : 4 }}>
        <Txt weight="bold" size={story ? 22 : 17} numberOfLines={2} style={{ lineHeight: story ? 34 : 26 }}>
          {info.title}
        </Txt>
        {info.lines.map((l, i) => (
          <View key={i} style={{ flexDirection: L.ROW, alignItems: "center", gap: 6 }}>
            <Icon name={l.icon} size={story ? 16 : 13} color={colors.brand} />
            <Txt size={story ? 14 : 11} color={colors.onSurfaceSecondary} numberOfLines={1} style={{ flex: 1 }}>{l.text}</Txt>
          </View>
        ))}
        {info.highlight ? (
          <View style={s.highlight}>
            <Txt weight="bold" size={story ? 17 : 13} color={colors.onBrandPrimary}>{info.highlight}</Txt>
          </View>
        ) : null}
      </View>
      <View style={{ flex: 1 }} />
      <View style={s.footer}>
        <Txt weight="bold" size={story ? 18 : 13} color={colors.brand}>{tr("نلقى بعض ونلعب", "Meet up and play")}</Txt>
        <Txt size={story ? 12 : 10} color={colors.muted}>{tr("حمّل تطبيق لعبتنا", "Get the Leabatna app")}</Txt>
      </View>
    </View>
  );
}

// «مشاركة»: premium share image (story 1080×1920 / square 1080×1080) via the native share sheet; web downloads the image.
export function ShareButton({ info, testID = "share" }: { info: ShareInfo; testID?: string }) {
  const { colors } = useTheme();
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const [open, setOpen] = useState(false);
  const [fmt, setFmt] = useState<"story" | "square">("story");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; error?: boolean } | null>(null); // toasts render behind the modal on web
  const ref = useRef<any>(null);
  const story = fmt === "story";

  const shareImage = async () => {
    setBusy(true);
    try {
      const size = { width: 1080, height: story ? 1920 : 1080 };
      if (Platform.OS === "web") {
        const uri = await captureRef(ref, { format: "png", result: "data-uri", ...size });
        const a = document.createElement("a");
        a.href = uri;
        a.download = `leabatna-${fmt}.png`;
        a.click();
        setMsg({ text: tr("تم تنزيل الصورة", "Image downloaded") });
      } else {
        const uri = await captureRef(ref, { format: "png", result: "tmpfile", ...size });
        if (Platform.OS === "ios") await Share.share({ url: uri, message: info.text });
        else await Sharing.shareAsync(uri, { mimeType: "image/png", dialogTitle: info.title });
      }
    } catch {
      setMsg({ text: tr("تعذر إنشاء الصورة — شارك الرابط بدلاً منها", "Couldn't create the image — share the link instead"), error: true });
    } finally {
      setBusy(false);
    }
  };
  const shareText = async () => {
    if (Platform.OS === "web") {
      const nav: any = navigator;
      if (nav.share) return nav.share({ text: info.text }).catch(() => {});
      try {
        await nav.clipboard.writeText(info.text);
      } catch {
        return window.prompt("انسخ النص", info.text);
      }
      return setMsg({ text: tr("تم نسخ الرابط — الصقه في أي تطبيق", "Link copied — paste it anywhere") });
    }
    Share.share({ message: info.text }).catch(() => {});
  };

  return (
    <>
      <Button testID={`${testID}-button`} title={tr("مشاركة", "Share")} icon="share-variant-outline" variant="secondary" small onPress={() => { setMsg(null); setOpen(true); }} />
      <Modal visible={open} animationType="slide" onRequestClose={() => setOpen(false)}>
        <View style={[s.modal, { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 16 }]} testID={`${testID}-modal`}>
          <View style={{ flexDirection: L.ROW, alignItems: "center", paddingHorizontal: 16 }}>
            <Txt weight="bold" size={20} style={{ flex: 1 }}>{tr("مشاركة", "Share")}</Txt>
            <Pressable testID={`${testID}-close`} onPress={() => setOpen(false)} style={s.close} hitSlop={8}>
              <Icon name="close" size={22} color={colors.onSurface} />
            </Pressable>
          </View>
          <View style={{ paddingHorizontal: 16 }}>
            <Segmented testID={`${testID}-format`} value={fmt} onChange={setFmt} options={[{ key: "story", label: tr("ستوري", "Story") }, { key: "square", label: tr("مربع", "Square") }]} />
          </View>
          <ScrollView contentContainerStyle={{ alignItems: "center", padding: 16 }}>
            <View ref={ref} collapsable={false} testID={`${testID}-card`}>
              <Card info={info} story={story} />
            </View>
            <Txt size={12} color={colors.muted} style={{ marginTop: 8, textAlign: "center" }}>
              {story ? tr("مقاس 1080×1920 — سناب، تيك توك، ستوري إنستغرام", "1080×1920 — Snap, TikTok, Instagram story") : tr("مقاس 1080×1080 — واتساب و X", "1080×1080 — WhatsApp & X")}
            </Txt>
          </ScrollView>
          {msg && (
            <Txt testID={`${testID}-message`} size={13} weight="semi" color={msg.error ? colors.error : colors.success} style={{ textAlign: "center", paddingHorizontal: 16 }}>
              {msg.text}
            </Txt>
          )}
          <View style={{ flexDirection: L.ROW, gap: 8, paddingHorizontal: 16 }}>
            <Button testID={`${testID}-image`} title={Platform.OS === "web" ? tr("تنزيل الصورة", "Download image") : tr("مشاركة الصورة", "Share image")} icon="image-outline" style={{ flex: 1 }} loading={busy} onPress={shareImage} />
            <Button testID={`${testID}-link`} title={tr("مشاركة الرابط", "Share link")} icon="link-variant" variant="secondary" style={{ flex: 1 }} onPress={shareText} />
          </View>
        </View>
      </Modal>
    </>
  );
}

const useStyles = makeStyles((c) => ({
  modal: { flex: 1, backgroundColor: c.surface, gap: 12 },
  close: { width: 44, height: 44, borderRadius: 12, backgroundColor: c.surfaceSecondary, alignItems: "center", justifyContent: "center" },
  card: { overflow: "hidden", padding: 16, gap: 12, borderRadius: 18, borderWidth: 1, borderColor: c.borderStrong, backgroundColor: c.surface },
  logo: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, borderColor: c.brand, backgroundColor: c.logoSurface },
  photo: { borderRadius: 16, overflow: "hidden", borderWidth: 1, borderColor: c.borderStrong },
  badge: { position: "absolute", top: 10, right: 10, paddingHorizontal: 12, height: 26, borderRadius: 999, justifyContent: "center", backgroundColor: c.brandPrimary, borderWidth: 1, borderColor: c.brand },
  highlight: { alignSelf: (!!I18nManager.isRTL !== isEn()) ? "flex-start" : "flex-end", paddingHorizontal: 14, paddingVertical: 6, borderRadius: 999, backgroundColor: c.brandPrimary, borderWidth: 1, borderColor: c.brand },
  footer: { alignItems: "center", gap: 2, paddingTop: 10, borderTopWidth: 1, borderTopColor: c.border },
}));
