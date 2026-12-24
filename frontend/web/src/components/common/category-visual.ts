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
} from "../icons/coolicons";

/** Category icons by the `icon` key of GET /categories (ui-spec 7.3). */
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

/**
 * The neutral cover of the public share page, which has no activity id or level for the generated
 * placeholder (ui-spec 7.2). A whole class name, so Tailwind sees it.
 */
export const COVER_CLASSES = "bg-cover-slate text-cover-slate-fg";
