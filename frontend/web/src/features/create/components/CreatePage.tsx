import { zodResolver } from "@hookform/resolvers/zod";
import { matchLocale } from "@gatherx/i18n";
import { createSchema, type CreateValues } from "@gatherx/schemas";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { useNavigate } from "react-router";
import { Button } from "../../../components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "../../../components/ui/sheet";
import { errorKey } from "../../../lib/errors";
import { useAppTranslation } from "../../../lib/i18n";
import { formatDateTime, toLocalInput } from "../../../lib/time";
import { useCategories } from "../../activities/api";
import type { Profile } from "../../../lib/api";
import { useRegions } from "../../onboarding/api";
import { recommendKeys } from "../../recommend/api";
import { CreateFailure, useVenues, type Activity } from "../api";
import { clearDraft, EMPTY_VALUES, readDraft, writeDraft, type LocalDraft } from "../draft";
import { createAndPublish, toInstant } from "../publish";
import { IdeaAndPlace, SpotsAndFee } from "./CreateFields";
import { CreatePreview, CreateSummary } from "./CreatePreview";

/** A bottom sheet on phones that becomes a centred dialog from 768 px (as the area picker). */
const PANEL =
  "overflow-y-auto md:inset-auto md:top-1/2 md:left-1/2 md:max-h-[85dvh] md:w-full md:max-w-lg md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-2xl md:pb-6 md:data-[state=closed]:animate-zoom-out md:data-[state=open]:animate-zoom-in";

/**
 * /create (T-W3.01): the refined-mono Create layout. Three numbered sections, a live preview
 * beside them from 1024 px (a Preview sheet below that), and a review before publishing. The
 * form is kept on the device as the host types; one action creates the draft and publishes it.
 */
export function CreatePage({ profile }: { profile: Profile }) {
  const { t, i18n } = useAppTranslation();
  const locale = matchLocale([i18n.language]);
  const client = useQueryClient();
  const navigate = useNavigate();
  const user = profile.id;
  const verified = profile.email_verified;
  const categories = useCategories();
  const regions = useRegions();
  const [stored, setStored] = useState<LocalDraft | null>(() => readDraft(user));
  const [review, setReview] = useState(false);
  const [preview, setPreview] = useState(false);
  const [drafts, setDrafts] = useState<Activity[] | null>(null);

  const schema = useMemo(() => createSchema(() => new Date(), toInstant), []);
  const form = useForm<CreateValues>({
    resolver: zodResolver(schema),
    defaultValues: stored?.values ?? EMPTY_VALUES,
  });
  const values = useWatch({ control: form.control }) as CreateValues;
  const locked = Boolean(stored?.server);
  const venues = useVenues(user, values.area_id);

  // Keep the form on the device as the host types (one draft per account).
  useEffect(() => {
    writeDraft(user, { ...readDraft(user), values });
  }, [user, values]);

  const previewButton = useRef<HTMLButtonElement>(null);
  const reviewButton = useRef<HTMLButtonElement>(null);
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
    writeDraft(user, draft);
    setStored(draft);
  };

  const publish = useMutation({
    mutationFn: () => createAndPublish({ ...(stored ?? {}), values: form.getValues() }, save),
    onSuccess: (outcome) => {
      if (outcome.kind === "check") {
        setDrafts(outcome.drafts);
        return;
      }
      clearDraft(user);
      void client.invalidateQueries({ queryKey: ["activities"] });
      void client.invalidateQueries({ queryKey: recommendKeys.list });
      void client.invalidateQueries({ queryKey: ["venues"] });
      void navigate(`/a/${outcome.activity.public_slug}`);
    },
    onError: (cause) => {
      if (!(cause instanceof CreateFailure)) return;
      if (cause.code === "RSVP_TIME_CONFLICT") {
        setReview(false);
        form.setError("host_plays", { message: cause.key }, { shouldFocus: true });
      } else if (cause.code === "ACTIVITY_NOT_FOUND" && !stored?.server) {
        setReview(false);
        form.setValue("venue_id", "");
        form.setError("venue", { message: cause.key }, { shouldFocus: true });
      }
    },
  });
  const failure =
    publish.error &&
    !(publish.error instanceof CreateFailure && publish.error.code === "RSVP_TIME_CONFLICT")
      ? t(errorKey(publish.error, "activity:create.failed"))
      : null;

  function startOver() {
    clearDraft(user);
    setStored(null);
    setDrafts(null);
    publish.reset();
    form.reset(EMPTY_VALUES);
  }

  function adoptDraft(draft: Activity) {
    save({
      values: form.getValues(),
      server: { id: draft.id, version: draft.version, slug: draft.public_slug },
    });
    setDrafts(null);
    publish.reset();
  }

  function createAnyway() {
    save({ values: form.getValues() });
    setDrafts(null);
    publish.reset();
  }

  const category = categories.data?.find((item) => item.id === values.category_id);
  const areaName = regions.data?.find((region) => region.id === values.area_id)?.name ?? "";
  const today = toLocalInput(new Date()).slice(0, 10);
  const shown = { values, category, areaName };

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-2">
          <h1 id="create-page-title" className="font-display text-3xl font-semibold tracking-tight">
            {t("activity:create.heading")}
          </h1>
          <p className="text-text-muted">{t("activity:create.intro")}</p>
        </div>
        {(stored || form.formState.isDirty) && (
          <Button variant="outline" onClick={startOver}>
            {t("activity:create.newDraft")}
          </Button>
        )}
      </header>

      {!verified && (
        <p role="status" className="rounded-lg border border-glass-edge bg-surface-muted p-4">
          {t("activity:create.verify")}
        </p>
      )}
      {locked && (
        <p role="status" className="rounded-lg border border-glass-edge bg-surface-muted p-4">
          {t("activity:create.locked")}
        </p>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_18rem] xl:grid-cols-[minmax(0,1fr)_20rem]">
        <form
          noValidate
          aria-labelledby="create-page-title"
          className="flex min-w-0 flex-col gap-6"
          onSubmit={form.handleSubmit(() => {
            publish.reset();
            setReview(true);
          })}
        >
          <IdeaAndPlace
            form={form}
            categories={categories.data ?? []}
            regions={regions.data ?? []}
            venues={venues.data ?? []}
            today={today}
            locked={locked}
          />
          <SpotsAndFee form={form} locked={locked} />
          {(categories.isError || regions.isError) && (
            <p role="alert" className="text-sm text-danger">
              {t(
                categories.isError
                  ? errorKey(categories.error, "errors:categories.loadFailed")
                  : errorKey(regions.error, "errors:onboarding.regionsFailed"),
              )}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-3">
            <Button
              type="button"
              variant="outline"
              className="lg:hidden"
              ref={previewButton}
              onClick={() => setPreview(true)}
            >
              {t("activity:create.preview")}
            </Button>
            <Button
              type="submit"
              ref={reviewButton}
              disabled={!verified}
              aria-describedby={verified ? undefined : "create-verify-note"}
            >
              {t("activity:create.review")}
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
            <h2 id="create-preview-title" className="text-sm font-semibold text-text-muted">
              {t("activity:create.previewTitle")}
            </h2>
            <CreatePreview {...shown} />
          </div>
        </aside>
      </div>

      <Sheet open={preview} onOpenChange={setPreview}>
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

      <Sheet open={review} onOpenChange={(open) => !publish.isPending && setReview(open)}>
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
          <CreateSummary {...shown} />
          {failure && (
            <p role="alert" className="text-sm text-danger">
              {failure}
            </p>
          )}
          {drafts && (
            <section aria-labelledby="create-drafts" className="flex flex-col gap-3" role="alert">
              <p>{t("activity:create.uncertain")}</p>
              <h3 id="create-drafts" className="font-semibold">
                {t("activity:create.drafts")}
              </h3>
              {drafts.length === 0 && (
                <p className="text-sm text-text-muted">{t("activity:create.noDrafts")}</p>
              )}
              <ul className="flex flex-col gap-2">
                {drafts.map((draft) => (
                  <li key={draft.id} className="flex flex-wrap items-center justify-between gap-3">
                    <span className="text-sm">
                      {t("activity:create.draftStarts", {
                        when: formatDateTime(draft.starts_at, locale),
                      })}
                    </span>
                    <Button variant="outline" size="sm" onClick={() => adoptDraft(draft)}>
                      {t("activity:create.resume")}
                    </Button>
                  </li>
                ))}
              </ul>
              <Button variant="ghost" size="sm" className="self-start" onClick={createAnyway}>
                {t("activity:create.createAnyway")}
              </Button>
            </section>
          )}
          <div className="flex flex-wrap justify-end gap-3">
            <Button variant="outline" disabled={publish.isPending} onClick={() => setReview(false)}>
              {t("activity:create.edit")}
            </Button>
            <Button
              loading={publish.isPending}
              disabled={Boolean(drafts)}
              onClick={() => publish.mutate()}
            >
              {publish.isPending ? t("activity:create.publishing") : t("activity:create.publish")}
            </Button>
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
