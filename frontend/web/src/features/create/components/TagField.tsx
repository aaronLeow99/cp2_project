import { matchLocale } from "@gatherx/i18n/metadata";
import { useId } from "react";
import { useWatch, type UseFormReturn } from "react-hook-form";
import { SkeletonRows, Waiting } from "../../../components/common/Waiting";
import { Button } from "../../../components/ui/button";
import { Disclosure } from "../../../components/ui/disclosure";
import { errorKey } from "../../../lib/errors";
import { useAppTranslation } from "../../../lib/i18n";
import { CREATE_LIMITS, type ActivityFormValues } from "../../../lib/schemas";
import { isCategoryCode, useTagCatalogue, type Category, type Tag } from "../../activities/api";

const MOST = CREATE_LIMITS.tags;

/** One group of tags. Each is a checkbox that looks like a pill. */
function TagGroup({
  legend,
  tags,
  chosen,
  onChange,
}: {
  legend: string;
  tags: readonly Tag[];
  chosen: readonly string[];
  onChange: (codes: string[]) => void;
}) {
  const { i18n } = useAppTranslation();
  const locale = matchLocale([i18n.language]);
  if (!tags.length) return null;
  return (
    <fieldset className="min-w-0">
      <legend className="mb-2 text-label">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {tags.map(({ code, labels }) => {
          const on = chosen.includes(code);
          return (
            <label
              key={code}
              className="relative inline-flex min-h-11 max-w-full items-center justify-center rounded-full border border-input bg-surface px-4 text-center text-label text-text transition-colors hover:border-text hover:bg-surface-muted has-checked:border-text has-checked:bg-text has-checked:text-surface has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring has-disabled:opacity-50 md:min-h-10"
            >
              {/* The input covers the pill, so a click, a tap and a test all reach the real control. */}
              <input
                type="checkbox"
                checked={on}
                disabled={!on && chosen.length >= MOST}
                onChange={() =>
                  onChange(on ? chosen.filter((one) => one !== code) : [...chosen, code])
                }
                className="absolute inset-0 size-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
              />
              {labels[locale]}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

/**
 * Up to five tags from the catalogue, folded away: those of the chosen category, then the ones for
 * any activity. They help people find it (ADR 0026, amended 2026-12-24).
 */
export function TagField({
  form,
  category,
  locked,
  open,
  onOpenChange,
}: {
  form: UseFormReturn<ActivityFormValues>;
  category: Category | undefined;
  locked: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useAppTranslation();
  const hint = useId();
  const chosen = useWatch({ control: form.control, name: "tags" });
  const catalogue = useTagCatalogue(open || chosen.length > 0);
  const offered = catalogue.data?.filter(
    (tag) => category && tag.categories.includes(category.code),
  );
  const change = (codes: string[]) => form.setValue("tags", codes, { shouldDirty: true });

  let body = <p className="text-body text-text-muted">{t("activity:create.tagsCategory")}</p>;
  if (category && catalogue.isError)
    body = (
      <div className="flex flex-wrap items-center gap-3">
        <p role="alert" className="text-body text-danger">
          {t(errorKey(catalogue.error, "activity:create.tagsFailed"))}
        </p>
        <Button type="button" variant="outline" onClick={() => void catalogue.refetch()}>
          {t("common:retry")}
        </Button>
      </div>
    );
  else if (category && !offered)
    body = (
      <Waiting>
        <SkeletonRows count={2} className="h-11 rounded-full" />
      </Waiting>
    );
  else if (category && offered)
    body = (
      <fieldset disabled={locked} aria-describedby={hint} className="flex min-w-0 flex-col gap-5">
        <legend className="sr-only">{t("activity:create.addTags")}</legend>
        <p id={hint} className="text-body text-text-muted">
          {t("activity:create.tagsHint", { max: MOST })}{" "}
          <span role="status">
            {t("activity:create.tagsCount", { chosen: chosen.length, max: MOST })}
          </span>
        </p>
        <TagGroup
          legend={isCategoryCode(category.code) ? t(`categories:${category.code}`) : category.name}
          tags={offered.filter((tag) => tag.categories.length === 1)}
          chosen={chosen}
          onChange={change}
        />
        <TagGroup
          legend={t("activity:create.tagsAny")}
          tags={offered.filter((tag) => tag.categories.length > 1)}
          chosen={chosen}
          onChange={change}
        />
      </fieldset>
    );
  return (
    <Disclosure
      title={
        chosen.length
          ? `${t("activity:create.addTags")} (${chosen.length})`
          : t("activity:create.addTags")
      }
      open={open}
      onOpenChange={onOpenChange}
    >
      {body}
    </Disclosure>
  );
}
