// The participant's own level (ui-spec 7.2 LevelPicker, ADR 0026 decision 4), asked before joining or
// entering the waitlist where the category asks for one, and changeable until the start. Pre-filled
// with their last level in the category. A level that differs from the activity's shows a note and
// never blocks. Only the participant and the host see it.
import { useState } from "react";
import { Pressable, View } from "react-native";

import { useTheme } from "../../l0-foundations";
import { AppText, Button } from "../../l1-controls";
import { Notice, Sheet } from "../../l2-compositions";
import { LevelBadge } from "../../l3-components/LevelBadge";
import { levelMismatch, RSVP_LEVELS, type ActivityLevel, type RsvpLevel } from "../../lib/activity-facts";
import { useAppTranslation } from "../../lib/i18n";

/** What the confirm button does: join, join the waitlist, or save a changed level. */
export type LevelMode = "join" | "waitlist" | "change";

type Props = {
  visible: boolean;
  mode: LevelMode;
  activityLevel: ActivityLevel;
  initial: RsvpLevel | null;
  busy: boolean;
  /** Why saving a changed level failed; the sheet stays open. */
  error: string;
  onClose: () => void;
  onConfirm: (level: RsvpLevel) => void;
};

/** Give it a new `key` for each opening, so the choice starts from the latest pre-fill. */
export function LevelSheet({ visible, mode, activityLevel, initial, busy, error, onClose, onConfirm }: Props) {
  const { t } = useAppTranslation();
  const { colors, radius, space } = useTheme();
  const [level, setLevel] = useState(initial);
  const [tried, setTried] = useState(false);
  const missing = tried && level === null;
  const confirmLabel =
    mode === "change" ? t("activity:levelPicker.save") : mode === "waitlist" ? t("activity:bar.joinWaitlist") : t("activity:bar.join");
  return (
    <Sheet
      visible={visible}
      title={t(mode === "change" ? "activity:levelPicker.changeTitle" : "activity:levelPicker.joinTitle")}
      onClose={onClose}
      closeLabel={t("activity:levelPicker.cancel")}
      footer={
        <Button variant="primary" label={confirmLabel} pending={busy} onPress={() => (level === null ? setTried(true) : onConfirm(level))} />
      }
    >
      <AppText variant="muted">{t("activity:levelPicker.body")}</AppText>
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.sm }}>
        <AppText variant="label">{t("activity:levelPicker.activity")}</AppText>
        <LevelBadge level={activityLevel} />
      </View>
      <View accessibilityRole="radiogroup" accessibilityLabel={t("activity:levelPicker.joinTitle")} style={{ gap: space.sm, paddingTop: space.xs }}>
        {RSVP_LEVELS.map((choice) => {
          const selected = level === choice;
          return (
            <Pressable
              key={choice}
              accessibilityRole="radio"
              accessibilityLabel={t(`common:levels.${choice}`)}
              accessibilityState={{ checked: selected }}
              onPress={() => setLevel(choice)}
              style={({ pressed }) => ({
                minHeight: 52,
                flexDirection: "row",
                alignItems: "center",
                gap: space.md,
                paddingHorizontal: space.lg,
                borderRadius: radius.md,
                borderWidth: 1,
                borderColor: selected ? colors.text : colors.border,
                backgroundColor: selected || pressed ? colors.surfaceMuted : colors.surface,
              })}
            >
              <View
                style={{
                  width: 20,
                  height: 20,
                  borderRadius: 10,
                  borderWidth: selected ? 6 : 2,
                  borderColor: selected ? colors.primary : colors.input,
                }}
              />
              {/* The badge sits at the start of its parent; this box is centred in the row. */}
              <View>
                <LevelBadge level={choice} />
              </View>
            </Pressable>
          );
        })}
      </View>
      <View accessibilityLiveRegion="polite">
        {levelMismatch(activityLevel, level) && (
          <AppText variant="muted">{t("activity:levelPicker.mismatch", { level: t(`common:levels.${activityLevel}`) })}</AppText>
        )}
        {missing && <AppText variant="error">{t("activity:levelPicker.choose")}</AppText>}
      </View>
      <Notice tone="error" message={error} />
    </Sheet>
  );
}
