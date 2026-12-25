// Shown while the server cannot be reached (ui-spec 6.2, Banner). It has its own row at the foot of
// the app, so it covers nothing, and goes away by itself when the connection is back. A sheet lies over that
// row, so one that needs the server has its own (`inSheet`).
import CloudOff from "lucide-react-native/icons/cloud-off";
import { createElement, useState, useSyncExternalStore } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useTheme } from "../../l0-foundations";
import { AppText, Button } from "../../l1-controls";
import { connection } from "../../lib/connection";
import { useAppTranslation } from "../../lib/i18n";

export function ConnectionBanner({ inSheet = false }: { inSheet?: boolean }) {
  const { t } = useAppTranslation();
  const { colors, space } = useTheme();
  const insets = useSafeAreaInsets();
  const lost = useSyncExternalStore(connection.subscribe, connection.lost);
  const [checking, setChecking] = useState(false);
  if (!lost) return null;
  return (
    <View
      accessibilityLiveRegion="polite"
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: space.md,
        paddingLeft: space.lg,
        paddingRight: space.sm,
        paddingTop: space.xs,
        paddingBottom: space.xs + (inSheet ? 0 : insets.bottom),
        ...(inSheet ? { borderBottomWidth: 1, borderBottomColor: colors.border } : { borderTopWidth: 1, borderTopColor: colors.border }),
        backgroundColor: colors.surface,
      }}
    >
      {createElement(CloudOff, { size: 20, strokeWidth: 1.75, color: colors.text })}
      <AppText variant="label" style={{ flex: 1 }}>{t("errors:network.unreachable")}</AppText>
      <Button
        variant="link"
        label={t("common:retry")}
        pending={checking}
        onPress={() => {
          setChecking(true);
          void connection.check().finally(() => setChecking(false));
        }}
      />
    </View>
  );
}
