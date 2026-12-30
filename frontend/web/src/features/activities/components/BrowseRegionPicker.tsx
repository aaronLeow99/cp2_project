import { Check, ChevronDown, ChevronLeft, ChevronRight, MapPin } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useOverlay } from "../../../lib/overlay-history";
import { OverlayGuard } from "../../../components/common/OverlayGuard";
import { SkeletonRows, Waiting } from "../../../components/common/Waiting";
import { Button } from "../../../components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "../../../components/ui/popover";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "../../../components/ui/sheet";
import { cn } from "../../../lib/cn";
import { errorKey } from "../../../lib/errors";
import { useAppTranslation } from "../../../lib/i18n";
import { useAllRegions, type Region } from "../../onboarding/api";
import { useSaveSettings, useSettings } from "../../settings/api";
import { useBrowseRegion } from "../hooks/useBrowseRegion";

const ROW =
  "flex h-11 w-full items-center gap-3 rounded-md px-3 text-left text-body hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-50 md:h-10";

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

function byOrder(a: Region, b: Region) {
  return a.sort_order - b.sort_order || a.name.localeCompare(b.name);
}

function Row({
  current,
  onClick,
  disabled,
  children,
  next = false,
}: {
  current: boolean;
  onClick: () => void;
  disabled: boolean;
  children: string;
  next?: boolean;
}) {
  return (
    <li>
      <button
        type="button"
        disabled={disabled}
        aria-current={current ? "true" : undefined}
        onClick={onClick}
        className={cn(ROW, current && "font-semibold")}
      >
        <span className="min-w-0 flex-1 truncate">{children}</span>
        {current && <Check aria-hidden="true" className="size-4 shrink-0" />}
        {next && <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-text-muted" />}
      </button>
    </li>
  );
}

/**
 * Two-level browse region list (ADR 0027): all of Malaysia, any state or federal territory,
 * or any area under a state that has seeded areas.
 */
function RegionOptions({
  regions,
  selected,
  saving,
  onSelect,
}: {
  regions: Region[];
  selected: string | null;
  saving: boolean;
  onSelect: (regionId: string | null) => void;
}) {
  const { t } = useAppTranslation();
  const areasByState = useMemo(() => {
    const map = new Map<string, Region[]>();
    for (const region of regions) {
      if (region.level === "area" && region.parent_id) {
        const list = map.get(region.parent_id);
        if (list) list.push(region);
        else map.set(region.parent_id, [region]);
      }
    }
    for (const list of map.values()) list.sort(byOrder);
    return map;
  }, [regions]);

  const chosen = selected ? regions.find((region) => region.id === selected) : undefined;
  const [stateId, setStateId] = useState<string | null>(() => {
    if (chosen?.level === "area") return chosen.parent_id;
    if (chosen?.level === "state" && (areasByState.get(chosen.id)?.length ?? 0) > 0) {
      return chosen.id;
    }
    return null;
  });

  const list = useRef<HTMLUListElement>(null);
  const moved = useRef(false);
  useEffect(() => {
    if (moved.current) list.current?.querySelector("button")?.focus();
  }, [stateId]);
  const go = (next: string | null) => {
    moved.current = true;
    setStateId(next);
  };

  const activeState = stateId ? regions.find((region) => region.id === stateId) : undefined;
  if (!activeState) {
    const states = regions.filter((region) => region.level === "state").sort(byOrder);
    return (
      <ul ref={list} className="flex flex-col gap-1">
        <Row current={selected === null} disabled={saving} onClick={() => onSelect(null)}>
          {t("nav:region.allMalaysia")}
        </Row>
        {states.map((state) => {
          const hasAreas = (areasByState.get(state.id)?.length ?? 0) > 0;
          const isCurrent =
            selected === state.id || (chosen?.level === "area" && chosen.parent_id === state.id);
          return (
            <Row
              key={state.id}
              current={isCurrent}
              next={hasAreas}
              disabled={saving}
              onClick={() => (hasAreas ? go(state.id) : onSelect(state.id))}
            >
              {state.name}
            </Row>
          );
        })}
      </ul>
    );
  }

  const areas = areasByState.get(activeState.id) ?? [];
  return (
    <div className="flex min-h-0 flex-col gap-2">
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={saving}
          aria-label={t("nav:region.back")}
          onClick={() => go(null)}
          className={cn(
            "inline-flex size-11 shrink-0 items-center justify-center rounded-full hover:bg-surface-muted disabled:opacity-50 md:size-10",
            FOCUS,
          )}
        >
          <ChevronLeft aria-hidden="true" className="size-5" />
        </button>
        <h3 className="min-w-0 truncate text-label font-semibold">{activeState.name}</h3>
      </div>
      <ul ref={list} className="flex flex-col gap-1">
        <Row
          current={selected === activeState.id}
          disabled={saving}
          onClick={() => onSelect(activeState.id)}
        >
          {t("nav:region.wholeState", { name: activeState.name })}
        </Row>
        {areas.map((area) => (
          <Row
            key={area.id}
            current={selected === area.id}
            disabled={saving}
            onClick={() => onSelect(area.id)}
          >
            {area.name}
          </Row>
        ))}
      </ul>
    </div>
  );
}

const SHEET = ["open", "region"] as const;

/**
 * Global browse region selector (ADR 0027, ui-spec 8.1): popover at the top right on desktop and
 * tablet, bottom sheet from the right side of the top bar on phone.
 */
export function BrowseRegionPicker({ mode }: { mode: "popover" | "sheet" }) {
  const { t } = useAppTranslation();
  const titleId = useId();
  const sheet = useOverlay({ param: SHEET });
  const [popover, setPopover] = useState(false);
  const open = mode === "sheet" ? sheet.open : popover;
  const settings = useSettings();
  const save = useSaveSettings();
  const regionName = useBrowseRegion();
  const regions = useAllRegions(open);

  const label = regionName ?? t("nav:region.malaysia");
  const rawId = settings.data?.browse_region_id ?? null;
  const rawRegion = rawId ? regions.data?.find((region) => region.id === rawId) : undefined;
  const selected = rawRegion?.level === "country" ? null : rawId;

  function handleOpenChange(next: boolean) {
    if (save.isPending) return;
    if (next) save.reset();
    if (mode === "sheet") sheet.onOpenChange(next);
    else setPopover(next);
  }
  function done() {
    if (mode === "sheet") sheet.finish();
    else setPopover(false);
  }

  function handleSelect(regionId: string | null) {
    if (regionId === selected) {
      done();
      return;
    }
    save.save({ browse_region_id: regionId }, { onSuccess: done });
  }

  const trigger = (
    <button
      type="button"
      aria-label={t("nav:region.trigger", { region: label })}
      className={cn(
        "pressable inline-flex min-w-0 items-center gap-1.5 rounded-full text-text transition-colors",
        mode === "popover"
          ? "h-10 max-w-64 border border-input bg-surface px-3.5 text-label font-semibold shadow-control hover:border-text hover:bg-surface-muted"
          : "h-11 max-w-full px-2.5 text-small font-semibold hover:bg-glass-fill",
        FOCUS,
      )}
    >
      <MapPin aria-hidden="true" className="size-4 shrink-0 text-text-muted" />
      <span className="min-w-0 truncate">{label}</span>
      <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-text-muted" />
    </button>
  );

  const body = (
    <>
      <div
        className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1"
        aria-busy={save.isPending || undefined}
      >
        {regions.isPending && (
          <Waiting>
            <SkeletonRows count={4} className="h-10" />
          </Waiting>
        )}
        {regions.isError && (
          <div className="flex flex-col items-start gap-2 py-2">
            <p role="alert" className="text-body text-danger">
              {t(errorKey(regions.error, "errors:onboarding.regionsFailed"))}
            </p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void regions.refetch()}
            >
              {t("common:retry")}
            </Button>
          </div>
        )}
        {regions.data && (
          <RegionOptions
            regions={regions.data}
            selected={selected}
            saving={save.isPending}
            onSelect={handleSelect}
          />
        )}
      </div>
      {save.isError && (
        <p role="alert" className="text-body text-danger">
          {t(errorKey(save.error, "errors:settings.saveFailed"))}
        </p>
      )}
    </>
  );

  if (mode === "sheet") {
    return (
      <Sheet open={sheet.open} onOpenChange={handleOpenChange}>
        <SheetTrigger asChild>{trigger}</SheetTrigger>
        <SheetContent
          side="bottom"
          closeLabel={t("common:close")}
          aria-describedby={undefined}
          className="overflow-hidden"
        >
          <SheetTitle>{t("nav:region.title")}</SheetTitle>
          <OverlayGuard busy={save.isPending} />
          {body}
        </SheetContent>
      </Sheet>
    );
  }

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent
        align="end"
        aria-labelledby={titleId}
        className="flex max-h-[min(28rem,calc(100dvh-6rem))] w-80 flex-col gap-3 overflow-hidden p-4"
      >
        <h2 id={titleId} className="text-label font-semibold">
          {t("nav:region.title")}
        </h2>
        {body}
      </PopoverContent>
    </Popover>
  );
}
