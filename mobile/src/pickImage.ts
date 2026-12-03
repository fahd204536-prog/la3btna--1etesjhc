import * as ImagePicker from "expo-image-picker";
import { useState } from "react";

import { uploadImage } from "@/src/api";
import { useToast } from "@/src/toast";

// Pick from the photo library (asks permission in context) and upload to object storage. Returns the stored path.
export function usePickImage() {
  const toast = useToast();
  const [uploading, setUploading] = useState(false);
  const [blocked, setBlocked] = useState(false);

  const pick = async (aspect: [number, number] = [16, 9], source: "library" | "camera" = "library"): Promise<string | null> => {
    const cam = source === "camera";
    let perm: ImagePicker.PermissionResponse & { accessPrivileges?: string } = cam ? await ImagePicker.getCameraPermissionsAsync() : await ImagePicker.getMediaLibraryPermissionsAsync();
    if (!perm.granted && perm.canAskAgain) perm = cam ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted && perm.accessPrivileges !== "limited") {
      setBlocked(!perm.canAskAgain);
      toast(cam ? "نحتاج إذن الكاميرا لالتقاط الصورة" : "نحتاج إذن الصور لإضافة الصور", "error");
      return null;
    }
    setBlocked(false);
    const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], quality: 0.8, allowsEditing: true, aspect };
    const res = cam ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
    if (res.canceled || !res.assets[0]) return null;
    const a = res.assets[0];
    setUploading(true);
    try {
      return await uploadImage(a.uri, a.mimeType, a.fileName);
    } catch (e: any) {
      toast(e.message, "error");
      return null;
    } finally {
      setUploading(false);
    }
  };
  return { pick, uploading, blocked };
}
