import { zodResolver } from "@hookform/resolvers/zod";
import { SkeletonRows, Waiting } from "../../../components/common/Waiting";
import {
  webFormSchema,
  activityTimes,
  feeMinorUnits,
  teamsPossible,
  type WebFormValues,
} from "../../../lib/schemas";
import { useMutation } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useForm, useWatch } from "react-hook-form";
import { Button } from "../../../components/ui/button";
import { notify } from "../../../components/ui/toast";
import { errorKey } from "../../../lib/errors";
import { useAppTranslation } from "../../../lib/i18n";
import { toLocalInput } from "../../../lib/time";
import { useCategories, type Activity } from "../../activities/api";
import { AddressConflict } from "../../create/components/AddressConflict";
import { AdvancedSettings, IdeaAndPlace, SpotsAndFee } from "../../create/components/CreateFields";
import { pickVenue } from "../../create/components/PlaceField";
import { TagField } from "../../create/components/TagField";
import { toInstant, valuesOf } from "../../create/details";
import { VisibilityField, VISIBILITIES } from "../../invites/VisibilityField";
import { useRegions } from "../../onboarding/api";
import { PhotoPart } from "../../photo/components/PhotoPart";
import { useChangePhoto } from "../../photo/hooks/useChangePhoto";
import { ManagementError, useManagement, type ActivityPatch } from "../api";

/** Whether two versions of an activity fill the form in the same way. */
function sameDetails(one: Activity, other: Activity): boolean {
  return JSON.stringify(valuesOf(one)) === JSON.stringify(valuesOf(other));
}

export function ActivityEditor({ account, activity }: { account: string; activity: Activity }) {
  const { t } = useAppTranslation();
  const [shown, setBase] = useState(activity);
  // A newer version that changes nothing here, such as another photo, does not stop the host: the
  // form goes on from it.
  const base = activity.version > shown.version && sameDetails(activity, shown) ? activity : shown;
  const defaults = valuesOf(base);
  const [tagsOpen, setTagsOpen] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  const operations = useManagement(account, activity);
  const photo = useChangePhoto(account, activity);
  const form = useForm<WebFormValues>({
    defaultValues: defaults,
    resolver: zodResolver(webFormSchema(() => new Date(), toInstant, defaults)),
  });
  const [area, visibility, place, address, categoryId] = useWatch({
    control: form.control,
    name: ["area_id", "visibility", "venue", "address", "category_id"],
  });
  const saveButton = useRef<HTMLButtonElement>(null);
  const categories = useCategories();
  const regions = useRegions();
  const category = categories.data?.find(({ id }) => id === categoryId);
  const save = useMutation({
    // If this version is refused, only a newer one is worth a review (`reconcile`).
    onMutate: () => setBase(base),
    mutationFn: async (values: WebFormValues) => {
      let venue_id = values.venue_id;
      if (!venue_id) {
        const venue = await operations.createVenue({
          name: values.venue.trim(),
          address: values.address.trim(),
          area_id: values.area_id,
        });
        if (venue.address_conflict) return { conflict: venue };
        venue_id = venue.id;
      }
      const body = {
        title: values.title.trim(),
        description: values.description.trim(),
        venue_id,
        category_id: values.category_id,
        min_players: values.min_players,
        max_players: values.max_players,
        waitlist_capacity: values.waitlist,
        level: values.level,
        fee_minor_units: feeMinorUnits(values),
        // An empty text clears it. A free activity has no note: the server drops it with the price.
        meeting_point: values.meeting_point.trim() || null,
        payment_note: values.paid
          ? values.payment_note.trim() || null
          : (base.payment_note ?? null),
      };
      const patch: ActivityPatch = { version: base.version };
      if (values.visibility && values.visibility !== base.visibility)
        patch.visibility = values.visibility;
      for (const key of [
        "category_id",
        "title",
        "description",
        "venue_id",
        "min_players",
        "max_players",
        "waitlist_capacity",
        "fee_minor_units",
        "level",
        "meeting_point",
        "payment_note",
      ] as const) {
        const before = key === "venue_id" ? base.venue.id : (base[key] ?? null);
        if (body[key] !== before && !(key === "description" && !body.description && !before)) {
          Object.assign(patch, { [key]: body[key] });
        }
      }
      // Left out where teams are not possible: the server then turns them off by itself.
      if (
        teamsPossible(category?.asks_level, values.max_players) &&
        values.teams_enabled !== (base.teams_enabled === true)
      )
        patch.teams_enabled = values.teams_enabled;
      if (values.tags.join() !== (base.tags ?? []).join()) patch.tags = values.tags;
      const startChanged = values.date !== defaults.date || values.start !== defaults.start;
      if (startChanged || values.end !== defaults.end) {
        const times = activityTimes(values, toInstant);
        if (!times) throw new ManagementError(undefined);
        if (startChanged) patch.starts_at = times.starts_at;
        patch.ends_at = times.ends_at;
      }
      return { updated: Object.keys(patch).length > 1 ? await operations.save(patch) : base };
    },
    onSuccess: async ({ updated }) => {
      if (!updated) return;
      setBase(updated);
      form.reset(valuesOf(updated));
      notify("success", t("activity:manage.saved"));
      await operations.show((view) => (updated.version > view.version ? updated : view));
      await operations.refresh();
    },
    onError: async (error) => {
      if (error instanceof ManagementError && error.code === "STALE_ACTIVITY_VERSION")
        await operations.refresh();
    },
  });
  // The question belongs to the place that was sent; another place is another question.
  const sent = save.variables;
  const conflict =
    sent?.venue.trim() === place.trim() &&
    sent.address.trim() === address.trim() &&
    sent.area_id === area
      ? save.data?.conflict
      : undefined;
  const stale =
    // While a save is on its way, a newer version is most likely that save.
    (activity.version > base.version && !save.isPending) ||
    (save.error instanceof ManagementError && save.error.code === "STALE_ACTIVITY_VERSION");
  const reconcile = () => {
    if (activity.version <= shown.version) {
      void operations.refresh();
      return;
    }
    setBase(activity);
    form.reset(valuesOf(activity), { keepDirtyValues: true });
    save.reset();
  };
  // Reading dirtyFields subscribes RHF so keepDirtyValues can keep the edit on refresh.
  const dirty = Object.keys(form.formState.dirtyFields).length > 0 || form.formState.isDirty;
  if (categories.isPending || regions.isPending)
    return (
      <Waiting>
        <SkeletonRows count={4} className="h-12 rounded-full" />
      </Waiting>
    );
  if (categories.isError || regions.isError)
    return (
      <div className="flex flex-wrap items-center gap-3">
        <p role="alert">{t("activity:manage.failed")}</p>
        <Button
          variant="outline"
          onClick={() => {
            void categories.refetch();
            void regions.refetch();
          }}
        >
          {t("common:retry")}
        </Button>
      </div>
    );
  return (
    <div className="flex flex-col gap-4">
      <PhotoPart
        activity={activity}
        icon={categories.data.find(({ id }) => id === activity.category_id)?.icon}
        change={photo}
        locked={save.isPending}
      />
      <form
        className="flex flex-col gap-4"
        onSubmit={form.handleSubmit(
          (values) => save.mutate(values),
          (errors) => {
            // A field in a folded part cannot take the focus.
            if (errors.min_players || errors.waitlist) flushSync(() => setAdvanced(true));
          },
        )}
      >
        {stale && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-surface p-4"
          >
            <p className="text-body">{t("activity:manage.stale")}</p>
            <Button type="button" variant="outline" onClick={reconcile}>
              {t("activity:manage.reconcile")}
            </Button>
          </div>
        )}
        <IdeaAndPlace
          form={form}
          account={account}
          categories={categories.data}
          regions={regions.data}
          today={toLocalInput(new Date()).slice(0, 10)}
          locked={save.isPending}
          categoryLocked={activity.status === "published"}
        />
        <SpotsAndFee form={form} locked={save.isPending} asksLevel={category?.asks_level} editing />
        <TagField
          form={form}
          category={category}
          locked={save.isPending}
          open={tagsOpen}
          onOpenChange={setTagsOpen}
        />
        <AdvancedSettings
          form={form}
          locked={save.isPending}
          open={advanced}
          onOpenChange={setAdvanced}
        />
        <VisibilityField
          value={visibility ?? base.visibility}
          disabled={save.isPending}
          floor={
            base.status === "draft"
              ? 0
              : VISIBILITIES.length - VISIBILITIES.indexOf(activity.visibility) - 1
          }
          onChange={(value) => form.setValue("visibility", value, { shouldDirty: true })}
        />
        {save.error && !stale && (
          <p role="alert" className="text-body text-danger">
            {t(errorKey(save.error, "activity:manage.failed"))}
          </p>
        )}
        {conflict && (
          <AddressConflict
            venue={conflict}
            onUse={() => {
              flushSync(() => {
                pickVenue(form, conflict);
                save.reset();
              });
              saveButton.current?.focus();
            }}
            onRename={() => {
              save.reset();
              form.setError(
                "venue",
                { message: "activity:create.placeNameTaken" },
                { shouldFocus: true },
              );
            }}
          />
        )}
        <Button
          type="submit"
          ref={saveButton}
          className="self-end"
          // The photo's answer brings a new version, which the save has to name.
          disabled={!dirty || stale || save.isPending || photo.isPending}
        >
          {t("activity:manage.save")}
        </Button>
      </form>
    </div>
  );
}
