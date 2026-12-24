// Edit an activity (A1.04), after the web's ActivityEditor, in the Create form's three steps. It sends
// only what changed, with the version it was read at. When the activity changed meanwhile, the host
// reviews the latest version first; their own unsaved changes stay.
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { router } from "expo-router";
import { useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { View } from "react-native";

import { useTheme } from "../../l0-foundations";
import { Button, Loading } from "../../l1-controls";
import { ErrorState, Notice } from "../../l2-compositions";
import { errorKey } from "../../lib/errors";
import { useAppTranslation } from "../../lib/i18n";
import type { Activity } from "../../lib/models";
import { createSchema, type CreateValues } from "../../lib/schemas";
import { notify } from "../../lib/toast-store";
import { ActivityFields } from "../create/ActivityFields";
import { createRequests } from "../create/api";
import { toInstant, venueBody } from "../create/publish";
import { StepFrame } from "../create/StepFrame";
import { firstStepWithError, type Step } from "../create/steps";
import { useRecheck } from "../create/use-recheck";
import { useCategories, useRegions } from "../onboarding/mobile";
import { ManagementError, saveActivity, useRefreshManaged } from "./api";
import { activityPatch, allowedVisibilities, valuesFor } from "./patch";

const isStale = (cause: unknown) => cause instanceof ManagementError && cause.code === "STALE_ACTIVITY_VERSION";

export function EditForm({ activity }: { activity: Activity }) {
  const { t } = useAppTranslation();
  const { space } = useTheme();
  const [base, setBase] = useState(activity);
  const [step, setStep] = useState<Step>(0);
  const categories = useCategories();
  const regions = useRegions();
  const refresh = useRefreshManaged(activity.id);
  const resolver = useMemo(() => zodResolver(createSchema(() => new Date(), toInstant, valuesFor(base))), [base]);
  const form = useForm<CreateValues>({ defaultValues: valuesFor(base), resolver });
  useRecheck(form);
  const dirty = form.formState.isDirty;
  // Reading dirtyFields subscribes to it, so `reset` below can keep the host's own changes.
  void form.formState.dirtyFields;

  const save = useMutation({
    mutationFn: async (values: CreateValues) => {
      const venueId = values.venue_id || (await createRequests.createVenue(venueBody(values))).id;
      const patch = activityPatch(base, values, venueId);
      if (patch) await saveActivity(activity.id, patch);
    },
    onSuccess: () => {
      notify("success", t("activity:manage.saved"));
      if (router.canGoBack()) router.back();
      else router.replace("/home");
    },
    onSettled: () => refresh(),
  });
  const stale = activity.version > base.version || isStale(save.error);
  const reconcile = () => {
    if (activity.version <= base.version) {
      void refresh();
      return;
    }
    setBase(activity);
    form.reset(valuesFor(activity), { keepDirtyValues: true });
    save.reset();
  };
  const failed = categories.isError ? categories : regions.isError ? regions : null;

  return (
    <StepFrame
      title={t("activity:manage.edit")}
      onClose={() => (router.canGoBack() ? router.back() : router.replace("/home"))}
      step={step}
      onStep={setStep}
      notice={
        <View style={{ gap: space.md }}>
          {stale && (
            <>
              <Notice message={t("activity:manage.stale")} />
              <Button variant="outline" label={t("activity:manage.reconcile")} onPress={reconcile} />
            </>
          )}
          {save.isError && !stale && <Notice tone="error" message={t(errorKey(save.error, "activity:manage.failed"))} />}
          {failed && <ErrorState message={t("activity:manage.failed")} retryLabel={t("common:retry")} busy={failed.isFetching} onRetry={() => void failed.refetch()} />}
          {(categories.isPending || regions.isPending) && <Loading label={t("common:loading")} />}
        </View>
      }
      footer={
        <Button
          variant="primary"
          label={t("activity:manage.save")}
          disabled={!dirty || stale}
          pending={save.isPending}
          onPress={() => void form.handleSubmit((values) => save.mutate(values), (errors) => setStep(firstStepWithError(errors) ?? step))()}
        />
      }
    >
      <ActivityFields
        form={form}
        step={step}
        categories={categories.data ?? []}
        regions={regions.data ?? []}
        locked={save.isPending}
        editing={{ categoryLocked: activity.status === "published", visibilities: allowedVisibilities(activity) }}
      />
    </StepFrame>
  );
}
