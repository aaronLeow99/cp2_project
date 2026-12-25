// Create an activity (A1.04, A1.11), after the web's CreatePage: three steps, a check before publishing, and
// one action that makes the draft and publishes it. The form is saved on the phone while the host
// types; it is cleared on publish and on sign-out.
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { BackHandler, View } from "react-native";

import { useTheme } from "../../l0-foundations";
import { AppText, Button, Row } from "../../l1-controls";
import { ErrorState, Notice } from "../../l2-compositions";
import { deleteDraftFile, readDraftFile, writeDraftFile } from "../../lib/draft-file";
import { errorKey } from "../../lib/errors";
import { useAppTranslation } from "../../lib/i18n";
import { meKey } from "../../lib/query";
import { activityFormSchema, type ActivityFormValues } from "../../lib/schemas";
import { VerifyEmailBanner } from "../auth/VerifyEmailBanner";
import { openActivity } from "../discovery/open-activity";
import type { Profile } from "../onboarding/api";
import { useCategories, useRegions } from "../onboarding/mobile";
import { openedFrom } from "../rsvp/attribution";
import { ActivityFields } from "./ActivityFields";
import { createRequests } from "./api";
import { EMPTY_VALUES, parseDraft, serializeDraft, type LocalDraft } from "./draft";
import { CreateFailure } from "./failure";
import { pickVenue } from "./places";
import { PreviewSheet } from "./PreviewSheet";
import { createAndPublish, toInstant } from "./publish";
import { ReviewSheet } from "./ReviewSheet";
import { StepFrame } from "./StepFrame";
import { fieldToFocus, firstStepWithError, LAST_STEP, STEP_FIELDS, type Step } from "./steps";
import { useRecheck } from "./use-recheck";

/** What a new activity changes elsewhere. */
const AFFECTED = [["activities"], ["recommendations"], ["rsvps"], ["venues"], ["chats"]] as const;

export function CreateForm({ profile }: { profile: Profile }) {
  const { t } = useAppTranslation();
  const { space } = useTheme();
  const client = useQueryClient();
  const user = profile.id;
  const categories = useCategories();
  const regions = useRegions();
  const [stored, setStored] = useState<LocalDraft | null>(() => parseDraft(readDraftFile(), user));
  const [step, setStep] = useState<Step>(0);
  const [preview, setPreview] = useState(false);
  const [review, setReview] = useState(false);
  /** The host typed the minimum, so it no longer follows the number of spots. */
  const [ownMinimum, setOwnMinimum] = useState(() => Boolean(stored?.ownMinimum));
  const schema = useMemo(() => activityFormSchema(() => new Date(), toInstant), []);
  const form = useForm<ActivityFormValues>({ shouldFocusError: false, resolver: zodResolver(schema), defaultValues: stored?.values ?? EMPTY_VALUES });
  useRecheck(form);
  // Counts the failed checks: each one shows the top of the step again.
  const [missed, setMissed] = useState(0);
  const values = useWatch({ control: form.control }) as ActivityFormValues;
  const dirty = form.formState.isDirty;
  const locked = Boolean(stored?.server || stored?.request);

  useEffect(() => {
    if (dirty && !locked) writeDraftFile(serializeDraft(user, { values, ownMinimum }));
  }, [dirty, locked, user, values, ownMinimum]);

  // Android back goes one step back first.
  useFocusEffect(
    useCallback(() => {
      if (step === 0) return;
      const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
        setStep((step - 1) as Step);
        return true;
      });
      return () => subscription.remove();
    }, [step]),
  );

  /** Keeps a step of publishing, unless the user has signed out since. */
  const save = (draft: LocalDraft) => {
    if (client.getQueryData<Profile | null>(meKey)?.id !== user) return;
    writeDraftFile(serializeDraft(user, { ...draft, ownMinimum }));
    setStored(draft);
  };
  const startOver = () => {
    deleteDraftFile();
    setStored(null);
    setStep(0);
    setOwnMinimum(false);
    publish.reset();
    form.reset(EMPTY_VALUES);
  };

  const publish = useMutation({
    mutationFn: () => {
      const current = form.getValues();
      // Once a request is out, only the host's own seat can still change.
      const draft = stored && locked ? { ...stored, values: { ...stored.values, host_plays: current.host_plays } } : { values: current };
      return createAndPublish(draft, save, createRequests);
    },
    onSuccess: (outcome) => {
      if (client.getQueryData<Profile | null>(meKey)?.id !== user) return;
      // The review asks what to do with the address.
      if (outcome.kind === "address_conflict") return;
      setReview(false);
      startOver();
      for (const queryKey of AFFECTED) void client.invalidateQueries({ queryKey });
      router.navigate("/home");
      openActivity(outcome.activity.id, openedFrom("other"));
    },
    onError: (cause) => {
      if (!(cause instanceof CreateFailure)) return;
      if (cause.code === "RSVP_TIME_CONFLICT") {
        setReview(false);
        setStep(LAST_STEP);
        form.setError("host_plays", { message: cause.key });
      } else if (cause.code === "ACTIVITY_NOT_FOUND") {
        setReview(false);
        setStep(1);
        form.setValue("venue_id", "");
        form.setError("venue", { message: cause.key });
      }
    },
  });

  const renamePlace = () => {
    setReview(false);
    setStep(1);
    form.setError("venue", { message: "activity:create.placeNameTaken" });
  };
  const openReview = () => {
    publish.reset();
    setReview(true);
  };
  const submit = () => {
    if (locked) openReview();
    else void form.handleSubmit(openReview, (errors) => setStep(firstStepWithError(errors) ?? step))();
  };
  /** Back is free; forward needs the step in front of the user to be right. */
  const goTo = async (next: Step) => {
    if (next === step) return;
    if (next < step || locked || (await form.trigger(STEP_FIELDS[step]))) return setStep(next > step ? ((step + 1) as Step) : next);
    const typed = fieldToFocus(STEP_FIELDS[step], (field) => form.getFieldState(field).error !== undefined);
    if (typed) form.setFocus(typed);
    else setMissed((count) => count + 1);
  };

  const verified = profile.email_verified;
  const failed = categories.isError ? categories : regions.isError ? regions : null;
  const overlap = publish.error instanceof CreateFailure && publish.error.code === "RSVP_TIME_CONFLICT";
  const shown = {
    values,
    category: categories.data?.find(({ id }) => id === values.category_id),
    areaName: regions.data?.find(({ id }) => id === values.area_id)?.name ?? "",
  };
  return (
    <>
      <StepFrame
        title={t("activity:create.heading")}
        onClose={() => router.navigate("/home")}
        step={step}
        onStep={(next) => void goTo(next)}
        missed={missed}
        notice={
          <View style={{ gap: space.md }}>
            {!verified && <VerifyEmailBanner />}
            {locked ? <Notice message={t("activity:create.locked")} /> : step === 0 && <AppText variant="muted">{t("activity:create.intro")}</AppText>}
            {(locked || (step === 0 && (stored || dirty))) && (
              <Row>
                <Button variant="outline" label={t("activity:create.newDraft")} disabled={publish.isPending} onPress={startOver} />
              </Row>
            )}
            {failed && (
              <ErrorState
                message={t(errorKey(failed.error, failed === categories ? "errors:categories.loadFailed" : "errors:onboarding.regionsFailed"))}
                retryLabel={t("common:retry")}
                busy={failed.isFetching}
                onRetry={() => void failed.refetch()}
              />
            )}
          </View>
        }
        footer={
          <>
            {step > 0 && <Button variant="outline" label={t("app:activity.back")} onPress={() => setStep((step - 1) as Step)} />}
            {step < LAST_STEP ? (
              <Button variant="primary" label={t("app:create.next")} onPress={() => void goTo((step + 1) as Step)} />
            ) : (
              <Button variant="primary" label={t("activity:create.publishNext")} disabled={!verified} onPress={submit} />
            )}
          </>
        }
      >
        <ActivityFields
          form={form}
          step={step}
          categories={categories.data ?? []}
          regions={regions.data ?? []}
          locked={locked}
          homeArea={profile.home_area_id}
          minimum={{ follows: !ownMinimum, onTyped: () => setOwnMinimum(true) }}
        />
        {step === LAST_STEP && <Button variant="outline" label={t("activity:create.preview")} onPress={() => setPreview(true)} />}
      </StepFrame>
      <PreviewSheet {...shown} visible={preview} onClose={() => setPreview(false)} />
      <ReviewSheet
        {...shown}
        visible={review}
        busy={publish.isPending}
        conflict={publish.data?.kind === "address_conflict" ? publish.data.venue : null}
        onUseSaved={(venue) => {
          // The review stays open and shows the saved address before anything is published.
          pickVenue(form, venue);
          publish.reset();
        }}
        onRename={renamePlace}
        error={publish.isError && !overlap ? t(errorKey(publish.error, "activity:create.failed")) : ""}
        onClose={() => !publish.isPending && setReview(false)}
        onPublish={() => publish.mutate()}
      />
    </>
  );
}
