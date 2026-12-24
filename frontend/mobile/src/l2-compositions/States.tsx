import type { ReactNode } from "react";
import { View } from "react-native";

import { useTheme } from "../l0-foundations";
import { AppText, Button } from "../l1-controls";
import { Notice } from "./Notice";

/** What failed, and Retry (ui-spec 6.2, ErrorState). */
export function ErrorState({ message, retryLabel, onRetry, busy = false }: { message: string; retryLabel: string; onRetry: () => void; busy?: boolean }) {
  const { space } = useTheme();
  return (
    <View style={{ gap: space.md, alignItems: "flex-start" }}>
      <Notice tone="error" message={message} />
      <Button variant="outline" label={retryLabel} pending={busy} onPress={onRetry} />
    </View>
  );
}

/** One sentence and at most one action (ui-spec 6.2, EmptyState). */
export function EmptyState({ message, children }: { message: string; children?: ReactNode }) {
  const { colors, radius, space } = useTheme();
  return (
    <View
      style={{
        gap: space.md,
        alignItems: "center",
        padding: space.xl,
        borderRadius: radius.lg,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surfaceMuted,
      }}
    >
      <AppText variant="muted" style={{ textAlign: "center" }}>{message}</AppText>
      {children}
    </View>
  );
}
