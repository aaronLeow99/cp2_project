import { useState } from "react";
import { View } from "react-native";

import { PickerField } from "./PickerField";
import { RadioRows } from "./RadioRows";
import { Sheet } from "./Sheet";

export type SelectOption = { value: string; label: string };

type Props = {
  label: string;
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  /** Shown while nothing is chosen. */
  placeholder: string;
  /** The close button of the list. */
  closeLabel: string;
  disabled?: boolean;
  hint?: string;
  error?: string;
};

/**
 * A choice from a list (React Native has no native select). The field opens a sheet of radio rows;
 * the label is its accessible name and the chosen text its value.
 */
export function Select({ label, value, options, onChange, placeholder, closeLabel, disabled = false, hint, error }: Props) {
  const [open, setOpen] = useState(false);
  const chosen = options.find((option) => option.value === value);

  return (
    <View style={{ flexGrow: 1, flexBasis: 120 }}>
      <PickerField
        label={label}
        text={chosen?.label ?? null}
        placeholder={placeholder}
        open={open}
        disabled={disabled}
        hint={hint}
        error={error}
        onPress={() => setOpen(true)}
      />
      <Sheet visible={open} title={label} onClose={() => setOpen(false)} closeLabel={closeLabel}>
        <RadioRows
          options={options}
          value={value}
          onChange={(next) => {
            onChange(next);
            setOpen(false);
          }}
        />
      </Sheet>
    </View>
  );
}
