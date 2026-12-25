import { MapPin, Plus } from "lucide-react";
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useWatch, type UseFormReturn } from "react-hook-form";
import { FieldError } from "../../../components/ui/field-error";
import { Input } from "../../../components/ui/input";
import { Label } from "../../../components/ui/label";
import { cn } from "../../../lib/cn";
import { useAppTranslation } from "../../../lib/i18n";
import type { CreateValues } from "../../../lib/schemas";
import type { Region } from "../../onboarding/api";
import type { Venue } from "../api";
import { placeLine } from "../publish";

type Suggestion =
  { kind: "venue"; venue: Venue } | { kind: "area"; area: Region } | { kind: "new"; name: string };

const MOST = 5;

/** What the typed text finds: saved venues first, then areas, then the text itself as a new place. */
export function placeSuggestions(
  text: string,
  venues: readonly Venue[],
  regions: readonly Region[],
): Suggestion[] {
  const query = text.trim().toLowerCase();
  const has = (value: string) => value.toLowerCase().includes(query);
  const byName = venues.filter((venue) => has(venue.name));
  const byAddress = venues.filter((venue) => !has(venue.name) && has(venue.address));
  const found: Suggestion[] = [...byName, ...byAddress]
    .slice(0, MOST)
    .map((venue) => ({ kind: "venue", venue }));
  if (!query) return found;
  if (query.length > 1) {
    for (const area of regions.filter((item) => item.level === "area" && has(item.name)))
      if (found.length < MOST * 2) found.push({ kind: "area", area });
  }
  if (!venues.some((venue) => venue.name.toLowerCase() === query))
    found.push({ kind: "new", name: text.trim() });
  return found;
}

/** Puts a saved venue in the form: its own name, area and address. */
export function pickVenue(form: UseFormReturn<CreateValues>, venue: Venue) {
  const options = { shouldDirty: true, shouldValidate: form.formState.isSubmitted } as const;
  form.setValue("venue", venue.name, options);
  form.setValue("venue_id", venue.id, options);
  form.setValue("area_id", venue.area_id, options);
  form.setValue("address", venue.address, options);
}

/**
 * One search box for the place (T-W3.01, D-40). It finds the venues this person can already use
 * and the areas; anything else typed is the name of a new place. `children` are the area and the
 * address, which only a new place needs.
 */
export function PlaceField({
  form,
  regions,
  venues,
  children,
}: {
  form: UseFormReturn<CreateValues>;
  regions: Region[];
  venues: Venue[];
  children: ReactNode;
}) {
  const { t } = useAppTranslation();
  const { register, setValue, getValues, control } = form;
  const [name, venueId, areaId, address] = useWatch({
    control,
    name: ["venue", "venue_id", "area_id", "address"],
  });
  const list = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  /**
   * The address that came with a saved venue: it leaves again with that venue. It follows the form,
   * so a venue from a draft, an activity or a reset counts as much as one picked here.
   */
  const filled = useRef("");
  useEffect(() => {
    if (venueId) filled.current = address;
  }, [venueId, address]);
  const suggestions = placeSuggestions(name, venues, regions);
  const shown = open && suggestions.length > 0;
  const popup = useRef<HTMLDivElement>(null);
  // On a phone the list would open behind the bottom bar: bring all of it into view,
  // also when typing makes it longer.
  useEffect(() => {
    if (shown) popup.current?.scrollIntoView?.({ block: "nearest" });
  }, [shown, suggestions.length]);
  const error = form.formState.errors.venue?.message;
  const areaName = regions.find((region) => region.id === areaId)?.name;
  const dirty = { shouldDirty: true, shouldValidate: form.formState.isSubmitted } as const;

  function typed(text: string) {
    setActive(-1);
    setOpen(true);
    const match = venues.find((venue) => venue.name.toLowerCase() === text.trim().toLowerCase());
    if (match) {
      setValue("venue_id", match.id, dirty);
      setValue("area_id", match.area_id, dirty);
      setValue("address", match.address, dirty);
      return;
    }
    setValue("venue_id", "", dirty);
    if (filled.current && getValues("address") === filled.current) setValue("address", "", dirty);
    filled.current = "";
  }
  function choose(item: Suggestion) {
    setActive(-1);
    if (item.kind === "venue") pickVenue(form, item.venue);
    if (item.kind === "new") typed(item.name);
    if (item.kind === "area") {
      // The box is free again for a venue; the list now holds the venues of this area.
      setValue("venue", "", { shouldDirty: true });
      typed("");
      setValue("area_id", item.area.id, dirty);
      return;
    }
    setOpen(false);
  }
  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (!suggestions.length) return;
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setOpen(true);
      setActive((index) =>
        shown
          ? (index + step + suggestions.length) % suggestions.length
          : step > 0
            ? 0
            : suggestions.length - 1,
      );
    } else if (event.key === "Enter" && shown) {
      // Enter picks a suggestion or closes the list; it never sends the form from here.
      event.preventDefault();
      const item = suggestions[active];
      if (item) choose(item);
      else setOpen(false);
    } else if (event.key === "Escape" && shown) {
      event.preventDefault();
      setOpen(false);
      setActive(-1);
    }
  }

  const field = register("venue");
  const saved = Boolean(venueId);
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <div className="flex min-w-0 flex-col gap-2">
        <Label htmlFor="create-venue">{t("activity:create.place")}</Label>
        <div className="relative">
          <Input
            id="create-venue"
            role="combobox"
            aria-expanded={shown}
            aria-controls={shown ? list : undefined}
            aria-autocomplete="list"
            aria-activedescendant={shown && active >= 0 ? `${list}-${active}` : undefined}
            aria-invalid={error ? true : undefined}
            aria-describedby={cn("create-venue-hint", error && "create-venue-error")}
            autoComplete="off"
            required
            placeholder={t("activity:create.placeSearch")}
            {...field}
            onChange={(event) => {
              void field.onChange(event);
              typed(event.target.value);
            }}
            onFocus={() => setOpen(true)}
            onClick={() => setOpen(true)}
            onKeyDown={onKeyDown}
            onBlur={(event) => {
              setOpen(false);
              setActive(-1);
              void field.onBlur(event);
            }}
          />
          {shown && (
            <div
              ref={popup}
              id={list}
              role="listbox"
              tabIndex={-1}
              aria-label={t("activity:create.places")}
              // The box keeps the focus while someone presses in the list.
              onMouseDown={(event) => event.preventDefault()}
              className="absolute inset-x-0 top-full z-20 mt-1 max-h-72 scroll-mb-24 md:scroll-mb-4 animate-pop-in overflow-y-auto rounded-lg border border-border bg-surface p-1 shadow-overlay"
            >
              {suggestions.map((item, index) => {
                const [title, detail] =
                  item.kind === "venue"
                    ? [item.venue.name, item.venue.address]
                    : item.kind === "area"
                      ? [item.area.name, t("activity:create.area")]
                      : [t("activity:create.newPlace", { name: item.name }), ""];
                const Icon = item.kind === "new" ? Plus : MapPin;
                return (
                  // The keyboard moves through the list from the box (aria-activedescendant).
                  <button
                    key={`${item.kind}-${index}`}
                    id={`${list}-${index}`}
                    type="button"
                    role="option"
                    tabIndex={-1}
                    aria-selected={index === active}
                    onClick={() => choose(item)}
                    className={cn(
                      "flex min-h-11 w-full items-center gap-3 rounded-md px-3 py-1.5 text-left text-body hover:bg-surface-muted",
                      index === active &&
                        "bg-surface-muted outline-2 -outline-offset-2 outline-ring",
                    )}
                  >
                    <Icon aria-hidden="true" className="size-4 shrink-0 text-text-muted" />
                    <span className="flex min-w-0 flex-col">
                      <span className="wrap-anywhere">{title}</span>
                      {detail && (
                        <span className="text-small wrap-anywhere text-text-muted">{detail}</span>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
        <p id="create-venue-hint" className="text-body text-text-muted">
          {saved ? placeLine("", address, areaName ?? "") : t("activity:create.placeHint")}
        </p>
        <FieldError id="create-venue-error" message={error} />
      </div>
      {!saved && (name.trim() || areaId || address) && children}
    </div>
  );
}
