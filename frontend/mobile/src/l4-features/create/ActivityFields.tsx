// The fields of the Create and Edit forms, one component per step, after the web's CreateFields. The
// limits and messages come from the shared schema; the texts are the web's.
import { isCategoryCode } from "@gatherx/i18n/metadata";
import { toLocalInput } from "@gatherx/i18n/time";
import { useState } from "react";
import { Controller, useWatch, type UseFormReturn } from "react-hook-form";
import { Pressable, View } from "react-native";

import { useTheme } from "../../l0-foundations";
import { AppText } from "../../l1-controls";
import { CheckRow, Chip, DateField, FormNumberField, FormTextField, Select, TimeField } from "../../l2-compositions";
import { ACTIVITY_LEVELS } from "../../lib/activity-facts";
import type { TranslationKey } from "../../lib/errors";
import { useAppTranslation } from "../../lib/i18n";
import { CREATE_LIMITS, type CreateValues } from "../../lib/schemas";
import { useNow } from "../../lib/use-now";
import { CreateGear } from "../gear/GearInputs";
import { VISIBILITIES, type Visibility } from "../manage/patch";
import type { Category, Region } from "../onboarding/api";
import { useVenues, type Venue } from "./api";
import type { Step } from "./steps";

type Form = UseFormReturn<CreateValues>;
type Props = {
  form: Form;
  step: Step;
  categories: Category[];
  regions: Region[];
  /** The draft is on the server, or a change is being saved: nothing but the host's own seat changes. */
  locked: boolean;
  /** Set when editing: the category stays once published, and the seat, note and gear have other places. */
  editing?: { categoryLocked: boolean; visibilities: readonly Visibility[] };
};

const SUGGESTIONS = 4;
const byOrder = <T extends { sort_order: number }>(a: T, b: T) => a.sort_order - b.sort_order;

export function ActivityFields(props: Props) {
  if (props.step === 0) return <Idea {...props} />;
  if (props.step === 1) return <Place {...props} />;
  return <Spots {...props} />;
}

function useError(form: Form) {
  const { t } = useAppTranslation();
  return (name: keyof CreateValues) => {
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

function Place({ form, regions, locked }: Props) {
  const { t } = useAppTranslation();
  const { space } = useTheme();
  const error = useError(form);
  const { control, setValue } = form;
  const [areaId, venueId, venue] = useWatch({ control, name: ["area_id", "venue_id", "venue"] });
  const venues = useVenues(areaId).data ?? [];
  const today = toLocalInput(new Date(useNow(60_000))).slice(0, 10);
  // The state only narrows the areas; it is not part of the form.
  const [pickedState, setPickedState] = useState<string | null>(null);
  const stateId = pickedState ?? regions.find(({ id }) => id === areaId)?.parent_id ?? "";
  const states = regions.filter(({ level }) => level === "state").sort(byOrder);
  const areas = regions.filter(({ level, parent_id }) => level === "area" && parent_id === stateId).sort(byOrder);

  function pickVenue(match: Venue) {
    setValue("venue", match.name, { shouldDirty: true, shouldValidate: true });
    setValue("venue_id", match.id, { shouldDirty: true });
    setValue("address", match.address, { shouldDirty: true, shouldValidate: true });
  }
  /** A typed name that is one of the user's venues reuses it with its saved address. */
  function matchVenue(name: string) {
    const match = venues.find((saved) => saved.name.toLowerCase() === name.trim().toLowerCase());
    if (match) pickVenue(match);
    else setValue("venue_id", "", { shouldDirty: true });
  }
  const typed = venue.trim().toLowerCase();
  const suggestions = locked || venueId ? [] : venues.filter(({ name }) => name.toLowerCase().includes(typed)).slice(0, SUGGESTIONS);

  return (
    <>
      <Controller
        control={control}
        name="date"
        render={({ field }) => (
          <DateField label={t("activity:create.date")} value={field.value} min={today} placeholder={t("activity:create.choose")} disabled={locked} error={error("date")} onChange={field.onChange} />
        )}
      />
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
            setValue("venue_id", "", { shouldDirty: true });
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
              onChange={(next) => {
                if (next !== field.value) setValue("venue_id", "", { shouldDirty: true });
                field.onChange(next);
              }}
            />
          )}
        />
      </View>
      <View style={{ gap: space.sm }}>
        <FormTextField
          control={control}
          name="venue"
          onEdit={matchVenue}
          label={t("activity:create.venue")}
          hint={t(venueId ? "activity:create.savedVenue" : "activity:create.venueHint")}
          autoComplete="off"
          editable={!locked}
        />
        {suggestions.map((saved) => (
          <Suggestion key={saved.id} venue={saved} onPress={() => pickVenue(saved)} />
        ))}
      </View>
      <FormTextField control={control} name="address" label={t("activity:create.address")} hint={t("activity:create.addressNote")} multiline editable={!locked} readOnly={venueId && !locked ? true : undefined} />
    </>
  );
}

function Suggestion({ venue, onPress }: { venue: Venue; onPress: () => void }) {
  const { colors, radius, space } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 48,
        justifyContent: "center",
        paddingHorizontal: space.lg,
        paddingVertical: space.sm,
        borderRadius: radius.md,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: pressed ? colors.primarySoft : colors.surface,
      })}
    >
      <AppText variant="label">{venue.name}</AppText>
      <AppText variant="muted" numberOfLines={1}>{venue.address}</AppText>
    </Pressable>
  );
}

function Spots({ form, locked, editing }: Props) {
  const { t } = useAppTranslation();
  const { space } = useTheme();
  const error = useError(form);
  const { control, setValue } = form;
  const [paid, gear, visibility] = useWatch({ control, name: ["paid", "gear_items", "visibility"] });
  const shown = visibility ?? "public";
  const choices = editing?.visibilities ?? VISIBILITIES;
  const playError = error("host_plays");
  return (
    <>
      <FormNumberField control={control} name="max_players" label={t("activity:create.maxPlayers")} hint={t("activity:create.maxHint")} editable={!locked} />
      <View style={{ flexDirection: "row", gap: space.md }}>
        <FormNumberField control={control} name="min_players" label={t("activity:create.minPlayers")} editable={!locked} />
        <FormNumberField control={control} name="waitlist" label={t("activity:create.waitlist")} hint={t("activity:create.waitlistHint")} editable={!locked} />
      </View>
      {/* Not locked: the seat is chosen when publishing, so it can still change. */}
      {!editing && (
        <Controller
          control={control}
          name="host_plays"
          render={({ field }) => (
            <View>
              <CheckRow
                label={t("activity:create.hostPlays")}
                checked={field.value}
                onPress={() => {
                  field.onChange(!field.value);
                  form.clearErrors("host_plays");
                }}
              />
              {playError && <AppText variant="error" accessibilityLiveRegion="polite">{playError}</AppText>}
            </View>
          )}
        />
      )}
      <View style={{ gap: space.sm }}>
        <AppText variant="label">{t("activity:create.price")}</AppText>
        <View accessibilityRole="radiogroup" accessibilityLabel={t("activity:create.price")} style={{ flexDirection: "row", gap: space.sm }}>
          {([false, true] as const).map((value) => (
            <Chip
              key={String(value)}
              label={t(value ? "activity:create.paid" : "activity:create.free")}
              selected={paid === value}
              onPress={() => !locked && setValue("paid", value, { shouldDirty: true, shouldValidate: form.formState.isSubmitted })}
            />
          ))}
        </View>
      </View>
      {paid && (
        <>
          <FormTextField control={control} name="fee" label={t("activity:create.fee")} hint={t("activity:create.feeHint")} keyboardType="decimal-pad" editable={!locked} />
          {!editing && (
            <FormTextField control={control} name="payment_note" label={t("activity:create.paymentNote")} hint={t("activity:create.paymentNoteHint")} multiline editable={!locked} />
          )}
        </>
      )}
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
      {!editing && <CreateGear items={gear ?? []} disabled={locked} onChange={(items) => setValue("gear_items", items, { shouldDirty: true })} />}
    </>
  );
}
