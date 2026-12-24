import type { ReactNode } from "react";

import { PressableScale } from "./PressableScale";

type Props = {
  /** What the button does; an icon has no text of its own, so this is required. */
  accessibilityLabel: string;
  onPress: () => void;
  children: ReactNode;
  disabled?: boolean;
  /** The fill of the round target, such as the shade behind a control on a photo. */
  backgroundColor?: string;
};

/** A round 48 dp touch target around an icon or avatar. */
export function IconButton({ accessibilityLabel, onPress, children, disabled = false, backgroundColor }: Props) {
  return (
    <PressableScale
      radius={24}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      containerStyle={{ opacity: disabled ? 0.38 : 1 }}
      style={{ width: 48, height: 48, alignItems: "center", justifyContent: "center", backgroundColor }}
    >
      {children}
    </PressableScale>
  );
}
