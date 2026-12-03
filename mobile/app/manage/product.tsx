import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Linking, Pressable, Switch, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { api, fileUrl, Product, uploadImage } from "@/src/api";
import { useCategories, useGames } from "@/src/hooks";
import { makeStyles, useTheme } from "@/src/theme";
import { useToast } from "@/src/toast";
import { Button, Chip, Icon, IconName, Input, Loader, ScreenBackground, ScreenHeader, Txt, L } from "@/src/ui";

const SIZE_PRESETS = ["S", "M", "L", "XL", "XXL", "40", "41", "42", "43", "44"];

export default function ProductForm() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { colors } = useTheme();
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const qc = useQueryClient();
  const { data: categories } = useCategories();
  const { data: games } = useGames();
  const mine = useQuery({ queryKey: ["partner-me"], queryFn: () => api<{ contract: { discount_percent: number } | null } | null>("/partners/me"), enabled: !id });
  useEffect(() => {
    const d = mine.data?.contract?.discount_percent;
    if (!id && d) setF((p) => (p.discount === "0" ? { ...p, discount: String(d) } : p));
  }, [mine.data, id]);
  const existing = useQuery({ queryKey: ["product", id], queryFn: () => api<Product>(`/products/${id}`), enabled: !!id });
  const [f, setF] = useState({ name: "", description: "", price: "", discount: "0", category: "", stock: "1", sizes: [] as string[], sports: [] as string[], images: [] as string[], active: true });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [blocked, setBlocked] = useState(false);

  useEffect(() => {
    const p = existing.data;
    if (p) setF({ name: p.name, description: p.description, price: String(p.price), discount: String(p.discount_percent), category: p.category, stock: String(p.stock), sizes: p.sizes, sports: p.sports ?? [], images: p.images, active: p.active });
  }, [existing.data]);

  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => {
    setF((p) => ({ ...p, [k]: v }));
    setErrors(({ [k as string]: _, ...rest }) => rest);
  };

  const pick = async () => {
    let perm = await ImagePicker.getMediaLibraryPermissionsAsync();
    if (!perm.granted && perm.canAskAgain) perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted && perm.accessPrivileges !== "limited") {
      setBlocked(!perm.canAskAgain);
      return toast("نحتاج إذن الصور لإضافة صور المنتج", "error");
    }
    setBlocked(false);
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.8, allowsEditing: true, aspect: [1, 1] });
    if (res.canceled || !res.assets[0]) return;
    const a = res.assets[0];
    setUploading(true);
    try {
      const path = await uploadImage(a.uri, a.mimeType, a.fileName);
      set("images", [...f.images, path].slice(0, 6));
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setUploading(false);
    }
  };

  const save = async () => {
    const e: Record<string, string> = {};
    if (f.name.trim().length < 2) e.name = "أدخل اسم المنتج";
    const price = Number(f.price);
    if (!(price > 0)) e.price = "أدخل السعر";
    const discount = Number(f.discount || 0);
    if (isNaN(discount) || discount < 0 || discount > 90) e.discount = "الخصم بين 0 و 90";
    const stock = parseInt(f.stock || "0", 10);
    if (isNaN(stock) || stock < 0) e.stock = "أدخل الكمية";
    if (!f.category) e.category = "اختر التصنيف";
    if (!f.images.length) e.images = "أضف صورة واحدة على الأقل";
    setErrors(e);
    if (Object.keys(e).length) return;
    setSaving(true);
    try {
      const body = { name: f.name.trim(), description: f.description.trim(), price, discount_percent: discount, category: f.category, sports: f.sports, sizes: f.sizes, stock, images: f.images, active: f.active };
      await api(id ? `/manage/products/${id}` : "/manage/products", { method: id ? "PUT" : "POST", body });
      qc.invalidateQueries({ queryKey: ["manage-products"] });
      qc.invalidateQueries({ queryKey: ["products"] });
      qc.invalidateQueries({ queryKey: ["product", id] });
      toast(id ? "تم حفظ التعديلات" : "تمت إضافة المنتج");
      router.back();
    } catch (err: any) {
      toast(err.message, "error");
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    try {
      await api(`/manage/products/${id}`, { method: "DELETE" });
      qc.invalidateQueries({ queryKey: ["manage-products"] });
      qc.invalidateQueries({ queryKey: ["products"] });
      toast("تم حذف المنتج", "info");
      router.back();
    } catch (err: any) {
      toast(err.message, "error");
    }
  };

  if (id && existing.isLoading) return <View style={s.root}><Loader /></View>;

  return (
    <View style={s.root}>
      <ScreenBackground variant="silk" />
      <ScreenHeader title={id ? "تعديل المنتج" : "منتج جديد"} onBack={() => router.back()} />
      <KeyboardAwareScrollView bottomOffset={24} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: insets.bottom + 24 }}>
        <Txt weight="semi" size={13} color={colors.onSurfaceSecondary}>
          الصور (حتى 6)
        </Txt>
        <View style={{ flexDirection: L.ROW, flexWrap: "wrap", gap: 8 }}>
          {f.images.map((img, i) => (
            <View key={img} style={s.thumb} testID={`product-form-image-${i}`}>
              <Image source={{ uri: fileUrl(img) }} style={{ width: "100%", height: "100%" }} contentFit="cover" />
              <Pressable testID={`product-form-remove-image-${i}`} onPress={() => set("images", f.images.filter((x) => x !== img))} style={s.removeImg} hitSlop={6}>
                <Icon name="close" size={14} color={colors.onSurface} />
              </Pressable>
            </View>
          ))}
          {f.images.length < 6 && (
            <Pressable testID="product-form-add-image" onPress={pick} disabled={uploading} style={[s.thumb, s.addThumb]}>
              {uploading ? <ActivityIndicator color={colors.brand} /> : <Icon name="camera-plus-outline" size={28} color={colors.brand} />}
            </Pressable>
          )}
        </View>
        {blocked && <Button testID="product-form-open-settings" title="فتح الإعدادات لإذن الصور" small variant="secondary" onPress={() => Linking.openSettings()} />}
        {errors.images ? <Txt size={12} color={colors.error}>{errors.images}</Txt> : null}

        <Input testID="product-form-name" label="اسم المنتج" value={f.name} onChangeText={(v) => set("name", v)} error={errors.name} />
        <Input testID="product-form-description" label="الوصف" multiline value={f.description} onChangeText={(v) => set("description", v)} />
        <View style={{ flexDirection: L.ROW, gap: 8 }}>
          <View style={{ flex: 1 }}>
            <Input testID="product-form-price" label="السعر (ر.س)" keyboardType="decimal-pad" value={f.price} onChangeText={(v) => set("price", v)} error={errors.price} />
          </View>
          <View style={{ flex: 1 }}>
            <Input testID="product-form-discount" label="الخصم %" keyboardType="numeric" value={f.discount} onChangeText={(v) => set("discount", v)} error={errors.discount} />
          </View>
          <View style={{ flex: 1 }}>
            <Input testID="product-form-stock" label="المخزون" keyboardType="number-pad" value={f.stock} onChangeText={(v) => set("stock", v)} error={errors.stock} />
          </View>
        </View>

        <Txt weight="semi" size={13} color={colors.onSurfaceSecondary}>
          التصنيف
        </Txt>
        <View style={{ flexDirection: L.ROW, flexWrap: "wrap", gap: 8 }}>
          {(categories ?? []).map((c) => (
            <Chip key={c.key} tall testID={`product-form-cat-${c.key}`} label={c.name} icon={c.icon as IconName} selected={f.category === c.key} onPress={() => set("category", c.key)} />
          ))}
        </View>
        {errors.category ? <Txt size={12} color={colors.error}>{errors.category}</Txt> : null}

        <Txt weight="semi" size={13} color={colors.onSurfaceSecondary}>
          الرياضات المرتبطة (اختياري)
        </Txt>
        <View style={{ flexDirection: L.ROW, flexWrap: "wrap", gap: 8 }}>
          {(games ?? []).map((g) => (
            <Chip key={g.key} tall testID={`product-form-sport-${g.key}`} label={g.name} icon={g.icon as IconName} selected={f.sports.includes(g.key)} onPress={() => set("sports", f.sports.includes(g.key) ? f.sports.filter((x) => x !== g.key) : [...f.sports, g.key])} />
          ))}
        </View>

        <Txt weight="semi" size={13} color={colors.onSurfaceSecondary}>
          المقاسات (اختياري)
        </Txt>
        <View style={{ flexDirection: L.ROW, flexWrap: "wrap", gap: 8 }}>
          {SIZE_PRESETS.map((sz) => (
            <Chip key={sz} tall testID={`product-form-size-${sz}`} label={sz} selected={f.sizes.includes(sz)} onPress={() => set("sizes", f.sizes.includes(sz) ? f.sizes.filter((x) => x !== sz) : [...f.sizes, sz])} />
          ))}
        </View>

        <View style={{ flexDirection: L.ROW, alignItems: "center", justifyContent: "space-between" }}>
          <Txt weight="semi" size={14}>
            ظاهر في المتجر
          </Txt>
          <Switch testID="product-form-active" value={f.active} onValueChange={(v) => set("active", v)} trackColor={{ true: colors.brandPrimary, false: colors.surfaceTertiary }} thumbColor={colors.brand} />
        </View>

        <Button testID="product-form-save" title={id ? "حفظ التعديلات" : "إضافة المنتج"} icon="content-save-outline" loading={saving} disabled={uploading} onPress={save} />
        {id && <Button testID="product-form-delete" title="حذف المنتج" icon="trash-can-outline" variant="danger" onPress={remove} />}
      </KeyboardAwareScrollView>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, backgroundColor: c.surface },
  thumb: { width: 92, height: 92, borderRadius: 12, overflow: "hidden", borderWidth: 1, borderColor: c.border, backgroundColor: c.surfaceTertiary },
  addThumb: { alignItems: "center", justifyContent: "center", borderStyle: "dashed", borderColor: c.borderStrong },
  removeImg: { position: "absolute", top: 4, left: 4, width: 24, height: 24, borderRadius: 12, backgroundColor: c.scrim, alignItems: "center", justifyContent: "center" },
}));
