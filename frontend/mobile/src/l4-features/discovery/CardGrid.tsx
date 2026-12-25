// Cards in two columns on a phone, more where there is room (ui-spec 3.9): the numbers a list needs,
// the cell of one card, and the skeleton in the same shape.
import type { ReactNode } from "react";
import { useWindowDimensions, View } from "react-native";

import { useTheme } from "../../l0-foundations";
import { ActivityCardSkeleton } from "../../l3-components/ActivityCard";

const CARD_MIN = 220;

export function useCardGrid() {
  const { space } = useTheme();
  const { width } = useWindowDimensions();
  const gap = space.md;
  const inner = width - 2 * space.lg;
  const columns = Math.max(2, Math.floor((inner + gap) / (CARD_MIN + gap)));
  return { columns, gap, cardWidth: (inner - gap * (columns - 1)) / columns };
}

/** One card's place; cards of a row share the height of the tallest. */
export function CardCell({ width, opacity = 1, children }: { width: number; opacity?: number; children: ReactNode }) {
  return <View style={{ width, opacity }}>{children}</View>;
}

export function CardGridSkeleton({ rows = 2 }: { rows?: number }) {
  const { columns, gap, cardWidth } = useCardGrid();
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap }}>
      {Array.from({ length: rows * columns }, (_, index) => (
        <CardCell key={index} width={cardWidth}>
          <ActivityCardSkeleton />
        </CardCell>
      ))}
    </View>
  );
}
