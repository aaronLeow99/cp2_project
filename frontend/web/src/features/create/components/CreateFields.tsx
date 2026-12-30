import { CREATE_LIMITS, teamsPossible, type WebFormValues } from "../../../lib/schemas";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
  type Ref,
} from "react";
import { useController, useWatch, type FieldPath, type UseFormReturn } from "react-hook-form";
import { Disclosure } from "../../../components/ui/disclosure";
import { FieldError } from "../../../components/ui/field-error";
import { Input, Textarea } from "../../../components/ui/input";
import { Label } from "../../../components/ui/label";
import { Segmented } from "../../../components/ui/segmented";
import { Switch } from "../../../components/ui/switch";
import { cn } from "../../../lib/cn";
import { useAppTranslation } from "../../../lib/i18n";
import { isCategoryCode, useTagCatalogue, type Category } from "../../activities/api";
import { ACTIVITY_LEVELS } from "../../activities/activity-facts";
import type { Region } from "../../onboarding/api";
import { EMPTY_VALUES, usualMinimum } from "../draft";
import { PlaceField } from "./PlaceField";

/** Native select styled like the Input pill (ui-spec field), as on /onboarding. */
const SELECT =
  "h-12 w-full rounded-full border border-input bg-surface px-4 text-body text-text transition-colors hover:border-text-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-danger md:h-11";
const byOrder = <T extends { sort_order: number }>(a: T, b: T) => a.sort_order - b.sort_order;

type Form = UseFormReturn<WebFormValues>;

/** The ids a field's aria-describedby lists: its hint, then its error. */
function describedBy(name: string, hint: boolean, error: boolean): string | undefined {
  const ids = [hint && `create-${name}-hint`, error && `create-${name}-error`].filter(Boolean);
  return ids.length ? ids.join(" ") : undefined;
}

function Field({
  form,
  name,
  label,
  hint,
  className,
  children,
}: {
  form: Form;
  name: Extract<FieldPath<WebFormValues>, keyof WebFormValues>;
  label: string;
  hint?: string;
  className?: string;
  children: (aria: {
    id: string;
    "aria-invalid": true | undefined;
    "aria-describedby": string | undefined;
  }) => ReactNode;
}) {
  const error = form.formState.errors[name]?.message;
  return (
    <div className={cn("flex min-w-0 flex-col gap-2", className)}>
      <Label htmlFor={`create-${name}`}>{label}</Label>
      {children({
        id: `create-${name}`,
        "aria-invalid": error ? true : undefined,
        "aria-describedby": describedBy(name, Boolean(hint), Boolean(error)),
      })}
      {hint && (
        <p id={`create-${name}-hint`} className="text-body text-text-muted">
          {hint}
        </p>
      )}
      <FieldError id={`create-${name}-error`} message={error} />
    </div>
  );
}

/**
 * A select whose options come from the server. The form's value is set again when they arrive: a
 * registered select would stay on "Select…" in a restored draft, and leaving it would save that.
 */
function LoadedSelect({
  form,
  name,
  ...props
}: { form: Form; name: "category_id" | "area_id" } & Omit<ComponentProps<"select">, "form">) {
  const { field } = useController({ control: form.control, name });
  return <select className={SELECT} required {...props} {...field} />;
}

/** A numbered section of the form (refined-mono Create: 01, 02, 03). */
function Section({
  number,
  title,
  disabled,
  children,
}: {
  number: string;
  title: string;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <fieldset
      disabled={disabled}
      className="flex min-w-0 flex-col gap-5 rounded-lg border border-glass-edge bg-surface p-5 md:p-6"
    >
      <legend className="float-left mb-1 flex w-full items-baseline gap-3">
        <span aria-hidden="true" className="text-body text-text-muted">
          {number}
        </span>
        <span className="text-h3">{title}</span>
      </legend>
      {children}
    </fieldset>
  );
}

/** The day `count` days after a `YYYY-MM-DD` day. */
function daysAfter(day: string, count: number): string {
  const next = new Date(`${day}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + count);
  return next.toISOString().slice(0, 10);
}

/** Today, Tomorrow or another day. The form keeps only the date itself. */
function DateField({ form, today }: { form: Form; today: string }) {
  const { t } = useAppTranslation();
  const { field, fieldState } = useController({ control: form.control, name: "date" });
  const [picking, setPicking] = useState(false);
  const tomorrow = daysAfter(today, 1);
  const last = daysAfter(today, CREATE_LIMITS.aheadDays);
  // An activity that already lies later keeps its day: the limit is for a new start only.
  const saved = form.formState.defaultValues?.date ?? "";
  const other = field.value !== "" && field.value !== today && field.value !== tomorrow;
  const choice =
    picking || other
      ? "pick"
      : field.value === today
        ? "today"
        : field.value === tomorrow
          ? "tomorrow"
          : "";
  const error = fieldState.error?.message;
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <Segmented
        legend={t("activity:create.day")}
        name="create-day"
        value={choice}
        invalid={Boolean(error)}
        describedBy={error ? "create-date-error" : undefined}
        firstRef={choice === "pick" ? undefined : field.ref}
        options={[
          { value: "today", label: t("activity:create.today") },
          { value: "tomorrow", label: t("activity:create.tomorrow") },
          { value: "pick", label: t("activity:create.pickDate") },
        ]}
        onChange={(value) => {
          setPicking(value === "pick");
          if (value !== "pick") field.onChange(value === "today" ? today : tomorrow);
        }}
      />
      {choice === "pick" && (
        <Input
          id="create-date"
          type="date"
          min={today}
          max={saved > last ? saved : last}
          required
          aria-label={t("activity:create.date")}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "create-date-error" : undefined}
          className="sm:max-w-60"
          {...field}
          onChange={(event) => {
            // Stay here also when the chosen day happens to be today.
            setPicking(true);
            field.onChange(event);
          }}
        />
      )}
      <FieldError id="create-date-error" message={error} />
    </div>
  );
}

/** Sections 01 and 02: what the activity is, when and where. Locked once the draft is saved. */
export function IdeaAndPlace({
  form,
  account,
  homeArea,
  categories,
  regions,
  today,
  locked,
  categoryLocked = false,
}: {
  form: Form;
  account: string;
  /** Its venues are offered first while no area is chosen. */
  homeArea?: string | null;
  categories: Category[];
  regions: Region[];
  today: string;
  locked: boolean;
  categoryLocked?: boolean;
}) {
  const { t } = useAppTranslation();
  const { register, getValues, setValue } = form;
  const [tags, categoryId] = useWatch({ control: form.control, name: ["tags", "category_id"] });
  const catalogue = useTagCatalogue(tags.length > 0).data;
  const category = categories.find(({ id }) => id === categoryId)?.code;
  // Another category has other tags: only those that also go with it stay. Until the catalogue is
  // there nobody knows which, so all of them stay; a draft from the device is checked here too.
  useEffect(() => {
    if (!catalogue || !category) return;
    const fits = (tag: string) =>
      catalogue.some(({ code, categories }) => code === tag && categories.includes(category));
    const chosen = getValues("tags");
    if (!chosen.every(fits)) setValue("tags", chosen.filter(fits), { shouldDirty: true });
  }, [catalogue, category, getValues, setValue]);
  const states = regions.filter((region) => region.level === "state").sort(byOrder);
  const areas = (state: string) =>
    regions.filter((region) => region.level === "area" && region.parent_id === state).sort(byOrder);

  return (
    <>
      <Section number="01" title={t("activity:create.sections.idea")} disabled={locked}>
        <Field
          form={form}
          name="title"
          label={t("activity:create.title")}
          hint={t("activity:create.titleHint")}
        >
          {(aria) => (
            <Input {...aria} maxLength={CREATE_LIMITS.title.max} required {...register("title")} />
          )}
        </Field>
        <Field form={form} name="category_id" label={t("activity:create.category")}>
          {(aria) => (
            <LoadedSelect {...aria} form={form} name="category_id" disabled={categoryLocked}>
              <option value="">{t("activity:create.choose")}</option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {isCategoryCode(category.code) ? t(`categories:${category.code}`) : category.name}
                </option>
              ))}
            </LoadedSelect>
          )}
        </Field>
        <Field
          form={form}
          name="level"
          label={t("activity:create.level")}
          hint={t("activity:create.levelHint")}
        >
          {(aria) => (
            <select {...aria} className={SELECT} {...register("level")}>
              {ACTIVITY_LEVELS.map((level) => (
                <option key={level} value={level}>
                  {t(`common:levels.${level}`)}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field
          form={form}
          name="description"
          label={t("activity:create.description")}
          hint={t("activity:create.descriptionHint")}
        >
          {(aria) => (
            <Textarea
              {...aria}
              rows={4}
              maxLength={CREATE_LIMITS.description}
              {...register("description")}
            />
          )}
        </Field>
      </Section>

      <Section number="02" title={t("activity:create.sections.when")} disabled={locked}>
        <DateField form={form} today={today} />
        <div className="grid gap-5 sm:grid-cols-2">
          <Field form={form} name="start" label={t("activity:create.start")}>
            {(aria) => <Input {...aria} type="time" required {...register("start")} />}
          </Field>
          <Field form={form} name="end" label={t("activity:create.end")}>
            {(aria) => <Input {...aria} type="time" required {...register("end")} />}
          </Field>
        </div>
        <p className="text-body text-text-muted">{t("activity:create.timeNote")}</p>
        <PlaceField form={form} account={account} homeArea={homeArea} regions={regions}>
          <Field form={form} name="area_id" label={t("activity:create.area")}>
            {(aria) => (
              <LoadedSelect {...aria} form={form} name="area_id">
                <option value="">{t("activity:create.choose")}</option>
                {states.map((state) => (
                  <optgroup key={state.id} label={state.name}>
                    {areas(state.id).map((area) => (
                      <option key={area.id} value={area.id}>
                        {area.name}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </LoadedSelect>
            )}
          </Field>
          <Field
            form={form}
            name="address"
            label={t("activity:create.address")}
            hint={t("activity:create.addressNote")}
          >
            {(aria) => (
              <Textarea
                {...aria}
                rows={2}
                maxLength={CREATE_LIMITS.address}
                required
                {...register("address")}
              />
            )}
          </Field>
        </PlaceField>
        <Field
          form={form}
          name="meeting_point"
          label={t("activity:create.meetingPoint")}
          hint={t("activity:create.meetingPointHint")}
        >
          {(aria) => (
            <Input
              {...aria}
              maxLength={CREATE_LIMITS.meetingPoint}
              autoComplete="off"
              {...register("meeting_point")}
            />
          )}
        </Field>
      </Section>
    </>
  );
}

/** One line with a switch at the end. */
function SwitchRow({
  id,
  label,
  hint,
  ...control
}: {
  id: string;
  label: string;
  hint: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  error?: string;
  switchRef?: Ref<HTMLButtonElement>;
}) {
  const labelId = useId();
  const { error, switchRef, ...rest } = control;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-3">
        <div className="flex min-w-0 flex-1 flex-col">
          <span id={labelId} className="text-label">
            {label}
          </span>
          <span id={`${id}-hint`} className="text-body text-text-muted">
            {hint}
          </span>
        </div>
        <Switch
          id={id}
          ref={switchRef}
          aria-labelledby={labelId}
          aria-describedby={cn(`${id}-hint`, error && `${id}-error`)}
          {...rest}
        />
      </div>
      <FieldError id={`${id}-error`} message={error} />
    </div>
  );
}

const WAITLIST = EMPTY_VALUES.waitlist;

/**
 * Section 03: spots, teams, the host's own seat, the waitlist and the price. With `minimumFollows`
 * the folded minimum follows a smaller group; a minimum the host typed stays. Teams are offered
 * only where they are possible (ADR 0030); the switch keeps its place when they become so again.
 */
export function SpotsAndFee({
  form,
  locked,
  asksLevel,
  editing = false,
  minimumFollows = false,
}: {
  form: Form;
  locked: boolean;
  /** The chosen category's `asks_level`. */
  asksLevel: boolean | undefined;
  editing?: boolean;
  minimumFollows?: boolean;
}) {
  const { t } = useAppTranslation();
  const { register, control, setValue, getValues } = form;
  const [paid, waitlist, spots, teams] = useWatch({
    control,
    name: ["paid", "waitlist", "max_players", "teams_enabled"],
  });
  const teamsOffered = teamsPossible(asksLevel, spots);
  const plays = useController({ control, name: "host_plays" });
  const placesBefore = useRef(WAITLIST);
  return (
    <Section number="03" title={t("activity:create.sections.spots")}>
      <fieldset disabled={locked} className="flex min-w-0 flex-col gap-5">
        <Field
          form={form}
          name="max_players"
          label={t("activity:create.maxPlayers")}
          hint={t("activity:create.maxHint")}
        >
          {(aria) => (
            <Input
              {...aria}
              type="number"
              inputMode="numeric"
              min={CREATE_LIMITS.spots.min}
              max={CREATE_LIMITS.spots.max}
              className="sm:max-w-60"
              {...register("max_players", {
                valueAsNumber: true,
                onChange: () => {
                  if (minimumFollows)
                    setValue("min_players", usualMinimum(getValues("max_players")), {
                      shouldDirty: true,
                    });
                },
              })}
            />
          )}
        </Field>
        {teamsOffered && (
          <SwitchRow
            id="create-teams"
            label={t("activity:create.teams")}
            hint={t("activity:create.teamsHint")}
            checked={teams}
            onCheckedChange={(on) => setValue("teams_enabled", on, { shouldDirty: true })}
          />
        )}
        {editing && form.formState.defaultValues?.teams_enabled && !teamsOffered && (
          <p role="status" className="text-body">
            {t("activity:create.teamsOff")}
          </p>
        )}
      </fieldset>
      {/* Outside the lock: the seat is chosen at publish time, so it stays editable. */}
      {!editing && (
        <SwitchRow
          id="create-host_plays"
          label={t("activity:create.joining")}
          hint={t("activity:create.joiningHint")}
          checked={plays.field.value}
          onCheckedChange={plays.field.onChange}
          switchRef={plays.field.ref}
          error={plays.fieldState.error?.message}
        />
      )}
      <fieldset disabled={locked} className="flex min-w-0 flex-col gap-5">
        <SwitchRow
          id="create-waitlist-on"
          label={t("activity:create.waitlistOn")}
          hint={t("activity:create.waitlistOnHint")}
          checked={waitlist !== 0}
          onCheckedChange={(on) => {
            if (!on) placesBefore.current = getValues("waitlist") || WAITLIST;
            setValue("waitlist", on ? placesBefore.current : 0, {
              shouldDirty: true,
              shouldValidate: form.formState.isSubmitted,
            });
          }}
        />
        <Segmented
          legend={t("activity:create.price")}
          name="create-price"
          value={paid ? "paid" : "free"}
          options={[
            { value: "free", label: t("activity:create.free") },
            { value: "paid", label: t("activity:create.paid") },
          ]}
          onChange={(value) =>
            setValue("paid", value === "paid", {
              shouldDirty: true,
              shouldValidate: form.formState.isSubmitted,
            })
          }
        />
        {paid && (
          <div className="grid gap-5 sm:grid-cols-[12rem_minmax(0,1fr)]">
            <Field
              form={form}
              name="fee"
              label={t("activity:create.fee")}
              hint={t("activity:create.feeHint")}
            >
              {(aria) => <Input {...aria} inputMode="decimal" {...register("fee")} />}
            </Field>
            <Field
              form={form}
              name="payment_note"
              label={t("activity:create.paymentNote")}
              hint={t("activity:create.paymentNoteHint")}
            >
              {(aria) => (
                <Textarea
                  {...aria}
                  rows={2}
                  maxLength={CREATE_LIMITS.paymentNote}
                  {...register("payment_note")}
                />
              )}
            </Field>
          </div>
        )}
      </fieldset>
    </Section>
  );
}

/** The numbers most hosts leave as they are: the minimum to go ahead and the waitlist places. */
export function AdvancedSettings({
  form,
  locked,
  open,
  onOpenChange,
  onMinimumTyped,
}: {
  form: Form;
  locked: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onMinimumTyped?: () => void;
}) {
  const { t } = useAppTranslation();
  const { register } = form;
  return (
    <Disclosure title={t("activity:create.advanced")} open={open} onOpenChange={onOpenChange}>
      <fieldset disabled={locked} className="grid min-w-0 gap-5 sm:grid-cols-2">
        <Field
          form={form}
          name="min_players"
          label={t("activity:create.minPlayers")}
          hint={t("activity:create.minHint")}
        >
          {(aria) => (
            <Input
              {...aria}
              type="number"
              inputMode="numeric"
              min={1}
              {...register("min_players", { valueAsNumber: true, onChange: onMinimumTyped })}
            />
          )}
        </Field>
        <Field
          form={form}
          name="waitlist"
          label={t("activity:create.waitlist")}
          hint={t("activity:create.waitlistHint")}
        >
          {(aria) => (
            <Input
              {...aria}
              type="number"
              inputMode="numeric"
              min={CREATE_LIMITS.waitlist.min}
              max={CREATE_LIMITS.waitlist.max}
              {...register("waitlist", { valueAsNumber: true })}
            />
          )}
        </Field>
      </fieldset>
    </Disclosure>
  );
}
