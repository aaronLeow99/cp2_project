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
import { toInstant } from "../../create/publish";
import { VisibilityField, VISIBILITIES } from "../../invites/VisibilityField";
import { useRegions } from "../../onboarding/api";
import { ManagementError, useManagement, type ActivityPatch } from "../api";

function valuesFor(activity: Activity): WebFormValues {
  const start = toLocalInput(activity.starts_at);
  return {
    title: activity.title,
    description: activity.description ?? "",
    category_id: activity.category_id,
    visibility: activity.visibility,
    date: start.slice(0, 10),
    start: start.slice(11),
    end: toLocalInput(activity.ends_at).slice(11),
    area_id: activity.venue.area_id,
    venue: activity.venue.name,
    address: activity.venue.address ?? "",
    venue_id: activity.venue.id,
    meeting_point: activity.meeting_point ?? "",
    tags: activity.tags ?? [],
    teams_enabled: activity.teams_enabled === true,
    min_players: activity.min_players,
    max_players: activity.max_players,
    waitlist: activity.waitlist_capacity,
    level: activity.level,
    paid: activity.fee_minor_units > 0,
    fee: String(activity.fee_minor_units / 100),
    payment_note: activity.payment_note ?? "",
    host_plays: false,
  };
}

export function ActivityEditor({ account, activity }: { account: string; activity: Activity }) {
  const { t } = useAppTranslation();
  const [base, setBase] = useState(activity);
  const defaults = valuesFor(base);
  const [tagsOpen, setTagsOpen] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  const operations = useManagement(account, activity);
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
      form.reset(valuesFor(updated));
      notify("success", t("activity:manage.saved"));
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
    if (activity.version <= base.version) {
      void operations.refresh();
      return;
    }
    setBase(activity);
    form.reset(valuesFor(activity), { keepDirtyValues: true });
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
        disabled={!dirty || stale || save.isPending}
      >
        {t("activity:manage.save")}
      </Button>
    </form>
  );
}
