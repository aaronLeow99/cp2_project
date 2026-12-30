// Edit an activity (A1.04), after the web's ActivityEditor, in the Create form's three steps. It sends
// only what changed, with the version it was read at. When the activity changed meanwhile, the host
// reviews the latest version first; their own unsaved changes stay.
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { router } from "expo-router";
import { useMemo, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { View } from "react-native";

import { useTheme } from "../../l0-foundations";
import { Button, Loading } from "../../l1-controls";
import { ErrorState, Notice, Sheet } from "../../l2-compositions";
import { errorKey } from "../../lib/errors";
import { useAppTranslation } from "../../lib/i18n";
import type { Activity } from "../../lib/models";
import { webFormSchema, type WebFormValues } from "../../lib/schemas";
import { notify } from "../../lib/toast-store";
import { ActivityFields } from "../create/ActivityFields";
import { AddressConflict } from "../create/AddressConflict";
import { createRequests } from "../create/api";
import { valuesFor } from "../create/draft";
import { pickVenue } from "../create/places";
import { toInstant, venueBody, type SavedVenue } from "../create/publish";
import { StepFrame } from "../create/StepFrame";
import { firstStepWithError, type Step } from "../create/steps";
import { useRecheck } from "../create/use-recheck";
import { discoveryApi } from "../discovery/mobile";
import { useCategories, useRegions } from "../onboarding/mobile";
import { PhotoCard } from "../photo/PhotoCard";
import { usePhotoEditor } from "../photo/use-photo-editor";
import { ManagementError, saveActivity, useRefreshManaged } from "./api";
import { activityPatch, allowedVisibilities, asksLevelIn, baseOf, sendEdit } from "./patch";

const isStale = (cause: unknown) => cause instanceof ManagementError && cause.code === "STALE_ACTIVITY_VERSION";

export function EditForm({ activity }: { activity: Activity }) {
  const { t } = useAppTranslation();
  const { space } = useTheme();
  const [filled, setFilled] = useState(activity);
  const base = baseOf(filled, activity);
  const [step, setStep] = useState<Step>(0);
  /** The place whose saved address differs. It stays while the sheet leaves. */
  const [question, setQuestion] = useState<{ open: boolean; venue: SavedVenue | null }>({ open: false, venue: null });
  const closeQuestion = () => setQuestion((state) => ({ ...state, open: false }));
  const categories = useCategories();
  const regions = useRegions();
  const refresh = useRefreshManaged(activity.id);
  const resolver = useMemo(() => zodResolver(webFormSchema(() => new Date(), toInstant, valuesFor(base))), [base]);
  const form = useForm<WebFormValues>({ shouldFocusError: false, defaultValues: valuesFor(base), resolver });
  useRecheck(form);
  const categoryId = useWatch({ control: form.control, name: "category_id" });
  const asksLevel = asksLevelIn(base, categoryId, categories.data);
  /** In the first step, with the title. */
  const photoInView = step === 0;
  const photo = usePhotoEditor(activity, photoInView);
  const dirty = form.formState.isDirty;
  // Reading dirtyFields subscribes to it, so `reset` below can keep the host's own changes.
  void form.formState.dirtyFields;

  const save = useMutation({
    /** Returns the saved place whose address differs, or null once the edit is saved. */
    mutationFn: async (values: WebFormValues) => {
      let venueId = values.venue_id;
      if (!venueId) {
        const venue = await createRequests.createVenue(venueBody(values));
        if (venue.address_conflict) return venue;
        venueId = venue.id;
      }
      const send = async (from: Activity) => {
        const patch = activityPatch(from, values, venueId, asksLevel);
        if (patch) await saveActivity(activity.id, patch);
      };
      await sendEdit(base, send, { isStale, readLatest: () => discoveryApi.detail(activity.id) });
      return null;
    },
    onSuccess: (venue) => {
      if (venue) {
        setQuestion({ open: true, venue });
        return;
      }
      notify("success", t("activity:manage.saved"));
      if (router.canGoBack()) router.back();
      else router.replace("/home");
    },
    onSettled: () => refresh(),
  });
  // While it is saved, and once it is and the page closes, a newer version is this edit.
  const saving = save.isPending || (save.isSuccess && save.data === null);
  const stale = !saving && (activity.version > base.version || isStale(save.error));
  const reconcile = () => {
    if (activity.version <= filled.version) {
      void refresh();
      return;
    }
    setFilled(activity);
    form.reset(valuesFor(activity), { keepDirtyValues: true });
    save.reset();
  };
  const { venue: conflict } = question;
  const failed = categories.isError ? categories : regions.isError ? regions : null;

  return (
    <>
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
            disabled={!dirty || stale || photo.saving || photo.removing}
            pending={save.isPending}
            onPress={() => void form.handleSubmit((values) => save.mutate(values), (errors) => setStep(firstStepWithError(errors) ?? step))()}
          />
        }
      >
        {photoInView && (
          <PhotoCard activity={activity} icon={categories.data?.find(({ id }) => id === categoryId)?.icon} photo={photo} locked={save.isPending} />
        )}
        <ActivityFields
          form={form}
          step={step}
          categories={categories.data ?? []}
          regions={regions.data ?? []}
          asksLevel={asksLevel}
          locked={save.isPending}
          editing={{ categoryLocked: activity.status === "published", visibilities: allowedVisibilities(activity) }}
        />
      </StepFrame>
      {/* A name that is saved with another address: the host answers, then saves again. */}
      <Sheet visible={question.open} title={t("activity:create.place")} onClose={closeQuestion} closeLabel={t("activity:create.edit")}>
        {conflict && (
          <AddressConflict
            venue={conflict}
            onUse={() => {
              pickVenue(form, conflict);
              closeQuestion();
            }}
            onRename={() => {
              closeQuestion();
              setStep(1);
              form.setError("venue", { message: "activity:create.placeNameTaken" });
            }}
          />
        )}
      </Sheet>
    </>
  );
}
