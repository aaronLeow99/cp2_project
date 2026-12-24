import { useQuery } from "@tanstack/react-query";
import { api } from "../../../lib/api";
import { AppError } from "../../../lib/errors";
import { useAppTranslation } from "../../../lib/i18n";
import { regionKeys, useRegions, type Region } from "../../onboarding/api";
import { useSettings } from "../../settings/api";

/** All 16 states and federal territories, also those with no area yet. */
async function listAllRegions(): Promise<Region[]> {
  const { data } = await api.GET("/api/v1/regions", { params: { query: { include_empty: true } } });
  if (!data) throw new AppError("errors:onboarding.regionsFailed");
  return data.items;
}

/**
 * The name of the region that Home and Explore show (ADR 0027): "Malaysia", "Selangor" or
 * "Petaling Jaya, Selangor". Null until it is known. The server applies the region itself; this
 * is only what the page says.
 */
export function useBrowseRegion(): string | null {
  const { t } = useAppTranslation();
  const settings = useSettings();
  const regions = useRegions();
  const id = settings.data?.browse_region_id ?? null;
  const known = regions.data?.some((region) => region.id === id) ?? false;
  // Only a state with no areas is missing from the list the cards already use.
  const all = useQuery({
    queryKey: [...regionKeys.all, "with-empty"],
    queryFn: listAllRegions,
    staleTime: 3_600_000,
    enabled: id !== null && regions.isSuccess && !known,
  });
  if (!settings.data) return null;
  if (id === null) return t("home:region");
  const byId = new Map([...(all.data ?? []), ...(regions.data ?? [])].map((r) => [r.id, r]));
  const region = byId.get(id);
  if (!region) return null;
  if (region.level === "country") return t("home:region");
  const state = region.level === "area" && region.parent_id ? byId.get(region.parent_id) : null;
  return state ? `${region.name}, ${state.name}` : region.name;
}
