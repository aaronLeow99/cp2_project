// Adding gear, after the web's GearInputs: a name and whether everyone brings one or one person does.
import { useState } from "react";
import { View } from "react-native";

import { useTheme } from "../../l0-foundations";
import { AppText, Button } from "../../l1-controls";
import { Chip, TextField } from "../../l2-compositions";
import type { TranslationKey } from "../../lib/errors";
import { useAppTranslation } from "../../lib/i18n";
import { gearLabel, gearListIssue, type GearInput, type GearKind } from "../../lib/schemas";

const KINDS: readonly GearKind[] = ["personal", "shared"];

export function AddGear({ items, onAdd, disabled = false }: { items: readonly GearInput[]; onAdd: (item: GearInput) => void | Promise<unknown>; disabled?: boolean }) {
  const { t } = useAppTranslation();
  const { space } = useTheme();
  const [label, setLabel] = useState("");
  const [kind, setKind] = useState<GearKind>("personal");
  const [message, setMessage] = useState<TranslationKey>();

  async function add() {
    if (disabled) return;
    const parsed = gearLabel.safeParse(label);
    if (!parsed.success) {
      setMessage("activity:gear.required");
      return;
    }
    const item = { label: parsed.data, kind };
    const issue = gearListIssue([...items, item]);
    setMessage(issue);
    if (issue) return;
    try {
      await onAdd(item);
      setLabel("");
    } catch {
      // The list shows why the server refused it.
    }
  }

  return (
    <View style={{ gap: space.md }}>
      <TextField
        label={t("activity:gear.name")}
        value={label}
        editable={!disabled}
        onChangeText={(text) => {
          setLabel(text);
          setMessage(undefined);
        }}
        onSubmitEditing={() => void add()}
        returnKeyType="done"
        error={message ? t(message) : undefined}
      />
      <View accessibilityRole="radiogroup" accessibilityLabel={t("activity:gear.type")} style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
        {KINDS.map((option) => (
          <Chip key={option} label={t(`activity:gear.${option}`)} selected={kind === option} onPress={() => setKind(option)} />
        ))}
      </View>
      <Button variant="outline" label={t("activity:gear.add")} disabled={disabled} onPress={() => void add()} />
    </View>
  );
}

/** The gear of an activity that does not exist yet: kept in the form until it is published. */
export function CreateGear({ items, onChange, disabled }: { items: readonly GearInput[]; onChange: (items: GearInput[]) => void; disabled: boolean }) {
  const { t } = useAppTranslation();
  const { space } = useTheme();
  return (
    <View style={{ gap: space.md }}>
      <View style={{ gap: space.xs }}>
        <AppText variant="heading">{t("activity:gear.title")}</AppText>
        <AppText variant="muted">{t("activity:gear.intro")}</AppText>
      </View>
      {items.map((item) => (
        <View key={item.label} style={{ minHeight: 48, flexDirection: "row", alignItems: "center", gap: space.sm }}>
          <View style={{ flex: 1 }}>
            <AppText>{item.label}</AppText>
            <AppText variant="muted">{t(`activity:gear.${item.kind}`)}</AppText>
          </View>
          <Button
            variant="outline"
            label={t("activity:gear.draftRemove")}
            accessibilityLabel={`${t("activity:gear.draftRemove")}: ${item.label}`}
            disabled={disabled}
            onPress={() => onChange(items.filter((entry) => entry !== item))}
          />
        </View>
      ))}
      <AddGear items={items} disabled={disabled} onAdd={(item) => onChange([...items, item])} />
    </View>
  );
}
