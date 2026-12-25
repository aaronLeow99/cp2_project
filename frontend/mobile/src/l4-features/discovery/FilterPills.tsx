// The filters in use, as pills that remove themselves, and "Clear all" when there are two or
// more (ui-spec 6.2, FilterBar).
import X from "lucide-react-native/icons/x";
import { createElement } from "react";
import { View } from "react-native";

import { useTheme } from "../../l0-foundations";
import { AppText, Button, PressableScale } from "../../l1-controls";
import { useAppTranslation } from "../../lib/i18n";

export type FilterPill = { key: string; label: string; onRemove: () => void };

export function FilterPills({ pills, onClear }: { pills: readonly FilterPill[]; onClear: () => void }) {
  const { t } = useAppTranslation();
  const { colors, space } = useTheme();
  if (pills.length === 0) return null;
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.sm }}>
      {pills.map(({ key, label, onRemove }) => (
        <PressableScale
          key={key}
          radius={24}
          accessibilityRole="button"
          accessibilityLabel={t("app:filters.remove", { name: label })}
          onPress={onRemove}
          style={{ minHeight: 48, flexDirection: "row", alignItems: "center", gap: space.sm, paddingHorizontal: space.lg, backgroundColor: colors.surfaceMuted }}
        >
          <AppText variant="label" style={{ flexShrink: 1 }}>{label}</AppText>
          {createElement(X, { size: 16, strokeWidth: 1.75, color: colors.text })}
        </PressableScale>
      ))}
      {pills.length > 1 && <Button variant="link" label={t("explore:chosen.clear")} onPress={onClear} />}
    </View>
  );
}
