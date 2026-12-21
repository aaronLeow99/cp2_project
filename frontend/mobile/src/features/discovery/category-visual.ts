// Category icons and cover tints, after the web's components/common/category-visual.ts. `icon` and
// `cover_color_key` come from GET /categories (seeded, frozen keys); the tints are tokens (D-14: low
// saturation, never the only category cue). Each icon is imported on its own so Metro does not
// bundle all of Lucide.
import type { ComponentType } from "react";
import type { LucideProps } from "lucide-react-native";
import Basketball from "lucide-react-native/icons/basketball";
import CircleDot from "lucide-react-native/icons/circle-dot";
import Dices from "lucide-react-native/icons/dices";
import Feather from "lucide-react-native/icons/feather";
import Footprints from "lucide-react-native/icons/footprints";
import Goal from "lucide-react-native/icons/goal";
import Grid3x3 from "lucide-react-native/icons/grid-3x3";
import MicVocal from "lucide-react-native/icons/mic-vocal";
import Mountain from "lucide-react-native/icons/mountain";
import Shapes from "lucide-react-native/icons/shapes";
import Trophy from "lucide-react-native/icons/trophy";
import Volleyball from "lucide-react-native/icons/volleyball";

import { coverKeys, type CoverKey } from "../../theme/tokens";

export type CategoryIcon = ComponentType<LucideProps>;

const ICONS: Record<string, CategoryIcon> = {
  goal: Goal,
  feather: Feather,
  dices: Dices,
  "grid-3x3": Grid3x3,
  // The seed says "dribbble"; Lucide dropped brand icons, so basketball gets its own icon.
  dribbble: Basketball,
  volleyball: Volleyball,
  "circle-dot": CircleDot,
  trophy: Trophy,
  mountain: Mountain,
  footprints: Footprints,
  "mic-vocal": MicVocal,
};

/** The icon for a category's icon key; a neutral shape for unknown keys. */
export function categoryIcon(key: string | undefined): CategoryIcon {
  return (key && ICONS[key]) || Shapes;
}

/** The cover key to use: the category's own, or slate for unknown keys. */
export function coverKey(key: string | undefined): CoverKey {
  return (coverKeys as readonly string[]).includes(key ?? "") ? (key as CoverKey) : "slate";
}
