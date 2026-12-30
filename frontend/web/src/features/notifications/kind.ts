import {
  Bell,
  CalendarClock,
  CalendarX,
  CircleCheck,
  ClipboardCheck,
  Hourglass,
  MapPin,
  TimerOff,
  UserMinus,
  type LucideIcon,
} from "lucide-react";
import { useAppTranslation } from "../../lib/i18n";

/** The kinds the server sends today (backend notifications/rules.py); the text is written here. */
const ICONS: Record<string, LucideIcon> = {
  rsvp_confirmed: CircleCheck,
  rsvp_offer: Hourglass,
  rsvp_changed: CalendarClock,
  venue_changed: MapPin,
  rsvp_removed: UserMinus,
  activity_cancelled: CalendarX,
  rsvp_expired: TimerOff,
  t24_standard: CalendarClock,
  t2_standard: CalendarClock,
  user_reminder: CalendarClock,
  verify_reminder: ClipboardCheck,
  verify_last_call: ClipboardCheck,
};

/** Whether it asks the host, after the end, to confirm who came (ADR 0011). */
export const asksAttendance = (kind: string) =>
  kind === "verify_reminder" || kind === "verify_last_call";

export function kindIcon(kind: string): LucideIcon {
  return Object.hasOwn(ICONS, kind) ? (ICONS[kind] ?? Bell) : Bell;
}

/**
 * The sentence for a notification. Rows store no text (INV-20), so it is made here from the kind
 * and the activity's title; a kind this build does not know gets a general line, never a blank.
 */
export function useKindLine() {
  const { t } = useAppTranslation();
  // `t` is typed per key; a kind picks its key at run time, so it is called through this type.
  const say = t as unknown as (key: string, values: Record<string, string>) => string;
  return (kind: string, title: string) =>
    say(`notifications:kind.${Object.hasOwn(ICONS, kind) ? kind : "other"}`, { title });
}
