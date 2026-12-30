// Create an activity (A1.04, A1.11), after the web's CreatePage: three steps, a check before publishing, and
// one action that makes the draft and publishes it. The form is saved on the phone while the host
// types; it is cleared on publish and on sign-out. A chosen photo stays only while the app is open.
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { router, useFocusEffect, useIsFocused } from "expo-router";
import { useCallback, useEffect, useEffectEvent, useMemo, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { BackHandler, View } from "react-native";

import { useTheme } from "../../l0-foundations";
import { AppText, Button, Row } from "../../l1-controls";
import { ErrorState, Notice } from "../../l2-compositions";
import { deleteDraftFile, readDraftFile, writeDraftFile } from "../../lib/draft-file";
import { errorKey } from "../../lib/errors";
import { useAppTranslation } from "../../lib/i18n";
import type { Activity } from "../../lib/models";
import { meKey } from "../../lib/query";
import { webFormSchema, type WebFormValues } from "../../lib/schemas";
import { VerifyEmailBanner } from "../auth/VerifyEmailBanner";
import { openActivity } from "../discovery/open-activity";
import type { Profile } from "../onboarding/api";
import { useCategories, useRegions } from "../onboarding/mobile";
import { openedFrom } from "../rsvp/attribution";
import { ActivityFields } from "./ActivityFields";
import { createRequests } from "./api";
import { EMPTY_VALUES, parseDraft, serializeDraft, type LocalDraft } from "./draft";
import { DraftPhotoCard, useDraftPhoto } from "./DraftPhoto";
import { CreateFailure, DraftChanged, PhotoFailure } from "./failure";
import { dropPhoto } from "./photo-step";
import { pickVenue } from "./places";
import { PreviewSheet } from "./PreviewSheet";
import { afterRead, createAndPublish, toInstant, withPossibleTeams } from "./publish";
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
  const schema = useMemo(() => webFormSchema(() => new Date(), toInstant), []);
  const form = useForm<WebFormValues>({ shouldFocusError: false, resolver: zodResolver(schema), defaultValues: stored?.values ?? EMPTY_VALUES });
  useRecheck(form);
  // Counts the failed checks: each one shows the top of the step again.
  const [missed, setMissed] = useState(0);
  const values = useWatch({ control: form.control }) as WebFormValues;
  const dirty = form.formState.isDirty;
  const locked = Boolean(stored?.server || stored?.request);
  const category = categories.data?.find(({ id }) => id === values.category_id);

  const keepOnPhone = (draft: LocalDraft) => {
    writeDraftFile(serializeDraft(user, { ...draft, ownMinimum }));
    setStored(draft);
  };
  /** The host changed the photo, which is not a field of the form. */
  const [photoChanged, setPhotoChanged] = useState(false);
  const photo = useDraftPhoto(stored?.photo, stored?.server, (next) => {
    setPhotoChanged(true);
    if (!stored || !locked) return;
    const { photo: _, ...rest } = stored;
    keepOnPhone(next ? { ...rest, photo: next } : rest);
  });
  const choice = photo.photo;

  useEffect(() => {
    if ((dirty || photoChanged) && !locked) writeDraftFile(serializeDraft(user, { values, ownMinimum, ...(choice ? { photo: choice } : {}) }));
  }, [dirty, photoChanged, locked, user, values, ownMinimum, choice]);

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

  const stillHere = () => client.getQueryData<Profile | null>(meKey)?.id === user;
  /** Keeps a step of publishing, unless the user has signed out since. */
  const save = (draft: LocalDraft) => {
    if (!stillHere()) return;
    keepOnPhone(draft);
    photo.follow(draft.photo);
  };
  /** The page found the draft edited in another place, and the host has not pressed Publish since. */
  const [edited, setEdited] = useState(false);
  const startOver = () => {
    deleteDraftFile();
    setEdited(false);
    setStored(null);
    setStep(0);
    setOwnMinimum(false);
    setPhotoChanged(false);
    photo.clear();
    publish.reset();
    form.reset(EMPTY_VALUES);
  };
  const giveUp = () => {
    // The host does not wait for it: the draft on the server is only theirs to see.
    if (stored?.server) void dropPhoto(stored.server, createRequests).catch(() => undefined);
    startOver();
  };

  const publish = useMutation({
    onMutate: () => setEdited(false),
    mutationFn: ({ withPhoto }: { withPhoto: boolean }) => {
      const current = form.getValues();
      // Once a request is out, only the host's own seat can still change.
      const draft: LocalDraft = stored && locked ? { ...stored, values: { ...stored.values, host_plays: current.host_plays } } : { values: withPossibleTeams(current, category?.asks_level) };
      const wanted = withPhoto ? choice : "removed";
      if (wanted) draft.photo = wanted;
      else delete draft.photo;
      return createAndPublish(draft, save, createRequests, withPhoto ? photo.part : null);
    },
    onSuccess: (outcome) => {
      if (!stillHere()) return;
      // The review asks what to do with the address.
      if (outcome.kind === "address_conflict") return;
      setReview(false);
      startOver();
      for (const queryKey of AFFECTED) void client.invalidateQueries({ queryKey });
      router.navigate("/home");
      openActivity(outcome.activity.id, openedFrom("other"));
    },
    onError: (cause) => {
      if (!(cause instanceof CreateFailure) || !stillHere()) return;
      // The review stays open with the new details, for the host to check.
      if (cause instanceof DraftChanged) return form.reset(cause.values);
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

  // Create is a tab that stays open, and the host can edit the draft on its own page meanwhile. Reading it again also
  // finds a photo that was on its way when the app closed: then it need not be chosen again.
  const focused = useIsFocused();
  const draftToRead = useEffectEvent(() => (publish.isPending ? undefined : stored?.server?.id));
  const onRead = useEffectEvent((now: Activity) => {
    const server = stored?.server;
    // Publish reads it by itself, and may have found something newer.
    if (!stored || server?.id !== now.id || now.version < server.version || now.status !== "draft" || publish.isPending || !stillHere()) return;
    const { draft, changed } = afterRead({ ...stored, server, values: { ...stored.values, host_plays: form.getValues("host_plays") } }, now, photo.part);
    save(draft);
    if (!changed) return;
    form.reset(draft.values);
    publish.reset();
    setEdited(true);
  });
  useEffect(() => {
    const id = focused && draftToRead();
    if (!id) return;
    let left = false;
    createRequests.readActivity(id).then(
      (now) => {
        if (!left) onRead(now);
      },
      // Publish reads it again.
      () => undefined,
    );
    return () => {
      left = true;
    };
  }, [focused]);

  const renamePlace = () => {
    setReview(false);
    setStep(1);
    form.setError("venue", { message: "activity:create.placeNameTaken" });
  };
  const publishWithoutPhoto = () => {
    photo.remove();
    publish.mutate({ withPhoto: false });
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
  const photoFailed = publish.error instanceof PhotoFailure;
  const reason = publish.isError && !overlap ? t(errorKey(publish.error, "activity:create.failed")) : "";
  const problem = photoFailed ? `${reason}\n${t("activity:create.photo.notPublished")}` : reason;
  const shown = {
    values: locked ? values : withPossibleTeams(values, category?.asks_level),
    category,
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
            {edited && <Notice message={t("errors:rsvp.stale")} />}
            {locked ? <Notice message={t("activity:create.locked")} /> : step === 0 && <AppText variant="muted">{t("activity:create.intro")}</AppText>}
            {(locked || (step === 0 && (stored || dirty || photoChanged))) && (
              <Row>
                <Button variant="outline" label={t("activity:create.newDraft")} disabled={publish.isPending} onPress={giveUp} />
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
        {step === 0 && <DraftPhotoCard photo={photo} level={values.level} icon={category?.icon} disabled={publish.isPending} />}
        <ActivityFields
          form={form}
          step={step}
          categories={categories.data ?? []}
          regions={regions.data ?? []}
          asksLevel={category?.asks_level}
          locked={locked}
          homeArea={profile.home_area_id}
          minimum={{ follows: !ownMinimum, onTyped: () => setOwnMinimum(true) }}
        />
        {step === LAST_STEP && <Button variant="outline" label={t("activity:create.preview")} onPress={() => setPreview(true)} />}
      </StepFrame>
      <PreviewSheet {...shown} photo={photo} visible={preview} onClose={() => setPreview(false)} />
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
        error={problem || (edited ? t("errors:rsvp.stale") : "")}
        onWithoutPhoto={photoFailed && !publish.isPending ? publishWithoutPhoto : undefined}
        onClose={() => !publish.isPending && setReview(false)}
        onPublish={() => publish.mutate({ withPhoto: true })}
      />
    </>
  );
}
