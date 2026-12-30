import { useState } from "react";
import { View } from "react-native";

import { Button } from "../../l1-controls";
import { PickerField, Sheet } from "../../l2-compositions";
import { useAppTranslation } from "../../lib/i18n";
import { RegionChoices } from "../discovery/RegionChoices";

type Props = {
  value: string | null;
  /** The location in words, or null while it is not known. */
  name: string | null;
  disabled: boolean;
  onChange: (id: string | null) => void;
};

/** The optional location on the profile: a state or one of its areas, never coordinates (ADR 0027). */
export function LocationField({ value, name, disabled, onChange }: Props) {
  const { t } = useAppTranslation();
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <View>
      <PickerField
        label={t("app:profile.location")}
        text={value === null ? null : (name ?? "…")}
        placeholder={t("app:profile.noLocation")}
        hint={t("app:profile.locationNote")}
        open={open}
        disabled={disabled}
        onPress={() => setOpen(true)}
      />
      {value !== null && (
        <View style={{ alignItems: "flex-start" }}>
          <Button variant="link" label={t("app:profile.clearLocation")} disabled={disabled} onPress={() => onChange(null)} />
        </View>
      )}
      <Sheet visible={open} title={t("app:profile.location")} onClose={close} closeLabel={t("common:close")}>
        <RegionChoices
          visible={open}
          saved={value}
          onPick={({ id }) => {
            onChange(id);
            close();
          }}
        />
      </Sheet>
    </View>
  );
}
