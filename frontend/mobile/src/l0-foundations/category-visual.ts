// Category icons by the `icon` key of GET /categories (ui-spec 7.3), after the web's
// components/common/category-visual.ts. The icon never stands alone: the category's name is beside it.
import {
  BuildingArchIcon,
  DiceIcon,
  DumbbellIcon,
  GamepadIcon,
  GraduationCapIcon,
  HandHeartIcon,
  MountainIcon,
  MusicNotesIcon,
  PaletteIcon,
  ShapesIcon,
  TrophyIcon,
  UsersIcon,
  UtensilsIcon,
  type DuotoneIcon,
} from "./coolicons";

const ICONS: Record<string, DuotoneIcon> = {
  trophy: TrophyIcon,
  dice: DiceIcon,
  gamepad: GamepadIcon,
  mountain: MountainIcon,
  dumbbell: DumbbellIcon,
  "music-notes": MusicNotesIcon,
  palette: PaletteIcon,
  utensils: UtensilsIcon,
  "graduation-cap": GraduationCapIcon,
  users: UsersIcon,
  "hand-heart": HandHeartIcon,
  "building-arch": BuildingArchIcon,
};

/** The icon for a category's icon key; a neutral shape for unknown keys. */
export function categoryIcon(key: string | undefined): DuotoneIcon {
  return (key && ICONS[key]) || ShapesIcon;
}
