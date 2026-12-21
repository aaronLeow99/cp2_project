import type { useAppTranslation } from "../../lib/i18n";

import type { AreaLabel } from "./area-filter";

/** The area button's text: the area's name on a phone, or the full "State · Area" for the accessible name. */
export function areaLabelText(label: AreaLabel | null, t: ReturnType<typeof useAppTranslation>["t"], full = false): string {
  if (!label) return "…";
  if (label.kind === "all") return t("explore:area.all");
  if (label.kind === "state") return t("explore:area.wholeState", { name: label.name });
  return full ? label.full : label.short;
}
