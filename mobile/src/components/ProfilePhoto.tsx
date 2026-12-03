import { Linking, Platform, Pressable, View } from "react-native";

import { api } from "@/src/api";
import { useAuth } from "@/src/auth";
import { Avatar } from "@/src/components/Avatar";
import { usePickImage } from "@/src/pickImage";
import { makeStyles, useTheme } from "@/src/theme";
import { useToast } from "@/src/toast";
import { Button, Icon, ROW, Segmented, Txt } from "@/src/ui";

const VIS = [
  { key: "all", label: "الجميع" },
  { key: "shared", label: "المشاركون معي" },
  { key: "none", label: "لا أحد" },
] as const;

export function ProfilePhoto({
  open,
  onToggle,
}: {
  open: boolean;
  onToggle: () => void;
}) {
  const { user } = useAuth();
  const { colors } = useTheme();
  const s = useStyles();
  if (!user) return null;
  return (
    <Pressable testID="profile-photo-button" onPress={onToggle}>
      <Avatar
        name={user.name}
        photo={user.photo}
        size={72}
        testID="profile-avatar"
      />
      <View style={s.cam}>
        <Icon name="camera" size={14} color={colors.onBrandPrimary} />
      </View>
    </Pressable>
  );
}

export function ProfilePhotoPanel({ onClose }: { onClose: () => void }) {
  const { colors } = useTheme();
  const s = useStyles();
  const toast = useToast();
  const { user, refresh } = useAuth();
  const { pick, uploading, blocked } = usePickImage();
  if (!user) return null;
  const save = async (
    photo: string,
    photo_visibility = user.photo_visibility,
    keepOpen = false,
  ) => {
    try {
      await api("/me/photo", {
        method: "PUT",
        body: { photo, photo_visibility },
      });
      await refresh();
      if (keepOpen) toast("تم حفظ إعداد الخصوصية");
      else onClose();
    } catch (e: any) {
      toast(e.message, "error");
    }
  };
  const choose = async (src: "camera" | "library") => {
    const p = await pick([1, 1], src);
    if (p) {
      await save(p);
      toast("تم تحديث الصورة");
    }
  };
  return (
    <View style={s.panel} testID="profile-photo-panel">
      <View style={{ flexDirection: ROW, gap: 8, flexWrap: "wrap" }}>
        {Platform.OS !== "web" && (
          <Button
            testID="profile-photo-camera"
            title="الكاميرا"
            small
            icon="camera-outline"
            loading={uploading}
            onPress={() => choose("camera")}
          />
        )}
        <Button
          testID="profile-photo-library"
          title="المعرض"
          small
          icon="image-outline"
          variant="secondary"
          loading={uploading}
          onPress={() => choose("library")}
        />
        {user.photo ? (
          <Button
            testID="profile-photo-remove"
            title="إزالة"
            small
            variant="ghost"
            onPress={() => save("")}
          />
        ) : null}
      </View>
      {blocked && (
        <Button
          testID="profile-photo-settings"
          title="فتح الإعدادات لمنح الإذن"
          small
          variant="secondary"
          onPress={() => Linking.openSettings()}
        />
      )}
      <Txt weight="semi" size={13} color={colors.onSurfaceSecondary}>
        من يرى صورتي؟
      </Txt>
      <Segmented
        testID="profile-photo-visibility"
        value={user.photo_visibility}
        onChange={(v) => save(user.photo, v, true)}
        options={VIS.map((v) => ({ key: v.key, label: v.label }))}
      />
      <Txt size={11} color={colors.muted}>
        «المشاركون معي»: من يشاركونك فعالية والمنظمون الذين طلبت الانضمام لهم.
      </Txt>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  cam: {
    position: "absolute",
    bottom: 0,
    left: 0,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: c.brandPrimary,
    borderWidth: 1,
    borderColor: c.brand,
    alignItems: "center",
    justifyContent: "center",
  },
  panel: {
    gap: 10,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.surfaceSecondary,
  },
}));
