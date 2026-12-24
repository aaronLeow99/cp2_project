import CircleAlert from "lucide-react-native/icons/circle-alert";
import CircleCheck from "lucide-react-native/icons/circle-check";
import X from "lucide-react-native/icons/x";
import { createElement, useEffect } from "react";
import { View } from "react-native";
import Animated, { FadeIn, FadeOut } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { motion, useTheme } from "../l0-foundations";
import { AppText, IconButton } from "../l1-controls";
import { useToasts, type Toast } from "../lib/toast-store";

const SUCCESS_MS = 4_000;

function ToastCard({ toast, closeLabel }: { toast: Toast; closeLabel: string }) {
  const { colors, radius, space } = useTheme();
  const dismiss = useToasts((state) => state.dismiss);
  const error = toast.tone === "error";
  useEffect(() => {
    if (error) return;
    const timer = setTimeout(() => dismiss(toast.id), SUCCESS_MS);
    return () => clearTimeout(timer);
  }, [dismiss, error, toast.id]);
  return (
    <Animated.View
      entering={FadeIn.duration(motion.toast)}
      exiting={FadeOut.duration(motion.release)}
      accessibilityLiveRegion={error ? "assertive" : "polite"}
      accessibilityRole={error ? "alert" : undefined}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: space.md,
        minHeight: 56,
        paddingLeft: space.lg,
        paddingRight: error ? space.xs : space.lg,
        paddingVertical: space.xs,
        borderRadius: radius.xl,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surface,
        elevation: 6,
      }}
    >
      {createElement(error ? CircleAlert : CircleCheck, { size: 20, strokeWidth: 1.75, color: error ? colors.danger : colors.text })}
      <AppText variant="label" style={{ flex: 1, paddingVertical: space.sm }}>{toast.message}</AppText>
      {error && (
        <IconButton accessibilityLabel={closeLabel} onPress={() => dismiss(toast.id)}>
          {createElement(X, { size: 20, strokeWidth: 1.75, color: colors.text })}
        </IconButton>
      )}
    </Animated.View>
  );
}

/**
 * Where messages appear: at the top, below the app bar, as on the web, so they never cover the
 * activity page's action bar. Mounted once, in the root layout.
 */
export function Toaster({ closeLabel }: { closeLabel: string }) {
  const { space } = useTheme();
  const insets = useSafeAreaInsets();
  const items = useToasts((state) => state.items);
  return (
    <View pointerEvents="box-none" style={{ position: "absolute", top: insets.top + 64, left: space.md, right: space.md, gap: space.sm }}>
      {items.map((toast) => (
        <ToastCard key={toast.id} toast={toast} closeLabel={closeLabel} />
      ))}
    </View>
  );
}
