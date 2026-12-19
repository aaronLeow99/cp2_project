import { categorySelectionSchema, MAX_CATEGORY_PINS } from "../../../lib/schemas";
import { ArrowDown, ArrowUp } from "lucide-react";
import { createElement, useId, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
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
import { notify } from "../../../components/ui/toast";
import { cn } from "../../../lib/cn";
import { useAppTranslation } from "../../../lib/i18n";
import { isCategoryCode, type Category, type CategorySelection } from "../api";

/** `ids` with the item at `index` swapped with its neighbour in `step` (-1 up, 1 down). */
export function movePin(ids: readonly string[], index: number, step: -1 | 1): string[] {
  const target = index + step;
  if (target < 0 || target >= ids.length) return [...ids];
  const next = [...ids];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

export function PinsDialog({
  open,
  onOpenChange,
  categories,
  pinned,
  interests,
  onSave,
  returnFocus,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  categories: Category[];
  pinned: string[];
  interests: CategorySelection["interests"];
  onSave: (value: CategorySelection) => Promise<unknown>;
  /** Where focus goes on close: the dialog has no Radix trigger to return to. */
  returnFocus: () => void;
}) {
  const { t } = useAppTranslation();
  const [saving, setSaving] = useState(false);
  // A fresh form on each open, so a cancelled edit never comes back.
  const [wasOpen, setWasOpen] = useState(open);
  const [round, setRound] = useState(0);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setRound(round + 1);
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!saving) onOpenChange(next);
      }}
    >
      <DialogContent
        closeLabel={t("common:close")}
        className="flex max-h-[calc(100dvh-2rem)] flex-col overflow-hidden p-4 sm:p-6"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          returnFocus();
        }}
      >
        <PinsForm
          key={round}
          categories={categories}
          pinned={pinned}
          interests={interests}
          saving={saving}
          setSaving={setSaving}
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
  interests,
  saving,
  setSaving,
  onCancel,
  onSave,
}: {
  categories: Category[];
  pinned: string[];
  interests: CategorySelection["interests"];
  saving: boolean;
  setSaving: (saving: boolean) => void;
  onCancel: () => void;
  onSave: (value: CategorySelection) => Promise<unknown>;
}) {
  const { t, i18n } = useAppTranslation();
  const orderId = useId();
  const pickId = useId();
  const lastId = useId();
  const byId = new Map(categories.map((category) => [category.id, category]));
  const [legacy] = useState(() =>
    pinned.filter((id) => byId.has(id) && !interests.some((item) => item.category_id === id)),
  );
  const { control, setValue, handleSubmit } = useForm<CategorySelection>({
    defaultValues: {
      interests: interests.filter(({ category_id }) => byId.has(category_id)),
      pins: pinned.filter((id) => byId.has(id)),
    },
  });
  const [ids, selected] = useWatch({ control, name: ["pins", "interests"] });
  const levels = new Map(selected.map(({ category_id, self_skill }) => [category_id, self_skill]));
  const validPins = ids.filter((id) => levels.has(id));
  const [announcement, setAnnouncement] = useState("");
  const [failed, setFailed] = useState(false);
  const name = (category: Category) =>
    isCategoryCode(category.code) ? t(`categories:${category.code}`) : category.name;
  const full = ids.length >= MAX_CATEGORY_PINS;
  const hasLastPin = ids.length === 1 || validPins.length === 1;

  const toggle = (id: string) =>
    setValue("pins", ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id]);
  const setLevel = (id: string, level: number) =>
    setValue(
      "interests",
      levels.has(id)
        ? selected.map((item) => (item.category_id === id ? { ...item, self_skill: level } : item))
        : [...selected, { category_id: id, self_skill: level }],
    );
  const remove = (id: string) => {
    setValue(
      "interests",
      selected.filter(({ category_id }) => category_id !== id),
    );
    if (ids.includes(id)) toggle(id);
  };
  const save = handleSubmit(async ({ interests, pins }) => {
    const result = categorySelectionSchema.safeParse({
      interests,
      pins: pins.filter((id) => interests.some(({ category_id }) => category_id === id)),
    });
    if (!result.success || saving) return;
    setSaving(true);
    setFailed(false);
    try {
      await onSave(result.data);
      const dropped = legacy
        .filter((id) => !result.data.interests.some(({ category_id }) => category_id === id))
        .flatMap((id) => {
          const category = byId.get(id);
          return category ? [name(category)] : [];
        });
      if (dropped.length) {
        const names = new Intl.ListFormat(i18n.language).format(dropped);
        notify("success", t("explore:pins.unpinnedLegacy", { names }));
      }
      onCancel();
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  });
  const move = (index: number, step: -1 | 1) => {
    const target = index + step;
    if (target < 0 || target >= ids.length) return;
    const category = byId.get(ids[index]);
    setValue("pins", movePin(ids, index, step));
    if (category)
      setAnnouncement(
        t("explore:pins.moved", { name: name(category), position: target + 1, count: ids.length }),
      );
  };

  return (
    <form className="flex min-h-0 flex-col gap-4" onSubmit={save} aria-busy={saving}>
      <DialogHeader>
        <DialogTitle>{t("explore:pins.title")}</DialogTitle>
        <DialogDescription>{t("explore:pins.description")}</DialogDescription>
      </DialogHeader>

      <div className="flex min-h-0 flex-col gap-4 overflow-y-auto p-1">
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
                      disabled={saving}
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
                      disabled={saving}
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

        <fieldset disabled={saving} aria-describedby={pickId} className="flex flex-col gap-2">
          <legend className="mb-2 text-sm font-semibold">{t("explore:pins.pick")}</legend>
          <p id={pickId} className="text-sm text-text-muted">
            {full ? t("explore:pins.max") : t("explore:pins.hint")}
          </p>
          {hasLastPin && (
            <p id={lastId} className="text-sm text-text-muted">
              {t("explore:pins.last")}
            </p>
          )}
          {ids.some((id) => !levels.has(id)) && (
            <p className="rounded-lg border border-border bg-surface px-3 py-2 text-sm">
              {t("explore:pins.legacyHint")}
            </p>
          )}
          <div className="grid gap-2">
            {categories.map((category) => {
              const { id } = category;
              const label = name(category);
              const level = levels.get(id);
              const checked = ids.includes(id);
              const lastPin =
                checked && (ids.length === 1 || (level !== undefined && validPins.length === 1));
              const lastInterest = selected.length === 1;
              return (
                <div
                  key={id}
                  className="grid gap-2 rounded-lg border border-border bg-surface px-3 py-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2 text-sm font-semibold">
                      {createElement(categoryIcon(category.icon), {
                        "aria-hidden": true,
                        className: "size-5 shrink-0",
                      })}
                      <span>{label}</span>
                    </div>
                    <label className="flex min-h-11 shrink-0 items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        aria-label={t("explore:pins.pinName", { name: label })}
                        aria-describedby={lastPin ? lastId : pickId}
                        checked={checked}
                        disabled={lastPin || (!checked && (full || level === undefined))}
                        onChange={() => toggle(id)}
                        className="size-4 accent-primary"
                      />
                      {t("explore:pins.pin")}
                    </label>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2">
                    <select
                      aria-label={t("explore:pins.levelFor", { name: label })}
                      value={level ?? ""}
                      onChange={(event) => setLevel(id, Number(event.target.value))}
                      className="min-h-11 min-w-0 rounded-lg border border-border bg-surface px-2 text-sm text-text"
                    >
                      <option value="" disabled>
                        {t(checked ? "explore:pins.needsLevel" : "explore:pins.chooseLevel")}
                      </option>
                      {[1, 2, 3, 4, 5].map((value) => (
                        <option key={value} value={value}>
                          {t("explore:pins.level", { level: value })}
                        </option>
                      ))}
                    </select>
                    {level !== undefined && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label={t("explore:pins.removeName", { name: label })}
                        aria-describedby={lastPin ? lastId : undefined}
                        disabled={lastInterest || lastPin}
                        onClick={() => remove(id)}
                      >
                        {t("explore:pins.remove")}
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </fieldset>
      </div>
      {validPins.length === 0 && <p className="text-sm text-text-muted">{t("explore:pins.min")}</p>}
      {failed && (
        <p role="alert" className="text-sm text-danger">
          {t("errors:explore.pinsFailed")}
        </p>
      )}

      <DialogFooter className="flex-row justify-end">
        <Button type="button" variant="outline" disabled={saving} onClick={onCancel}>
          {t("explore:pins.cancel")}
        </Button>
        <Button type="submit" disabled={validPins.length === 0 || saving}>
          {t(saving ? "explore:pins.saving" : "explore:pins.save")}
        </Button>
      </DialogFooter>
    </form>
  );
}
