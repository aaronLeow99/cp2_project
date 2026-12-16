import { ArrowDown, ArrowUp } from "lucide-react";
import { createElement, useId, useState } from "react";
import { categoryIcon } from "../../../components/common/category-visual";
import { Button } from "../../../components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../../../components/ui/dialog";
import { cn } from "../../../lib/cn";
import { useAppTranslation } from "../../../lib/i18n";
import { isCategoryCode, type Category } from "../api";

/** The API's rule for pins (PUT /users/me/category-prefs): 1 to 3, no duplicates. */
const MAX_PINS = 3;

/** `ids` with the item at `index` swapped with its neighbour in `step` (-1 up, 1 down). */
export function movePin(ids: readonly string[], index: number, step: -1 | 1): string[] {
  const target = index + step;
  if (target < 0 || target >= ids.length) return [...ids];
  const next = [...ids];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

/**
 * The `+` dialog on Explore (T-W2.04): pick 1 to 3 active categories and order them with Move up
 * and Move down (plain buttons, no drag library). Nothing is saved until Save; Cancel, Esc and the
 * close button discard. The parent saves and owns the optimistic update.
 */
export function PinsDialog({
  open,
  onOpenChange,
  categories,
  pinned,
  onSave,
  returnFocus,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  categories: Category[];
  pinned: string[];
  onSave: (ids: string[]) => void;
  /** Where focus goes on close: the dialog has no Radix trigger to return to. */
  returnFocus: () => void;
}) {
  const { t } = useAppTranslation();
  // A fresh form on each open, so a cancelled edit never comes back.
  const [wasOpen, setWasOpen] = useState(open);
  const [round, setRound] = useState(0);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setRound(round + 1);
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        closeLabel={t("common:close")}
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          returnFocus();
        }}
      >
        <PinsForm
          key={round}
          categories={categories}
          pinned={pinned}
          onCancel={() => onOpenChange(false)}
          onSave={onSave}
        />
      </DialogContent>
    </Dialog>
  );
}

function PinsForm({
  categories,
  pinned,
  onCancel,
  onSave,
}: {
  categories: Category[];
  pinned: string[];
  onCancel: () => void;
  onSave: (ids: string[]) => void;
}) {
  const { t } = useAppTranslation();
  const orderId = useId();
  const pickId = useId();
  const byId = new Map(categories.map((category) => [category.id, category]));
  // Pins of a category that is no longer active are dropped; the API keeps only what is sent.
  const [ids, setIds] = useState(() => pinned.filter((id) => byId.has(id)));
  const [announcement, setAnnouncement] = useState("");
  const name = (category: Category) =>
    isCategoryCode(category.code) ? t(`categories:${category.code}`) : category.name;
  const full = ids.length >= MAX_PINS;

  const toggle = (id: string) =>
    setIds((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  const move = (index: number, step: -1 | 1) => {
    const target = index + step;
    if (target < 0 || target >= ids.length) return;
    const category = byId.get(ids[index]);
    setIds(movePin(ids, index, step));
    if (category)
      setAnnouncement(
        t("explore:pins.moved", { name: name(category), position: target + 1, count: ids.length }),
      );
  };

  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        if (ids.length > 0) onSave(ids);
      }}
    >
      <DialogHeader>
        <DialogTitle>{t("explore:pins.title")}</DialogTitle>
        <DialogDescription>{t("explore:pins.description")}</DialogDescription>
      </DialogHeader>

      <section aria-labelledby={orderId} className="flex flex-col gap-2">
        <h3 id={orderId} className="text-sm font-semibold">
          {t("explore:pins.order")}
        </h3>
        {ids.length === 0 ? (
          <p className="text-sm text-text-muted">{t("explore:pins.min")}</p>
        ) : (
          <ol className="flex flex-col gap-2">
            {ids.map((id, index) => {
              const category = byId.get(id);
              if (!category) return null;
              const label = name(category);
              const first = index === 0;
              const last = index === ids.length - 1;
              return (
                <li
                  key={id}
                  className="flex items-center gap-3 rounded-lg border border-border bg-surface py-1 pr-1 pl-3"
                >
                  <span className="w-5 text-sm font-semibold text-text-muted tabular-nums">
                    {index + 1}
                  </span>
                  {createElement(categoryIcon(category.icon), {
                    "aria-hidden": true,
                    className: "size-5 shrink-0",
                  })}
                  <span className="min-w-0 flex-1 truncate text-sm font-medium">{label}</span>
                  {/* aria-disabled, not disabled: focus stays on the button at either end. */}
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={t("explore:pins.up", { name: label })}
                    aria-disabled={first}
                    onClick={() => move(index, -1)}
                    className={cn(first && "opacity-40")}
                  >
                    <ArrowUp aria-hidden="true" className="size-5" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={t("explore:pins.down", { name: label })}
                    aria-disabled={last}
                    onClick={() => move(index, 1)}
                    className={cn(last && "opacity-40")}
                  >
                    <ArrowDown aria-hidden="true" className="size-5" />
                  </Button>
                </li>
              );
            })}
          </ol>
        )}
        <p role="status" className="sr-only">
          {announcement}
        </p>
      </section>

      <fieldset aria-describedby={pickId} className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-semibold">{t("explore:pins.pick")}</legend>
        <p id={pickId} className="text-sm text-text-muted">
          {full ? t("explore:pins.max") : t("explore:pins.hint")}
        </p>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {categories.map((category) => {
            const checked = ids.includes(category.id);
            return (
              <label
                key={category.id}
                className={cn(
                  "flex min-h-11 items-center gap-3 rounded-lg border border-border bg-surface px-3 text-sm font-medium has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring",
                  !checked && full ? "text-text-muted" : "cursor-pointer",
                )}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={!checked && full}
                  onChange={() => toggle(category.id)}
                  className="size-4 accent-primary"
                />
                {createElement(categoryIcon(category.icon), {
                  "aria-hidden": true,
                  className: "size-5 shrink-0",
                })}
                <span className="min-w-0 truncate">{name(category)}</span>
              </label>
            );
          })}
        </div>
      </fieldset>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel}>
          {t("explore:pins.cancel")}
        </Button>
        <Button type="submit" disabled={ids.length === 0}>
          {t("explore:pins.save")}
        </Button>
      </DialogFooter>
    </form>
  );
}
