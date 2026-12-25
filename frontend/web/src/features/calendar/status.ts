import { Check, Clock, Flag, Hourglass, type LucideIcon } from "lucide-react";
import type { CalendarStatus } from "./api";

/** One shape per status, so the colour is never the only difference (ui-spec, Calendar). */
export const statusIcons: Record<CalendarStatus, LucideIcon> = {
  hosting: Flag,
  confirmed: Check,
  waitlisted: Clock,
  offered: Hourglass,
};
