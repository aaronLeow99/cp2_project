import { useAppTranslation } from "../../../lib/i18n";
import { useAllRegions, useRegions } from "../../onboarding/api";
import { useSettings } from "../../settings/api";

/**
 * The name of the region that the header, Home and Explore show (ADR 0027): "Malaysia", "Selangor"
 * or "Petaling Jaya, Selangor". Null until it is known. The server applies the region itself; this
 * is only what the page says.
 */
export function useBrowseRegion(): string | null {
  const { t } = useAppTranslation();
  const settings = useSettings();
  const id = settings.data?.browse_region_id ?? null;
  const regions = useRegions(id !== null);
  const known = regions.data?.some((region) => region.id === id) ?? false;
  // Only a state with no areas is missing from the list the cards already use.
  const all = useAllRegions(id !== null && regions.isSuccess && !known);
  if (!settings.data) return null;
  if (id === null) return t("nav:region.malaysia");
  const byId = new Map([...(all.data ?? []), ...(regions.data ?? [])].map((r) => [r.id, r]));
  const region = byId.get(id);
  if (!region) return null;
  if (region.level === "country") return t("nav:region.malaysia");
  const state = region.level === "area" && region.parent_id ? byId.get(region.parent_id) : null;
  return state ? `${region.name}, ${state.name}` : region.name;
}
