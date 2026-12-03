import { useState } from "react";
import { FlatList, Modal, Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { makeStyles, useTheme } from "@/src/theme";
import { Icon, Txt, L } from "@/src/ui";

type Option = { value: string; label: string; hint?: string };

export function SelectField({
  label,
  placeholder,
  value,
  options,
  onChange,
  disabled,
  testID,
  compact,
}: {
  label: string;
  placeholder: string;
  value: string;
  options: Option[];
  onChange: (v: string) => void;
  disabled?: boolean;
  testID: string;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const { colors } = useTheme();
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const selected = options.find((o) => o.value === value);

  return (
    <View style={{ gap: 6 }}>
      {!compact && (
        <Txt weight="semi" size={13} color={colors.onSurfaceSecondary}>
          {label}
        </Txt>
      )}
      <Pressable testID={testID} disabled={disabled} onPress={() => setOpen(true)} style={[s.field, compact && { height: 44 }, disabled && { opacity: 0.5 }]}>
        <Txt size={15} color={selected ? colors.onSurface : colors.muted} style={{ flex: 1 }} numberOfLines={1}>
          {selected?.label ?? placeholder}
        </Txt>
        <Icon name="chevron-down" size={22} color={colors.onSurfaceSecondary} />
      </Pressable>

      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        <Pressable style={s.backdrop} onPress={() => setOpen(false)} testID={`${testID}-backdrop`} />
        <View style={[s.sheet, { paddingBottom: insets.bottom + 16 }]}>
          <View style={s.handle} />
          <Txt weight="bold" size={18} style={{ paddingHorizontal: 16, marginBottom: 8 }}>
            {label}
          </Txt>
          <FlatList
            data={options}
            keyExtractor={(o) => o.value}
            renderItem={({ item, index }) => {
              const active = item.value === value;
              return (
                <Pressable
                  testID={`${testID}-option-${index}`}
                  onPress={() => {
                    onChange(item.value);
                    setOpen(false);
                  }}
                  style={({ pressed }) => [s.option, (active || pressed) && { backgroundColor: colors.surfaceTertiary }]}
                >
                  <View style={{ flex: 1 }}>
                    <Txt weight={active ? "bold" : "regular"} size={15} color={active ? colors.brand : colors.onSurface}>
                      {item.label}
                    </Txt>
                    {item.hint ? (
                      <Txt size={12} color={colors.muted}>
                        {item.hint}
                      </Txt>
                    ) : null}
                  </View>
                  {active && <Icon name="check" size={20} color={colors.brand} />}
                </Pressable>
              );
            }}
          />
        </View>
      </Modal>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  field: {
    height: 52,
    borderRadius: 12,
    backgroundColor: c.surfaceTertiary,
    borderWidth: 1,
    borderColor: c.border,
    paddingHorizontal: 14,
    flexDirection: L.ROW,
    alignItems: "center",
    gap: 8,
  },
  backdrop: { flex: 1, backgroundColor: c.scrim },
  sheet: {
    maxHeight: "70%",
    backgroundColor: c.surface,
    borderWidth: 1,
    borderColor: c.border,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingTop: 8,
  },
  handle: { alignSelf: "center", width: 40, height: 4, borderRadius: 2, backgroundColor: c.borderStrong, marginBottom: 12 },
  option: { flexDirection: L.ROW, alignItems: "center", paddingHorizontal: 16, minHeight: 52, gap: 8 },
}));
