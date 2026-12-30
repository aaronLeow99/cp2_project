import { useRef, useState } from "react";
import { View } from "react-native";

import { PickerField } from "./PickerField";
import { RadioRows } from "./RadioRows";
import { moveReaderTo } from "./reader-focus";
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
  /** The text beside the field says it already. It stays the accessible name and the title of the sheet. */
  hideLabel?: boolean;
};

/**
 * A choice from a list (React Native has no native select). The field opens a sheet of radio rows;
 * the label is its accessible name and the chosen text its value.
 */
export function Select({ label, value, options, onChange, placeholder, closeLabel, disabled = false, hint, error, hideLabel }: Props) {
  const [open, setOpen] = useState(false);
  const chosen = options.find((option) => option.value === value);
  const field = useRef<View>(null);

  return (
    <View style={{ flexGrow: 1, flexBasis: 120 }}>
      <PickerField
        ref={field}
        label={label}
        text={chosen?.label ?? null}
        placeholder={placeholder}
        open={open}
        disabled={disabled}
        hint={hint}
        error={error}
        hideLabel={hideLabel}
        onPress={() => setOpen(true)}
      />
      {/* A screen reader would start again at the top of the page. */}
      <Sheet visible={open} title={label} onClose={() => setOpen(false)} onClosed={() => moveReaderTo(field, { after: "sheet" })} closeLabel={closeLabel}>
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
