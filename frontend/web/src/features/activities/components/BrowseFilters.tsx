import { matchLocale } from "@gatherx/i18n/metadata";
import { ChevronDown, SlidersHorizontal, X } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode, type Ref } from "react";
import { useOverlay } from "../../../lib/overlay-history";
import { Button } from "../../../components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "../../../components/ui/dropdown-menu";
import { Input } from "../../../components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "../../../components/ui/popover";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "../../../components/ui/sheet";
import { Switch } from "../../../components/ui/switch";
import { cn } from "../../../lib/cn";
import { formatPrice } from "../../../lib/format";
import { useAppTranslation } from "../../../lib/i18n";
import { formatDay } from "../../../lib/time";
import {
  DATE_PRESETS,
  PRICE_LIMITS,
  SEATS_LEFT,
  SORTS,
  TIMES,
  chosenFilters,
  dayStart,
  parseDay,
  presetDays,
  presetOf,
  today,
  type Day,
  type ExploreFilters,
  type FilterKey,
  type Sort,
} from "../explore-filters";

/**
 * Explore's filters (ui-spec 11, D-39): category, date and level as menus, the rest in a Filters
 * sheet, and every filter in use as a pill that removes it. Each choice applies at once, so the
 * count always belongs to what is chosen. The values live in the URL; the page owns them.
 */

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
// Pills: 44 px on touch, 40 px from the tablet layout up (ui-spec).
const PILL =
  "inline-flex h-11 max-w-full shrink-0 items-center gap-2 rounded-full border px-4 text-label whitespace-nowrap md:h-10";
const CONTROL = cn(
  PILL,
  FOCUS,
  "border-input bg-surface text-text hover:border-text hover:bg-surface-muted data-[state=open]:border-text",
);

/** The button of a menu: what is chosen, or the name of the filter; both to a screen reader. */
function ControlText({ label, chosen }: { label: string; chosen: string | null }) {
  return (
    <>
      {chosen && (
        <>
          <span className="sr-only">{label}:</span>{" "}
        </>
      )}
      <span className={cn("truncate", chosen && "font-semibold")}>{chosen ?? label}</span>
      <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-text-muted" />
    </>
  );
}

/** One choice from a list, for example the category or the level. */
export function FilterMenu<T extends string>({
  label,
  any,
  options,
  value,
  onChange,
}: {
  label: string;
  /** The row that takes the filter away. */
  any: string;
  options: readonly { value: T; label: string }[];
  value: T | null;
  onChange: (value: T | null) => void;
}) {
  const chosen = options.find((option) => option.value === value)?.label ?? null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className={CONTROL}>
        <ControlText label={label} chosen={chosen} />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="max-h-[min(26rem,var(--radix-dropdown-menu-content-available-height))] overflow-y-auto"
      >
        <DropdownMenuRadioGroup
          aria-label={label}
          value={value ?? ""}
          onValueChange={(next) =>
            onChange(options.find((option) => option.value === next)?.value ?? null)
          }
        >
          <DropdownMenuRadioItem value="">{any}</DropdownMenuRadioItem>
          {options.map((option) => (
            <DropdownMenuRadioItem key={option.value} value={option.value}>
              {option.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** "Today", "Next 7 days", "Sat 19 Dec" or a range. */
export function useDaysName(): (from: Day | null, to: Day | null) => string | null {
  const { t, i18n } = useAppTranslation();
  const locale = matchLocale([i18n.language]);
  return (from, to) => {
    if (!from || !to) return null;
    const preset = presetOf(from, to, new Date());
    if (preset && preset !== "any") return t(`explore:when.${preset}`);
    const first = formatDay(dayStart(from), locale);
    return from === to ? first : `${first} – ${formatDay(dayStart(to), locale)}`;
  };
}

/** The date: a few common answers, or one day from the calendar. */
export function DateMenu({
  from,
  to,
  onChange,
}: {
  from: Day | null;
  to: Day | null;
  onChange: (days: { from: Day | null; to: Day | null }) => void;
}) {
  const { t } = useAppTranslation();
  const [open, setOpen] = useState(false);
  const dayId = useId();
  const label = t("explore:date.label");
  const now = new Date();
  const preset = presetOf(from, to, now);
  const oneDay = preset === null && from === to ? from : null;
  const chosen = useDaysName()(from, to);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger className={CONTROL}>
        <ControlText label={label} chosen={chosen} />
      </PopoverTrigger>
      <PopoverContent align="start" aria-label={label} className="flex flex-col gap-4">
        <Choices
          label={label}
          hideLabel
          options={DATE_PRESETS.map((value) => ({
            value,
            label: value === "any" ? t("explore:date.any") : t(`explore:when.${value}`),
          }))}
          value={preset}
          onChange={(value) => {
            const days = presetDays(value, new Date());
            onChange({ from: days?.from ?? null, to: days?.to ?? null });
            setOpen(false);
          }}
        />
        <div className="flex flex-col gap-2">
          <label htmlFor={dayId} className="text-label">
            {t("explore:date.pick")}
          </label>
          <Input
            id={dayId}
            type="date"
            min={today(now)}
            defaultValue={oneDay ?? ""}
            onChange={(event) => {
              const day = parseDay(event.target.value);
              // Half-typed years ("0002") are real days too: only days from today on are asked for.
              if (day && day >= today(new Date())) onChange({ from: day, to: day });
            }}
          />
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** A labelled row of choices, exactly one of them pressed. */
function Choices<T extends string | number>({
  label,
  hideLabel = false,
  options,
  value,
  onChange,
}: {
  label: string;
  hideLabel?: boolean;
  options: readonly { value: T; label: string }[];
  value: T | null;
  onChange: (value: T) => void;
}) {
  const id = useId();
  return (
    <div role="group" aria-labelledby={id} className="flex flex-wrap gap-2">
      <span id={id} className={hideLabel ? "sr-only" : "basis-full text-label font-semibold"}>
        {label}
      </span>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
          className={cn(
            PILL,
            FOCUS,
            option.value === value
              ? "border-text bg-text text-surface"
              : "border-input bg-surface text-text hover:border-text hover:bg-surface-muted",
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** The filters the Filters button counts; the others have their own control. */
const IN_SHEET: readonly FilterKey[] = ["weekend", "time", "price", "seats"];
const SHEET = ["open", "filters"] as const;

/** Weekend, time of day, price, seats left and sort: a bottom sheet, a dialog from 768 px. */
export function MoreFilters({
  filters,
  sort,
  onChange,
  onSort,
  result,
  buttonRef,
}: {
  filters: ExploreFilters;
  sort: Sort;
  onChange: (change: Partial<ExploreFilters>) => void;
  onSort: (sort: Sort) => void;
  /** The closing button's text, with the count of what is chosen now. */
  result: string;
  buttonRef: Ref<HTMLButtonElement>;
}) {
  const { t } = useAppTranslation();
  const weekendId = useId();
  const sheet = useOverlay({ param: SHEET, keepSearch: true });
  const count = chosenFilters(filters).filter((key) => IN_SHEET.includes(key)).length;
  const upTo = (max: number) => t("explore:price.upTo", { price: formatPrice(max, "MYR") });
  return (
    <Sheet open={sheet.open} onOpenChange={sheet.onOpenChange}>
      <SheetTrigger asChild>
        <button ref={buttonRef} type="button" className={CONTROL}>
          <SlidersHorizontal aria-hidden="true" className="size-4 shrink-0" />
          {t("explore:filters.open")}
          {count > 0 && (
            <>
              <span
                aria-hidden="true"
                className="inline-flex size-5 items-center justify-center rounded-full bg-text text-count text-surface tabular-nums"
              >
                {count}
              </span>{" "}
              <span className="sr-only">{t("explore:filters.selected", { count })}</span>
            </>
          )}
        </button>
      </SheetTrigger>
      <SheetContent
        side="bottom"
        closeLabel={t("common:close")}
        aria-describedby={undefined}
        className="overflow-hidden md:inset-auto md:top-1/2 md:left-1/2 md:max-h-[85dvh] md:w-full md:max-w-lg md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-xl md:pb-6 md:data-[state=closed]:animate-zoom-out md:data-[state=open]:animate-zoom-in"
      >
        <SheetTitle>{t("explore:filters.title")}</SheetTitle>
        {/* Only the choices scroll, so the count stays in view below them. */}
        <div className="-mx-2 flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-2 py-1">
          <div className="flex items-center justify-between gap-4">
            <span id={weekendId} className="text-label font-semibold">
              {t("explore:when.weekend")}
            </span>
            <Switch
              aria-labelledby={weekendId}
              checked={filters.weekend}
              onCheckedChange={(weekend) => onChange({ weekend })}
            />
          </div>
          <Choices
            label={t("explore:time.label")}
            options={[
              { value: "any", label: t("explore:time.any") },
              ...TIMES.map((value) => ({ value, label: t(`explore:time.${value}`) })),
            ]}
            value={filters.time ?? "any"}
            onChange={(value) => onChange({ time: TIMES.find((time) => time === value) ?? null })}
          />
          <Choices
            label={t("explore:price.label")}
            options={[
              { value: "any", label: t("explore:price.any") },
              { value: "free", label: t("explore:price.free") },
              ...PRICE_LIMITS.map((max) => ({ value: String(max), label: upTo(max) })),
            ]}
            value={filters.price ?? (filters.max === null ? "any" : String(filters.max))}
            onChange={(value) =>
              onChange({
                price: value === "free" ? "free" : null,
                max: PRICE_LIMITS.find((max) => String(max) === value) ?? null,
              })
            }
          />
          <Choices
            label={t("explore:seats.label")}
            options={[
              { value: 0, label: t("explore:seats.any") },
              ...SEATS_LEFT.map((seats) => ({
                value: seats,
                label: t("explore:seats.atLeast", { count: seats }),
              })),
            ]}
            value={filters.seats ?? 0}
            onChange={(value) => onChange({ seats: value || null })}
          />
          <Choices
            label={t("explore:sort.label")}
            options={SORTS.map((value) => ({ value, label: t(`explore:sort.${value}`) }))}
            value={sort}
            onChange={onSort}
          />
        </div>
        <Button onClick={sheet.close}>{result}</Button>
      </SheetContent>
    </Sheet>
  );
}

/** What each filter in use is called, on its pill and in the advice of an empty result. */
export function useFilterNames(
  filters: ExploreFilters,
  category: string | null,
): Record<FilterKey, string> {
  const { t } = useAppTranslation();
  const days = useDaysName()(filters.from, filters.to);
  const { level, time, price, max, seats } = filters;
  return {
    cat: category ?? "",
    days: days ?? "",
    level: level ? t(`common:levels.${level}`) : "",
    weekend: t("explore:when.weekend"),
    time: time ? t(`explore:time.${time}`) : "",
    price: price
      ? t(`explore:price.${price}`)
      : max === null
        ? ""
        : t("explore:price.upTo", { price: formatPrice(max, "MYR") }),
    seats: seats === null ? "" : t("explore:seats.pill", { count: seats }),
  };
}

/** The filters in use. Removing one moves the focus to the next, and after the last to `after`. */
export function ChosenFilters({
  chosen,
  names,
  onRemove,
  onClear,
  after,
}: {
  chosen: readonly FilterKey[];
  names: Record<FilterKey, string>;
  onRemove: (key: FilterKey) => void;
  onClear: () => void;
  after: () => void;
}): ReactNode {
  const { t } = useAppTranslation();
  const list = useRef<HTMLUListElement>(null);
  const removed = useRef<number>(null);
  const count = chosen.length;
  useEffect(() => {
    const index = removed.current;
    if (index === null) return;
    removed.current = null;
    const pills = list.current?.querySelectorAll<HTMLElement>("button[data-pill]") ?? [];
    if (pills.length === 0) after();
    else pills[Math.min(index, pills.length - 1)]?.focus();
  }, [after, count]);
  if (count === 0) return null;
  return (
    <ul ref={list} aria-label={t("explore:chosen.label")} className="flex flex-wrap gap-2">
      {chosen.map((key, index) => (
        <li key={key} className="max-w-full">
          <button
            type="button"
            data-pill
            aria-label={t("explore:chosen.remove", { name: names[key] })}
            onClick={() => {
              removed.current = index;
              onRemove(key);
            }}
            className={cn(
              PILL,
              FOCUS,
              "border-transparent bg-surface-muted pr-3 text-text hover:border-text",
            )}
          >
            <span className="truncate">{names[key]}</span>
            <X aria-hidden="true" className="size-4 shrink-0" />
          </button>
        </li>
      ))}
      {count > 1 && (
        <li>
          <button
            type="button"
            onClick={() => {
              removed.current = 0;
              onClear();
            }}
            className={cn(
              PILL,
              FOCUS,
              "border-transparent font-semibold text-text underline-offset-4 hover:underline",
            )}
          >
            {t("explore:chosen.clear")}
          </button>
        </li>
      )}
    </ul>
  );
}
