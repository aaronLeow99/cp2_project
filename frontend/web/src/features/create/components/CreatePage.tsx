import { zodResolver } from "@hookform/resolvers/zod";
import { webFormSchema, teamsPossible, type WebFormValues } from "../../../lib/schemas";
import { onlineManager, useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useForm, useWatch } from "react-hook-form";
import { useNavigate } from "react-router";
import { useOverlay } from "../../../lib/overlay-history";
import { OverlayGuard } from "../../../components/common/OverlayGuard";
import { Button } from "../../../components/ui/button";
import { Disclosure } from "../../../components/ui/disclosure";
import { Sheet, SheetContent, SheetTitle } from "../../../components/ui/sheet";
import { notify } from "../../../components/ui/toast";
import { errorKey } from "../../../lib/errors";
import { CreateGear } from "../../gear/components/GearInputs";
import { useAppTranslation } from "../../../lib/i18n";
import { toLocalInput } from "../../../lib/time";
import { useCategories } from "../../activities/api";
import type { Profile } from "../../../lib/api";
import { useRegions } from "../../onboarding/api";
import { PhotoFailure } from "../../photo/api";
import { PhotoPicker } from "../../photo/components/PhotoPicker";
import { recommendKeys } from "../../recommend/api";
import { CreateFailure, DraftChanged, type Venue } from "../api";
import { isCurrentAccount, privateKey } from "../../auth/session-cache";
import {
  clearDraft,
  EMPTY_VALUES,
  finishDraft,
  readDraft,
  readPublishedDraft,
  withDraftLock,
  writeDraft,
  type LocalDraft,
} from "../draft";
import { toInstant } from "../details";
import { readAgain, type ChosenPhoto } from "../photo-step";
import { createAndPublish } from "../publish";
import { VisibilityField } from "../../invites/VisibilityField";
import { AddressConflict } from "./AddressConflict";
import { AdvancedSettings, IdeaAndPlace, SpotsAndFee } from "./CreateFields";
import { CreatePreview, CreateSummary } from "./CreatePreview";
import { pickVenue } from "./PlaceField";
import { TagField } from "./TagField";

/** A bottom sheet on phones that becomes a centred dialog from 768 px (as the area picker). */
const PANEL =
  "overflow-y-auto md:inset-auto md:top-1/2 md:left-1/2 md:max-h-[85dvh] md:w-full md:max-w-lg md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-xl md:pb-6 md:data-[state=closed]:animate-zoom-out md:data-[state=open]:animate-zoom-in";

const PREVIEW = ["open", "preview"] as const;

/**
 * /create (T-W3.01): one page with three numbered sections, then the optional parts folded away,
 * and the visibility next to Save draft, Preview and Publish. A live preview stays beside the form
 * from 1024 px (a sheet below that), and Publish first shows everything once more. The form is
 * kept on the device as the host types; one action creates the draft, sends its photo and publishes
 * it. The photo itself is only on the open page: a draft that is opened again says to choose it again.
 */
export function CreatePage({
  profile,
  initialDraft,
}: {
  profile: Profile;
  initialDraft?: LocalDraft;
}) {
  const { t } = useAppTranslation();
  const client = useQueryClient();
  const navigate = useNavigate();
  const user = profile.id;
  const verified = profile.email_verified;
  const categories = useCategories();
  const regions = useRegions();
  const [stored, setStored] = useState<LocalDraft | null>(() => initialDraft ?? readDraft(user));
  const [draftId, setDraftId] = useState(() => stored?.draftId ?? crypto.randomUUID());
  const review = useOverlay();
  const preview = useOverlay({ param: PREVIEW });
  const [tagsOpen, setTagsOpen] = useState(false);
  const [gearOpen, setGearOpen] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  const [unresolved, setUnresolved] = useState(false);
  /** The draft says something else on the server than was shown before; it is shown now. */
  const [changed, setChanged] = useState(false);
  const [ownMinimum, setOwnMinimum] = useState(() => Boolean(stored?.ownMinimum));

  const [photo, setPhoto] = useState(stored?.photo);
  const [part, setPart] = useState<ChosenPhoto | null>(null);
  const [sending, setSending] = useState(false);
  const partUrl = part?.url;
  useEffect(() => {
    if (partUrl) return () => URL.revokeObjectURL(partUrl);
  }, [partUrl]);

  const schema = useMemo(() => webFormSchema(() => new Date(), toInstant), []);
  const form = useForm<WebFormValues>({
    resolver: zodResolver(schema),
    defaultValues: stored?.values ?? EMPTY_VALUES,
  });
  const values = useWatch({ control: form.control }) as WebFormValues;
  const locked = Boolean(stored?.server || stored?.request);

  const dirty = form.formState.isDirty;
  // Keep the form on the device as the host types (one draft per account).
  useEffect(() => {
    const current = readDraft(user);
    if (
      !dirty ||
      current?.server ||
      current?.pending ||
      current?.request ||
      (current?.draftId && current.draftId !== draftId) ||
      readPublishedDraft(user, draftId)
    )
      return;
    writeDraft(user, { draftId, values, ownMinimum, photo });
  }, [user, values, dirty, draftId, ownMinimum, photo]);

  const previewButton = useRef<HTMLButtonElement>(null);
  const reviewButton = useRef<HTMLButtonElement>(null);
  const publishButton = useRef<HTMLButtonElement>(null);
  // Closing a sheet returns focus to the button that opened it, or to the field that needs fixing.
  function returnFocus(button: HTMLButtonElement | null) {
    for (const name of ["host_plays", "venue"] as const) {
      if (form.getFieldState(name).error) {
        form.setFocus(name);
        return;
      }
    }
    button?.focus();
  }

  const save = (draft: LocalDraft) => {
    if (!isCurrentAccount(client, user)) return;
    if (draft.published && draft.server) finishDraft(user, draftId, draft.server);
    else writeDraft(user, { ...draft, draftId, ownMinimum });
    setStored(draft);
    // From here on the form is locked, and shows exactly what will be published.
    if (draft.server || draft.request) {
      const values = { ...draft.values, host_plays: form.getValues("host_plays") };
      if (JSON.stringify(values) !== JSON.stringify(form.getValues())) form.reset(values);
    }
    setPhoto(draft.photo);
    // It is on the server now, or given up.
    if (draft.photo !== "chosen") setPart(null);
  };

  /** What this device keeps of the draft on this page; another tab can have begun a new one. */
  const own = () => {
    const kept = readDraft(user);
    return kept && (!kept.draftId || kept.draftId === draftId) ? kept : null;
  };
  // A draft on the server can have been edited on Manage, or have another photo by now: one that
  // arrived after this page was closed, or one from Manage.
  const catchUp = useEffectEvent((kept: LocalDraft, now: LocalDraft | null) => {
    const current = own();
    // Another tab or a press of Publish has moved the draft on: what was read is old.
    if (!now || JSON.stringify(current?.server) !== JSON.stringify(kept.server)) return;
    // The host can have chosen or removed a photo meanwhile, and that choice stays.
    const chosenSince = Boolean(part) || current?.photo !== kept.photo;
    save({
      ...current!,
      values: now.values,
      server: now.server,
      photo: chosenSince ? current!.photo : now.photo,
    });
    if (now.values !== kept.values) setChanged(true);
  });
  const kept = useEffectEvent(own);
  useEffect(() => {
    let left = false;
    void withDraftLock(user, async () => {
      const draft = left ? null : kept();
      if (!draft?.server) return;
      const now = await readAgain({ ...draft, server: draft.server });
      if (!left) catchUp(draft, now);
    }).catch(() => undefined);
    return () => {
      left = true;
    };
  }, [user]);

  /** The host has chosen a photo, or takes it back. The device remembers only that, not the photo. */
  function changePhoto(next: LocalDraft["photo"], chosen: ChosenPhoto | null) {
    setPhoto(next);
    setPart(chosen);
    publish.reset();
    const kept = own();
    if (readPublishedDraft(user, draftId) || (!kept && readDraft(user))) return;
    writeDraft(user, {
      ...(kept ?? { values: form.getValues(), ownMinimum }),
      draftId,
      photo: next,
    });
  }

  /** Without a choice that the page no longer offers: another category, or fewer spots. */
  const chosen = (values: WebFormValues): WebFormValues => {
    const picked = categories.data?.find(({ id }) => id === values.category_id);
    const teams = teamsPossible(picked?.asks_level, values.max_players);
    return { ...values, teams_enabled: values.teams_enabled && teams };
  };

  const publish = useMutation({
    // Without a connection it fails at once, so the host is told; it does not wait for one.
    networkMode: "always",
    onMutate: () => setChanged(false),
    // `values` are what the host saw when they pressed: this can wait for another tab, or for the
    // draft to be read, and both can change the form.
    mutationFn: ({ withoutPhoto, values }: { withoutPhoto: boolean; values: WebFormValues }) =>
      withDraftLock(user, () => {
        if (!onlineManager.isOnline()) throw new CreateFailure("activity:create.failed");
        const completed = readPublishedDraft(user, draftId);
        if (completed)
          return createAndPublish({ values, server: completed, published: true }, save);
        const latest = readDraft(user);
        const shared = latest && (!latest.draftId || latest.draftId === draftId) ? latest : stored;
        const draft =
          shared?.request || shared?.server || shared?.pending ? { ...shared, values } : { values };
        return createAndPublish({ ...draft, photo: withoutPhoto ? "removed" : photo }, save, {
          photo: withoutPhoto ? null : part,
          canSend: () => isCurrentAccount(client, user),
          onSending: setSending,
        });
      }),
    onSuccess: (outcome) => {
      if (!isCurrentAccount(client, user)) return;
      if (outcome.kind === "unresolved") {
        setUnresolved(true);
        return;
      }
      if (outcome.kind === "address_conflict") return;
      void client.invalidateQueries({ queryKey: privateKey(user, "activities") });
      void client.invalidateQueries({ queryKey: privateKey(user, ...recommendKeys.list) });
      void client.invalidateQueries({ queryKey: privateKey(user, "venues") });
      // In the place of the review, so Back returns to this page and not to an entry without a window.
      void navigate(`/a/${outcome.activity.public_slug}`, { replace: true });
    },
    onError: (cause) => {
      if (!(cause instanceof CreateFailure)) return;
      if (cause instanceof DraftChanged) {
        if (isCurrentAccount(client, user)) setChanged(true);
      } else if (cause.code === "RSVP_TIME_CONFLICT") {
        review.finish();
        form.setError("host_plays", { message: cause.key }, { shouldFocus: true });
      } else if (cause.code === "ACTIVITY_NOT_FOUND" && !stored?.server) {
        review.finish();
        form.setValue("venue_id", "");
        form.setError("venue", { message: cause.key }, { shouldFocus: true });
      }
    },
  });
  const failure =
    publish.error &&
    !(publish.error instanceof DraftChanged) &&
    !(publish.error instanceof CreateFailure && publish.error.code === "RSVP_TIME_CONFLICT")
      ? t(errorKey(publish.error, "activity:create.failed"))
      : null;

  /** The form is saved as the host types; the button saves it now and says so. */
  function saveDraft() {
    const draft: LocalDraft = { draftId, values: form.getValues(), ownMinimum, photo };
    if (writeDraft(user, draft)) {
      setStored(draft);
      notify("success", t("activity:create.draftSaved"));
    } else notify("error", t("activity:create.draftNotSaved"));
  }

  function startOver() {
    clearDraft(user);
    setDraftId(crypto.randomUUID());
    setStored(null);
    setUnresolved(false);
    setChanged(false);
    setOwnMinimum(false);
    setPhoto(undefined);
    setPart(null);
    publish.reset();
    form.reset(EMPTY_VALUES);
  }

  const conflict = publish.data?.kind === "address_conflict" ? publish.data.venue : null;
  /** The review stays open and shows the saved address before anything is published. */
  function takeSaved(venue: Venue) {
    flushSync(() => {
      pickVenue(form, venue);
      publish.reset();
    });
    publishButton.current?.focus();
  }
  function renamePlace() {
    review.finish();
    form.setError("venue", { message: "activity:create.placeNameTaken" });
  }

  function createAnyway() {
    save({ values: form.getValues(), photo });
    setUnresolved(false);
    review.finish();
    publish.reset();
  }

  function publishShown(withoutPhoto: boolean) {
    const values = form.getValues();
    publish.mutate({ withoutPhoto, values: locked ? values : chosen(values) });
  }

  /** The choice stays when publishing fails for another reason: the photo is not sent after all. */
  function publishWithout() {
    changePhoto("removed", null);
    publishShown(true);
  }

  function openReview() {
    publish.reset();
    review.show();
  }

  const category = categories.data?.find((item) => item.id === values.category_id);
  const areaName = regions.data?.find((region) => region.id === values.area_id)?.name ?? "";
  const today = toLocalInput(new Date()).slice(0, 10);
  const cover = photo === "removed" ? null : (part?.url ?? stored?.server?.cover ?? null);
  const shown = { values: locked ? values : chosen(values), category, areaName, photo: cover };
  /** A photo was chosen, but it went with the page that had it. */
  const lost = photo === "chosen" && !part;

  return (
    <div className="mx-auto flex w-full max-w-272.5 flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-2">
          <h1 id="create-page-title" className="text-h1">
            {t("activity:create.heading")}
          </h1>
          <p className="text-text-muted">{t("activity:create.intro")}</p>
        </div>
        {(stored || photo || form.formState.isDirty) && (
          <Button variant="outline" onClick={startOver}>
            {t("activity:create.newDraft")}
          </Button>
        )}
      </header>

      {!verified && (
        <p role="status" className="rounded-md border border-glass-edge bg-surface-muted p-4">
          {t("activity:create.verify")}
        </p>
      )}
      {locked && (
        <p role="status" className="rounded-md border border-glass-edge bg-surface-muted p-4">
          {t("activity:create.locked")}
        </p>
      )}
      {changed && (
        <p role="alert" className="rounded-md border border-glass-edge bg-surface-muted p-4">
          {t("errors:rsvp.stale")}
        </p>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_18rem] xl:grid-cols-[minmax(0,1fr)_20rem]">
        <form
          // A new draft starts every part again, also what the parts keep for themselves.
          key={draftId}
          noValidate
          aria-labelledby="create-page-title"
          className="flex min-w-0 flex-col gap-6"
          onSubmit={(event) => {
            if (locked || stored?.pending) {
              event.preventDefault();
              openReview();
            } else {
              void form.handleSubmit(openReview, (errors) => {
                // A field in a folded part cannot take the focus.
                if (errors.min_players || errors.waitlist) flushSync(() => setAdvanced(true));
              })(event);
            }
          }}
        >
          <PhotoPicker
            photo={cover}
            seed="preview"
            level={values.level}
            icon={category?.icon}
            hint="activity:create.photo.hint"
            note={lost ? "activity:create.photo.chooseAgain" : undefined}
            action="activity:photo.crop.use"
            onSave={(file) => {
              changePhoto("chosen", {
                id: crypto.randomUUID(),
                file,
                url: URL.createObjectURL(file),
              });
              return true;
            }}
            onRemove={() => changePhoto(stored?.server ? "removed" : undefined, null)}
          />
          <IdeaAndPlace
            form={form}
            account={user}
            homeArea={profile.home_area_id}
            categories={categories.data ?? []}
            regions={regions.data ?? []}
            today={today}
            locked={locked}
          />
          <SpotsAndFee
            form={form}
            locked={locked}
            asksLevel={category?.asks_level}
            minimumFollows={!ownMinimum}
          />
          <TagField
            form={form}
            category={category}
            locked={locked}
            open={tagsOpen}
            onOpenChange={setTagsOpen}
          />
          <Disclosure
            title={
              values.gear_items?.length
                ? `${t("activity:create.addGear")} (${values.gear_items.length})`
                : t("activity:create.addGear")
            }
            open={gearOpen}
            onOpenChange={setGearOpen}
          >
            <CreateGear
              items={values.gear_items ?? []}
              disabled={locked}
              onChange={(items) => form.setValue("gear_items", items, { shouldDirty: true })}
            />
          </Disclosure>
          <AdvancedSettings
            form={form}
            locked={locked}
            open={advanced}
            onOpenChange={setAdvanced}
            onMinimumTyped={() => setOwnMinimum(true)}
          />
          <VisibilityField
            value={values.visibility ?? "public"}
            disabled={locked}
            onChange={(value) => form.setValue("visibility", value, { shouldDirty: true })}
          />
          {(categories.isError || regions.isError) && (
            <p role="alert" className="text-body text-danger">
              {t(
                categories.isError
                  ? errorKey(categories.error, "errors:categories.loadFailed")
                  : errorKey(regions.error, "errors:onboarding.regionsFailed"),
              )}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-3">
            {!locked && !stored?.pending && (
              <Button type="button" variant="outline" onClick={saveDraft}>
                {t("activity:create.saveDraft")}
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              className="lg:hidden"
              ref={previewButton}
              onClick={() => preview.show()}
            >
              {t("activity:create.preview")}
            </Button>
            <Button
              type="submit"
              ref={reviewButton}
              disabled={!verified}
              aria-describedby={verified ? undefined : "create-verify-note"}
            >
              {t("activity:create.publishNext")}
            </Button>
          </div>
          {!verified && (
            <p id="create-verify-note" className="sr-only">
              {t("activity:create.verify")}
            </p>
          )}
        </form>

        <aside aria-labelledby="create-preview-title" className="hidden lg:block">
          <div className="sticky top-6 flex flex-col gap-3">
            <h2 id="create-preview-title" className="text-label font-semibold text-text-muted">
              {t("activity:create.previewTitle")}
            </h2>
            <CreatePreview {...shown} />
          </div>
        </aside>
      </div>

      <Sheet open={preview.open} onOpenChange={preview.onOpenChange}>
        <SheetContent
          side="bottom"
          closeLabel={t("common:close")}
          aria-describedby={undefined}
          className={PANEL}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            previewButton.current?.focus();
          }}
        >
          <SheetTitle>{t("activity:create.previewTitle")}</SheetTitle>
          <div className="mx-auto w-full max-w-xs">
            <CreatePreview {...shown} />
          </div>
        </SheetContent>
      </Sheet>

      <Sheet open={review.open} onOpenChange={review.onOpenChange}>
        <SheetContent
          side="bottom"
          closeLabel={t("common:close")}
          aria-describedby={undefined}
          className={PANEL}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            returnFocus(reviewButton.current);
          }}
        >
          <SheetTitle>{t("activity:create.reviewTitle")}</SheetTitle>
          <OverlayGuard busy={publish.isPending} />
          <CreateSummary {...shown} />
          {changed && (
            <p role="alert" className="text-body text-danger">
              {t("errors:rsvp.stale")}
            </p>
          )}
          {failure && (
            <p role="alert" className="text-body text-danger">
              {failure}
              {publish.error instanceof PhotoFailure &&
                ` ${t("activity:create.photo.notPublished")}`}
            </p>
          )}
          {lost && (
            <p role="status" className="text-body">
              {t("activity:create.photo.chooseAgain")}
            </p>
          )}
          {unresolved && (
            <div className="flex flex-col gap-3" role="alert">
              <p>{t("activity:create.uncertain")}</p>
              <Button variant="ghost" size="sm" className="self-start" onClick={createAnyway}>
                {t("activity:create.createAnyway")}
              </Button>
            </div>
          )}
          {conflict ? (
            <AddressConflict
              venue={conflict}
              onUse={() => takeSaved(conflict)}
              onRename={renamePlace}
            />
          ) : (
            <div className="flex flex-wrap justify-end gap-3">
              <Button variant="outline" disabled={publish.isPending} onClick={review.close}>
                {t("activity:create.edit")}
              </Button>
              {stored?.server && photo === "chosen" && publish.isError && !changed && (
                <Button variant="outline" onClick={publishWithout}>
                  {t("activity:create.photo.publishWithout")}
                </Button>
              )}
              <Button
                ref={publishButton}
                loading={publish.isPending}
                disabled={unresolved}
                onClick={() => publishShown(false)}
              >
                {t(
                  sending
                    ? "activity:photo.uploading"
                    : publish.isPending
                      ? "activity:create.publishing"
                      : "activity:create.publish",
                )}
              </Button>
            </div>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
