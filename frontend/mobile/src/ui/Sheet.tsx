import type { ReactNode } from "react";
import { Modal, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { useTheme } from "../theme";
import { AppText } from "./AppText";
import { Button } from "./Button";

type Props = {
  visible: boolean;
  title: string;
  onClose: () => void;
  closeLabel: string;
  children: ReactNode;
};

/** A bottom sheet over the screen, such as the filters; the title is its heading and the close button always shows. */
export function Sheet({ visible, title, onClose, closeLabel, children }: Props) {
  const { colors, radius, space } = useTheme();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.45)" }}>
        <SafeAreaView
          edges={["bottom", "left", "right"]}
          style={{
            maxHeight: "80%",
            backgroundColor: colors.bg,
            borderTopLeftRadius: radius.xl,
            borderTopRightRadius: radius.xl,
            borderWidth: 1,
            borderColor: colors.border,
          }}
        >
          <View style={{ padding: space.lg, gap: space.sm, flexShrink: 1 }}>
            <AppText variant="heading">{title}</AppText>
            <ScrollView style={{ flexGrow: 0, flexShrink: 1 }} keyboardShouldPersistTaps="handled">
              <View style={{ gap: space.sm }}>{children}</View>
            </ScrollView>
            <Button label={closeLabel} onPress={onClose} />
          </View>
        </SafeAreaView>
      </View>
    </Modal>
  );
}
