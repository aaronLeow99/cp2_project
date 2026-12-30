// The fields of the Create and Edit forms, one component per step, after the web's CreateFields. The
// limits and messages come from the shared schema; the texts are the web's.
import { isCategoryCode } from "@gatherx/i18n/metadata";
import { useEffect, useRef, useState } from "react";
import { Controller, useWatch, type UseFormReturn } from "react-hook-form";
import { View } from "react-native";

import { motion, useTheme } from "../../l0-foundations";
import { AppText } from "../../l1-controls";
import { Disclosure, FormNumberField, FormTextField, Notice, Segmented, Select, SwitchRow, TimeField } from "../../l2-compositions";
import { ACTIVITY_LEVELS } from "../../lib/activity-facts";
import type { TranslationKey } from "../../lib/errors";
import { useAppTranslation } from "../../lib/i18n";
import { CREATE_LIMITS, teamsPossible, type WebFormValues } from "../../lib/schemas";
import { CreateGear } from "../gear/GearInputs";
import { VISIBILITIES, type Visibility } from "../manage/patch";
import type { Category, Region } from "../onboarding/api";
import { useTagCatalogue } from "./api";
import { DayField } from "./DayField";
import { EMPTY_VALUES, usualMinimum } from "./draft";
import { PlaceField } from "./PlaceField";
import { dropMisfitTags } from "./places";
import { fieldToFocus, STEP_FIELDS, type Step } from "./steps";
import { TagField } from "./TagField";

type Form = UseFormReturn<WebFormValues>;
type Props = {
  form: Form;
  step: Step;
  categories: Category[];
  regions: Region[];
  /** Whether the chosen category asks for a level: only then are teams possible (ADR 0030). */
  asksLevel: boolean | undefined;
  /** The draft is on the server, or a change is being saved: nothing but the host's own seat changes. */
  locked: boolean;
  /** Its places are offered first while no area is chosen. */
  homeArea?: string | null;
  /** Set when creating: the folded minimum follows a smaller group until the host types one. */
  minimum?: { follows: boolean; onTyped: () => void };
  /** Set when editing: the category stays once published, and the seat and gear have other places. */
  editing?: { categoryLocked: boolean; visibilities: readonly Visibility[] };
};

const byOrder = <T extends { sort_order: number }>(a: T, b: T) => a.sort_order - b.sort_order;

export function ActivityFields(props: Props) {
  const { form, categories, editing } = props;
  const { errors, submitCount } = form.formState;
  // Here, not beside the category: the catalogue may arrive after the host has gone on to the next step.
  const [categoryId, tags] = useWatch({ control: form.control, name: ["category_id", "tags"] });
  const { data: catalogue } = useTagCatalogue(tags.length > 0);
  const savedCategory = editing ? form.formState.defaultValues?.category_id : undefined;
  useEffect(() => dropMisfitTags(form, catalogue, categories, savedCategory), [form, catalogue, categories, categoryId, savedCategory]);
  useEffect(() => {
    const first = fieldToFocus(STEP_FIELDS.flat(), (field) => errors[field] !== undefined);
    if (!first) return;
    // Its step or its folded part may just have opened; Android shows the keyboard, and so the message, only for a field that is there.
    const timer = setTimeout(() => form.setFocus(first), motion.state);
    return () => clearTimeout(timer);
    // Once for each failed submit; a later answer does not move the cursor.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [submitCount]);
  if (props.step === 0) return <Idea {...props} />;
  if (props.step === 1) return <TimeAndPlace {...props} />;
  return <Spots {...props} />;
}

function useError(form: Form) {
  const { t } = useAppTranslation();
  return (name: keyof WebFormValues) => {
    const message = form.formState.errors[name]?.message;
    return message ? t(message as TranslationKey) : undefined;
  };
}

function Idea({ form, categories, locked, editing }: Props) {
  const { t } = useAppTranslation();
  const error = useError(form);
  const { control } = form;
  return (
    <>
      <FormTextField control={control} name="title" label={t("activity:create.title")} hint={t("activity:create.titleHint")} maxLength={CREATE_LIMITS.title.max} editable={!locked} />
      <Controller
        control={control}
        name="category_id"
        render={({ field }) => (
          <Select
            label={t("activity:create.category")}
            value={field.value}
            placeholder={t("activity:create.choose")}
            closeLabel={t("common:close")}
            disabled={locked || editing?.categoryLocked}
            options={categories.map(({ id, code, name }) => ({ value: id, label: isCategoryCode(code) ? t(`categories:${code}`) : name }))}
            error={error("category_id")}
            onChange={field.onChange}
          />
        )}
      />
      <Controller
        control={control}
        name="level"
        render={({ field }) => (
          <Select
            label={t("activity:create.level")}
            hint={t("activity:create.levelHint")}
            value={field.value}
            placeholder={t("activity:create.choose")}
            closeLabel={t("common:close")}
            disabled={locked}
            options={ACTIVITY_LEVELS.map((level) => ({ value: level, label: t(`common:levels.${level}`) }))}
            error={error("level")}
            onChange={field.onChange}
          />
        )}
      />
      <FormTextField
        control={control}
        name="description"
        label={t("activity:create.description")}
        hint={t("activity:create.descriptionHint")}
        maxLength={CREATE_LIMITS.description}
        multiline
        editable={!locked}
      />
    </>
  );
}

function TimeAndPlace({ form, regions, homeArea, locked }: Props) {
  const { t } = useAppTranslation();
  const { space } = useTheme();
  const error = useError(form);
  const { control, setValue } = form;
  const [areaId, venueId, venue, address] = useWatch({ control, name: ["area_id", "venue_id", "venue", "address"] });
  // The state only narrows the areas; it is not part of the form.
  const [pickedState, setPickedState] = useState("");
  const stateId = regions.find(({ id }) => id === areaId)?.parent_id ?? pickedState;
  const states = regions.filter(({ level }) => level === "state").sort(byOrder);
  const areas = regions.filter(({ level, parent_id }) => level === "area" && parent_id === stateId).sort(byOrder);
  /** A saved place has its own area and address; only a new one needs them. */
  const isNew = !venueId && Boolean(venue.trim() || areaId || address || pickedState);

  return (
    <>
      <DayField form={form} locked={locked} />
      <View style={{ flexDirection: "row", gap: space.md }}>
        {(["start", "end"] as const).map((name) => (
          <Controller
            key={name}
            control={control}
            name={name}
            render={({ field }) => (
              <TimeField label={t(`activity:create.${name}`)} value={field.value} placeholder={t("activity:create.choose")} disabled={locked} error={error(name)} onChange={field.onChange} />
            )}
          />
        ))}
      </View>
      <AppText variant="muted">{t("activity:create.timeNote")}</AppText>
      <PlaceField form={form} regions={regions} homeArea={homeArea} locked={locked} />
      {isNew && (
        <>
          <View style={{ flexDirection: "row", gap: space.md }}>
            <Select
              label={t("onboarding:area.state")}
              value={stateId}
              placeholder={t("activity:create.choose")}
              closeLabel={t("common:close")}
              disabled={locked}
              options={states.map(({ id, name }) => ({ value: id, label: name }))}
              onChange={(next) => {
                if (next === stateId) return;
                setPickedState(next);
                setValue("area_id", "", { shouldDirty: true });
              }}
            />
            <Controller
              control={control}
              name="area_id"
              render={({ field }) => (
                <Select
                  label={t("activity:create.area")}
                  value={field.value}
                  placeholder={t("activity:create.choose")}
                  closeLabel={t("common:close")}
                  disabled={locked || stateId === ""}
                  options={areas.map(({ id, name }) => ({ value: id, label: name }))}
                  error={error("area_id")}
                  onChange={field.onChange}
                />
              )}
            />
          </View>
          <FormTextField
            control={control}
            name="address"
            label={t("activity:create.address")}
            hint={t("activity:create.addressNote")}
            maxLength={CREATE_LIMITS.address}
            multiline
            editable={!locked}
          />
        </>
      )}
      <FormTextField
        control={control}
        name="meeting_point"
        label={t("activity:create.meetingPoint")}
        hint={t("activity:create.meetingPointHint")}
        maxLength={CREATE_LIMITS.meetingPoint}
        autoComplete="off"
        editable={!locked}
      />
    </>
  );
}

function Spots(props: Props) {
  const { form, categories, asksLevel, locked, minimum, editing } = props;
  const { t } = useAppTranslation();
  const error = useError(form);
  const { control, setValue, getValues } = form;
  const [paid, waitlist, gear, visibility, categoryId, spots, teams] = useWatch({
    control,
    name: ["paid", "waitlist", "gear_items", "visibility", "category_id", "max_players", "teams_enabled"],
  });
  const teamsOffered = teamsPossible(asksLevel, spots);
  const placesBefore = useRef(EMPTY_VALUES.waitlist);
  const [gearOpen, setGearOpen] = useState(false);
  const shown = visibility ?? "public";
  const choices = editing?.visibilities ?? VISIBILITIES;
  const playError = error("host_plays");
  return (
    <>
      <FormNumberField
        control={control}
        name="max_players"
        label={t("activity:create.maxPlayers")}
        hint={t("activity:create.maxHint")}
        editable={!locked}
        onEdit={(spots) => {
          if (minimum?.follows) setValue("min_players", usualMinimum(spots), { shouldDirty: true });
        }}
      />
      {/* The choice keeps its place while teams are not possible, for when they are again. */}
      {teamsOffered && (
        <SwitchRow
          title={t("activity:create.teams")}
          hint={t("activity:create.teamsHint")}
          on={teams}
          disabled={locked}
          onChange={(on) => setValue("teams_enabled", on, { shouldDirty: true })}
        />
      )}
      {editing && form.formState.defaultValues?.teams_enabled && !teamsOffered && <Notice message={t("activity:create.teamsOff")} />}
      {/* Not locked: the seat is chosen when publishing, so it can still change. */}
      {!editing && (
        <Controller
          control={control}
          name="host_plays"
          render={({ field }) => (
            <View>
              <SwitchRow
                title={t("activity:create.joining")}
                hint={t("activity:create.joiningHint")}
                on={field.value}
                onChange={(on) => {
                  field.onChange(on);
                  form.clearErrors("host_plays");
                }}
              />
              {playError && <AppText variant="error" accessibilityLiveRegion="polite">{playError}</AppText>}
            </View>
          )}
        />
      )}
      <SwitchRow
        title={t("activity:create.waitlistOn")}
        hint={t("activity:create.waitlistOnHint")}
        on={waitlist !== 0}
        disabled={locked}
        onChange={(on) => {
          if (!on) placesBefore.current = getValues("waitlist") || EMPTY_VALUES.waitlist;
          setValue("waitlist", on ? placesBefore.current : 0, { shouldDirty: true });
        }}
      />
      <Segmented
        label={t("activity:create.price")}
        value={paid ? "paid" : "free"}
        disabled={locked}
        options={[
          { value: "free", label: t("activity:create.free") },
          { value: "paid", label: t("activity:create.paid") },
        ]}
        onChange={(value) => setValue("paid", value === "paid", { shouldDirty: true })}
      />
      {paid && (
        <>
          <FormTextField control={control} name="fee" label={t("activity:create.fee")} hint={t("activity:create.feeHint")} keyboardType="decimal-pad" editable={!locked} />
          <FormTextField
            control={control}
            name="payment_note"
            label={t("activity:create.paymentNote")}
            hint={t("activity:create.paymentNoteHint")}
            maxLength={CREATE_LIMITS.paymentNote}
            multiline
            editable={!locked}
          />
        </>
      )}
      <TagField form={form} category={categories.find(({ id }) => id === categoryId)} locked={locked} />
      {!editing && (
        <Disclosure title={gear?.length ? `${t("activity:create.addGear")} (${gear.length})` : t("activity:create.addGear")} open={gearOpen} onOpenChange={setGearOpen}>
          <CreateGear items={gear ?? []} disabled={locked} onChange={(items) => setValue("gear_items", items, { shouldDirty: true })} />
        </Disclosure>
      )}
      <Advanced {...props} />
      <Select
        label={t("activity:invites.visibility")}
        hint={t(`activity:invites.${shown}Hint`)}
        value={shown}
        placeholder={t("activity:create.choose")}
        closeLabel={t("common:close")}
        disabled={locked}
        options={[...choices].reverse().map((option) => ({ value: option, label: t(`activity:invites.${option}`) }))}
        onChange={(next) => setValue("visibility", next as Visibility, { shouldDirty: true })}
      />
      {choices.length < VISIBILITIES.length && <AppText variant="muted">{t("activity:invites.widenOnly")}</AppText>}
    </>
  );
}

/** The numbers most hosts leave as they are. A check that fails here opens the part. */
function Advanced({ form, locked, minimum }: Props) {
  const { t } = useAppTranslation();
  const { control } = form;
  const { errors, submitCount } = form.formState;
  const wrong = Boolean(errors.min_players || errors.waitlist);
  const [open, setOpen] = useState(wrong);
  const [checked, setChecked] = useState(submitCount);
  if (checked !== submitCount) {
    setChecked(submitCount);
    if (wrong) setOpen(true);
  }
  return (
    <Disclosure title={t("activity:create.advanced")} open={open} onOpenChange={setOpen}>
      <FormNumberField control={control} name="min_players" label={t("activity:create.minPlayers")} hint={t("activity:create.minHint")} editable={!locked} onEdit={minimum?.onTyped} />
      <FormNumberField control={control} name="waitlist" label={t("activity:create.waitlist")} hint={t("activity:create.waitlistHint")} editable={!locked} />
    </Disclosure>
  );
}
