// Up to five tags from the catalogue, folded away, after the web's TagField: those of the chosen
// category, then the ones for any activity. They help people find it (ADR 0026, amended 2026-12-24).
import { isCategoryCode } from "@gatherx/i18n/metadata";
import { useState } from "react";
import { useWatch, type UseFormReturn } from "react-hook-form";
import { View } from "react-native";

import { useTheme } from "../../l0-foundations";
import { AppText, Button, Loading, Row } from "../../l1-controls";
import { Chip, Disclosure, Notice } from "../../l2-compositions";
import { errorKey } from "../../lib/errors";
import { useAppTranslation, useLocale } from "../../lib/i18n";
import { CREATE_LIMITS, type ActivityFormValues } from "../../lib/schemas";
import type { Category } from "../onboarding/api";
import { useTagCatalogue, type Tag } from "./api";

const MOST = CREATE_LIMITS.tags;

type Props = { form: UseFormReturn<ActivityFormValues>; category: Category | undefined; locked: boolean };

export function TagField({ form, category, locked }: Props) {
  const { t } = useAppTranslation();
  const { space } = useTheme();
  const [open, setOpen] = useState(false);
  const chosen = useWatch({ control: form.control, name: "tags" });
  const catalogue = useTagCatalogue(open || chosen.length > 0);
  const offered = catalogue.data?.filter((tag) => category && tag.categories.includes(category.code)) ?? [];
  const group = (label: string, tags: readonly Tag[]) => <TagGroup label={label} tags={tags} chosen={chosen} locked={locked} onChange={(codes) => form.setValue("tags", codes, { shouldDirty: true })} />;

  let body;
  if (!category) body = <AppText variant="muted">{t("activity:create.tagsCategory")}</AppText>;
  else if (catalogue.isError)
    body = (
      <View style={{ gap: space.md }}>
        <Notice tone="error" message={t(errorKey(catalogue.error, "activity:create.tagsFailed"))} />
        <Row>
          <Button variant="outline" label={t("common:retry")} pending={catalogue.isFetching} onPress={() => void catalogue.refetch()} />
        </Row>
      </View>
    );
  else if (catalogue.isPending) body = <Loading label={t("common:loading")} />;
  else
    body = (
      <>
        <View style={{ gap: space.xs }}>
          <AppText variant="muted">{t("activity:create.tagsHint", { max: MOST })}</AppText>
          <AppText variant="muted" accessibilityLiveRegion="polite">{t("activity:create.tagsCount", { chosen: chosen.length, max: MOST })}</AppText>
        </View>
        {group(isCategoryCode(category.code) ? t(`categories:${category.code}`) : category.name, offered.filter(({ categories }) => categories.length === 1))}
        {group(t("activity:create.tagsAny"), offered.filter(({ categories }) => categories.length > 1))}
      </>
    );
  return (
    <Disclosure title={chosen.length > 0 ? `${t("activity:create.addTags")} (${chosen.length})` : t("activity:create.addTags")} open={open} onOpenChange={setOpen}>
      {body}
    </Disclosure>
  );
}

type GroupProps = { label: string; tags: readonly Tag[]; chosen: readonly string[]; locked: boolean; onChange: (codes: string[]) => void };

function TagGroup({ label, tags, chosen, locked, onChange }: GroupProps) {
  const locale = useLocale();
  const { space } = useTheme();
  if (tags.length === 0) return null;
  return (
    <View style={{ gap: space.sm }}>
      <AppText variant="label">{label}</AppText>
      <Row>
        {tags.map(({ code, labels }) => {
          const on = chosen.includes(code);
          return (
            <Chip
              key={code}
              multiple
              label={labels[locale]}
              selected={on}
              disabled={locked || (!on && chosen.length >= MOST)}
              onPress={() => onChange(on ? chosen.filter((one) => one !== code) : [...chosen, code])}
            />
          );
        })}
      </Row>
    </View>
  );
}
