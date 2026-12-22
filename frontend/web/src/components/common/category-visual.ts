import {
  Dices,
  Dumbbell,
  Gamepad2,
  GraduationCap,
  HandHeart,
  Landmark,
  Mountain,
  Music,
  Palette,
  Shapes,
  Trophy,
  Users,
  Utensils,
  type LucideIcon,
} from "lucide-react";

/**
 * Category icons and the cover tint. `icon` comes from GET /categories (ui-spec 7.3 names the
 * coolicons set). Until those icons are added (U1), each key shows its nearest lucide icon.
 */

const ICONS: Record<string, LucideIcon> = {
  trophy: Trophy,
  dice: Dices,
  gamepad: Gamepad2,
  mountain: Mountain,
  dumbbell: Dumbbell,
  "music-notes": Music,
  palette: Palette,
  utensils: Utensils,
  "graduation-cap": GraduationCap,
  users: Users,
  "hand-heart": HandHeart,
  "building-arch": Landmark,
};

/** The lucide icon for a category's icon key; a neutral shape for unknown keys. */
export function categoryIcon(key: string | undefined): LucideIcon {
  return (key && ICONS[key]) || Shapes;
}

/**
 * One neutral tint for every cover: the per-category colour is gone (PR 5, owner decision) and
 * the icon and name identify the category. A whole class name, so Tailwind sees it.
 */
export const COVER_CLASSES = "bg-cover-slate text-cover-slate-fg";
