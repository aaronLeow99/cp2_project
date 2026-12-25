import { useMemo, type ComponentProps } from "react";
import { Button } from "../../../components/ui/button";
import { Select } from "../../../components/ui/input";
import { errorKey } from "../../../lib/errors";
import { useAppTranslation } from "../../../lib/i18n";
import { useAllRegions, type Region } from "../../onboarding/api";

const byOrder = (a: Region, b: Region) =>
  a.sort_order - b.sort_order || a.name.localeCompare(b.name);

/**
 * The optional location on the profile (ADR 0027): the country, a state or an area, never a point.
 * The first choice clears it. `savedName` stands in for the saved region until the list is here,
 * or when the list does not load.
 */
export function LocationField({
  id,
  value,
  savedName,
  ...props
}: Omit<ComponentProps<"select">, "id" | "value" | "children"> & {
  id: string;
  value: string;
  savedName?: string | null;
}) {
  const { t } = useAppTranslation();
  const regions = useAllRegions();
  const groups = useMemo(() => {
    const all = [...(regions.data ?? [])].sort(byOrder);
    return {
      countries: all.filter(({ level }) => level === "country"),
      states: all
        .filter(({ level }) => level === "state")
        .map((state) => ({ state, areas: all.filter((area) => area.parent_id === state.id) })),
    };
  }, [regions.data]);
  const listed = regions.data?.some((region) => region.id === value);
  const option = ({ id: region, name }: Region) => (
    <option key={region} value={region}>
      {name}
    </option>
  );

  return (
    <div className="grid gap-1">
      <label htmlFor={id} className="text-label">
        {t("profile:edit.location")}
      </label>
      <Select id={id} value={value} aria-describedby={`${id}-hint`} {...props}>
        <option value="">{t("profile:edit.noLocation")}</option>
        {value && !listed && <option value={value}>{savedName}</option>}
        {groups.countries.map(option)}
        {groups.states.map(({ state, areas }) =>
          areas.length ? (
            <optgroup key={state.id} label={state.name}>
              {[state, ...areas].map(option)}
            </optgroup>
          ) : (
            option(state)
          ),
        )}
      </Select>
      <p id={`${id}-hint`} className="text-small text-text-muted">
        {t("profile:edit.locationHint")}
      </p>
      {regions.isError && (
        <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className="text-body text-danger">
            {t(errorKey(regions.error, "errors:onboarding.regionsFailed"))}
          </p>
          <Button type="button" size="sm" variant="outline" onClick={() => void regions.refetch()}>
            {t("common:retry")}
          </Button>
        </div>
      )}
    </div>
  );
}
