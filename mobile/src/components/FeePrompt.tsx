import { router } from "expo-router";
import { useState } from "react";
import { Modal, View } from "react-native";

import { sar } from "@/src/cart";
import { payByCard } from "@/src/payments";
import { makeStyles, useTheme } from "@/src/theme";
import { useToast } from "@/src/toast";
import { Button, Icon, Txt } from "@/src/ui";

export type FeeResult = { fee: number; from_credit: number; added_to_dues: number };

export async function payDues() {
  await payByCard("/me/dues/pay", {}, "dues", "payment");
}

// «أكّد حجزك — رسوم جدية»: the spot is already confirmed; pay now or later (added to dues).
export function FeePrompt({ fee, onClose }: { fee: FeeResult | null; onClose: () => void }) {
  const { colors } = useTheme();
  const s = useStyles();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  if (!fee || !fee.added_to_dues) return null;
  const now = async () => {
    setBusy(true);
    try {
      await payDues();
    } catch (e: any) {
      toast(e.message, "error");
    } finally {
      setBusy(false);
      onClose();
    }
  };
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={s.scrim}>
        <View style={s.sheet} testID="fee-prompt">
          <Icon name="check-decagram" size={40} color={colors.success} />
          <Txt weight="bold" size={18} style={{ textAlign: "center" }}>
            أكّد حجزك — رسوم جدية {sar(fee.fee)}
          </Txt>
          <Txt size={13} color={colors.onSurfaceSecondary} style={{ textAlign: "center" }}>
            مكانك مؤكد ✓. ادفع الرسوم الآن أو لاحقاً (تعهد) وستُضاف إلى مستحقاتك.
          </Txt>
          <Button testID="fee-pay-now" title="ادفع الآن" icon="credit-card-outline" loading={busy} onPress={now} style={{ alignSelf: "stretch" }} />
          <Button testID="fee-pay-later" title="ادفع لاحقاً (تعهد)" variant="secondary" onPress={() => { onClose(); router.push("/bookings"); }} style={{ alignSelf: "stretch" }} />
        </View>
      </View>
    </Modal>
  );
}

const useStyles = makeStyles((c) => ({
  scrim: { flex: 1, backgroundColor: c.scrim, justifyContent: "center", paddingHorizontal: 24 },
  sheet: { gap: 12, padding: 20, borderRadius: 20, borderWidth: 1, borderColor: c.borderStrong, backgroundColor: c.surface, alignItems: "center" },
}));
