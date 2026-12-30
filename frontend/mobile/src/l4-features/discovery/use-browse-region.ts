import { useAppTranslation } from "../../lib/i18n";
import { useAllRegions, useRegions } from "../onboarding/mobile";
import { useSettings } from "../settings/use-settings";
import { regionName } from "./browse-region";

/** The saved region id: null for all of Malaysia, undefined while the settings are not loaded. */
export function useSavedRegion(): string | null | undefined {
  const { data } = useSettings();
  return data ? (data.browse_region_id ?? null) : undefined;
}

/** What Home, Explore and the top bar call the browse region; null until it is known. */
export function useBrowseRegion(): { short: string; full: string } | null {
  const { t } = useAppTranslation();
  const saved = useSavedRegion();
  const regions = useRegions();
  const known = regions.data?.some(({ id }) => id === saved) ?? false;
  // Only a state without areas is missing from the list that the cards already use.
  const all = useAllRegions(Boolean(saved) && regions.isSuccess && !known);
  const name = regionName(saved, [...(regions.data ?? []), ...(all.data ?? [])]);
  if (name?.kind !== "malaysia") return name;
  const malaysia = t("home:region");
  return { short: malaysia, full: malaysia };
}
