import { Check, ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { Button } from "../../../components/ui/button";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "../../../components/ui/sheet";
import { cn } from "../../../lib/cn";
import { useAppTranslation } from "../../../lib/i18n";
import { useRegions, type Region } from "../../onboarding/api";

const ROW =
  "flex h-11 w-full items-center gap-3 rounded-md px-3 text-left text-body hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring md:h-10";

function Row({
  current,
  onClick,
  children,
  next = false,
}: {
  current: boolean;
  onClick: () => void;
  children: string;
  next?: boolean;
}) {
  return (
    <li>
      <button
        type="button"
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

function byOrder(a: Region, b: Region) {
  return a.sort_order - b.sort_order || a.name.localeCompare(b.name);
}

/**
 * The lists, mounted on each open: states, then the areas of one state.
 */
function AreaLists({
  regions,
  selected,
  onSelect,
}: {
  regions: Region[];
  selected: string;
  onSelect: (value: string) => void;
}) {
  const { t } = useAppTranslation();
  const chosen = regions.find((region) => region.id === selected);
  const [stateId, setStateId] = useState<string | null>(() =>
    chosen?.level === "area" ? chosen.parent_id : chosen?.level === "state" ? chosen.id : null,
  );
  const list = useRef<HTMLUListElement>(null);
  const moved = useRef(false);
  // After moving between the lists, focus the first button of the new one.
  useEffect(() => {
    if (moved.current) list.current?.querySelector("button")?.focus();
  }, [stateId]);
  const go = (next: string | null) => {
    moved.current = true;
    setStateId(next);
  };

  const state = stateId ? regions.find((region) => region.id === stateId) : undefined;
  if (!state) {
    const states = regions.filter((region) => region.level === "state").sort(byOrder);
    return (
      <ul ref={list} className="flex flex-col gap-1">
        {states.map((item) => (
          <Row key={item.id} current={false} next onClick={() => go(item.id)}>
            {item.name}
          </Row>
        ))}
      </ul>
    );
  }
  const areas = regions.filter((region) => region.parent_id === state.id).sort(byOrder);
  return (
    <div className="flex min-h-0 flex-col gap-2">
      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-label={t("explore:area.back")}
          onClick={() => go(null)}
          className="inline-flex size-11 shrink-0 items-center justify-center rounded-full hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-ring md:size-10"
        >
          <ChevronLeft aria-hidden="true" className="size-5" />
        </button>
        <h3 className="text-label font-semibold">{state.name}</h3>
      </div>
      <ul ref={list} className="flex flex-col gap-1">
        {areas.map((area) => (
          <Row key={area.id} current={selected === area.id} onClick={() => onSelect(area.id)}>
            {area.name}
          </Row>
        ))}
      </ul>
    </div>
  );
}

/**
 * Chooses the home area in Settings (T-W1.07): areas only, and nothing is saved until "Save home
 * area" confirms the choice (owner). Closing the picker keeps the saved area. The parent saves
 * and closes it on success; a failure stays in the picker beside the button.
 */
export function HomeAreaPicker({
  homeId,
  open,
  onOpenChange,
  onConfirm,
  saving,
  error,
}: {
  homeId: string | undefined;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (areaId: string) => void;
  saving: boolean;
  error: string | null;
}) {
  const { t } = useAppTranslation();
  const regions = useRegions();
  const [chosen, setChosen] = useState<string | undefined>(undefined);
  const errorId = useId();
  const pick = chosen ?? homeId;
  const changed = Boolean(chosen && chosen !== homeId);
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (saving) return;
        if (!next) setChosen(undefined);
        onOpenChange(next);
      }}
    >
      <SheetTrigger asChild>
        <Button variant="outline" disabled={!regions.isSuccess}>
          {t("settings:account.change")}{" "}
          <span className="sr-only">{t("settings:account.homeArea")}</span>
        </Button>
      </SheetTrigger>
      <SheetContent
        side="bottom"
        closeLabel={t("common:close")}
        aria-describedby={undefined}
        className="overflow-hidden md:inset-auto md:top-1/2 md:left-1/2 md:max-h-[85dvh] md:w-full md:max-w-md md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-xl md:pb-6 md:data-[state=closed]:animate-zoom-out md:data-[state=open]:animate-zoom-in"
      >
        <SheetTitle>{t("settings:account.choose")}</SheetTitle>
        {/* Only the lists scroll, so Save stays in view below them. */}
        <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1">
          {regions.data && (
            <AreaLists regions={regions.data} selected={pick ?? ""} onSelect={setChosen} />
          )}
        </div>
        <div className="flex flex-col gap-2">
          {error && (
            <p id={errorId} role="alert" className="text-body text-danger">
              {error}
            </p>
          )}
          <Button
            disabled={!changed}
            loading={saving}
            aria-describedby={error ? errorId : undefined}
            onClick={() => chosen && onConfirm(chosen)}
          >
            {saving ? t("settings:saving") : t("settings:account.save")}
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
