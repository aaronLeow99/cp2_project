import { matchLocale } from "@gatherx/i18n/metadata";
import { SlidersHorizontal, X } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { cn } from "../../../lib/cn";
import { useAppTranslation } from "../../../lib/i18n";
import { formatDay } from "../../../lib/time";
import { Button } from "../../../components/ui/button";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "../../../components/ui/sheet";
import {
  PRICES,
  WHEN_PRESETS,
  dayStart,
  presetDays,
  presetOf,
  type Day,
  type Price,
} from "../explore-filters";

/**
 * The day and price filters of the browse lists (Explore, Search): chips from 768 px, a Filters
 * button with a bottom sheet below that. Values live in the URL; the pages own them.
 */

// Pills: 44 px on touch, 40 px from the tablet layout up (ui-spec).
export const PILL =
  "inline-flex h-11 shrink-0 items-center gap-2 rounded-full border px-4 text-sm font-medium whitespace-nowrap md:h-10";

function Chip({
  pressed,
  onClick,
  children,
}: {
  pressed: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={cn(
        PILL,
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
        pressed
          ? "border-text bg-text text-surface"
          : "border-input bg-surface text-text hover:border-text hover:bg-surface-muted",
      )}
    >
      {children}
    </button>
  );
}

/** A labelled row of chips; the label shows only in the sheet. */
function Group({
  label,
  visibleLabel = false,
  className,
  children,
}: {
  label: string;
  visibleLabel?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <div role="group" aria-labelledby={id} className={cn("flex flex-wrap gap-2", className)}>
      <span id={id} className={visibleLabel ? "basis-full text-sm font-semibold" : "sr-only"}>
        {label}
      </span>
      {children}
    </div>
  );
}

export interface Choice {
  from: Day | null;
  to: Day | null;
  price: Price | null;
}

export function WhenOptions({
  choice,
  onChange,
  visibleLabel,
  className,
}: {
  choice: Choice;
  onChange: (days: Pick<Choice, "from" | "to">) => void;
  visibleLabel?: boolean;
  className?: string;
}) {
  const { t } = useAppTranslation();
  const when = presetOf(choice.from, choice.to, new Date());
  return (
    <Group label={t("explore:when.label")} visibleLabel={visibleLabel} className={className}>
      {WHEN_PRESETS.map((value) => (
        <Chip
          key={value}
          pressed={when === value}
          onClick={() => {
            const days = presetDays(value, new Date());
            onChange({ from: days?.from ?? null, to: days?.to ?? null });
          }}
        >
          {t(`explore:when.${value}`)}
        </Chip>
      ))}
      {when === null && choice.from && choice.to && (
        <CustomDays
          from={choice.from}
          to={choice.to}
          onClear={() => onChange({ from: null, to: null })}
        />
      )}
    </Group>
  );
}

/** Days that match no preset (an older link): shown with their range and a button to clear. */
function CustomDays({ from, to, onClear }: { from: Day; to: Day; onClear: () => void }) {
  const { t, i18n } = useAppTranslation();
  const locale = matchLocale([i18n.language]);
  const first = formatDay(dayStart(from), locale);
  const range = from === to ? first : `${first} – ${formatDay(dayStart(to), locale)}`;
  return (
    <span className={cn(PILL, "border-text bg-text pr-0 text-surface")}>
      {t("explore:when.custom", { range })}
      <button
        type="button"
        aria-label={t("explore:when.clearCustom", { range })}
        onClick={onClear}
        className="inline-flex size-11 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring md:size-10"
      >
        <X aria-hidden="true" className="size-4" />
      </button>
    </span>
  );
}

export function PriceOptions({
  price,
  onChange,
  visibleLabel,
  className,
}: {
  price: Price | null;
  onChange: (price: Price | null) => void;
  visibleLabel?: boolean;
  className?: string;
}) {
  const { t } = useAppTranslation();
  return (
    <Group label={t("explore:price.label")} visibleLabel={visibleLabel} className={className}>
      <Chip pressed={price === null} onClick={() => onChange(null)}>
        {t("explore:price.any")}
      </Chip>
      {PRICES.map((value) => (
        <Chip key={value} pressed={price === value} onClick={() => onChange(value)}>
          {t(`explore:price.${value}`)}
        </Chip>
      ))}
    </Group>
  );
}

/** The sheet's own copy of the choice; it is mounted on each open and applied with Apply. */
function FiltersForm({ initial, onApply }: { initial: Choice; onApply: (choice: Choice) => void }) {
  const { t } = useAppTranslation();
  const [choice, setChoice] = useState(initial);
  return (
    <>
      <SheetTitle>{t("explore:filters.title")}</SheetTitle>
      <WhenOptions
        visibleLabel
        choice={choice}
        onChange={(days) => setChoice({ ...choice, ...days })}
      />
      <PriceOptions
        visibleLabel
        price={choice.price}
        onChange={(price) => setChoice({ ...choice, price })}
      />
      <div className="mt-2 flex gap-3">
        <Button
          variant="outline"
          className="flex-1"
          onClick={() => setChoice({ from: null, to: null, price: null })}
        >
          {t("explore:filters.clear")}
        </Button>
        <Button className="flex-1" onClick={() => onApply(choice)}>
          {t("explore:filters.apply")}
        </Button>
      </div>
    </>
  );
}

/** Below 768 px: one button with the number of choices made, opening a bottom sheet. */
export function FiltersSheet({
  choice,
  onApply,
  className,
}: {
  choice: Choice;
  onApply: (choice: Choice) => void;
  className?: string;
}) {
  const { t } = useAppTranslation();
  const [open, setOpen] = useState(false);
  const count = (choice.from === null ? 0 : 1) + (choice.price === null ? 0 : 1);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <button
          type="button"
          className={cn(
            PILL,
            "border-input bg-surface text-text hover:border-text hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
            className,
          )}
        >
          <SlidersHorizontal aria-hidden="true" className="size-4" />
          {t("explore:filters.open")}
          {count > 0 && (
            <span
              aria-hidden="true"
              className="inline-flex size-5 items-center justify-center rounded-full bg-text text-2xs font-bold text-surface"
            >
              {count}
            </span>
          )}
          {count > 0 && (
            <>
              {" "}
              <span className="sr-only">{t("explore:filters.selected", { count })}</span>
            </>
          )}
        </button>
      </SheetTrigger>
      {/* Radix returns focus to the button on close. */}
      <SheetContent
        side="bottom"
        closeLabel={t("common:close")}
        aria-describedby={undefined}
        className="overflow-y-auto"
      >
        <FiltersForm
          initial={choice}
          onApply={(next) => {
            onApply(next);
            setOpen(false);
          }}
        />
      </SheetContent>
    </Sheet>
  );
}
