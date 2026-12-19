import { CREATE_LIMITS, type CreateValues } from "../../../lib/schemas";
import type { ReactNode } from "react";
import { useWatch, type FieldPath, type UseFormReturn } from "react-hook-form";
import { FieldError } from "../../../components/ui/field-error";
import { Input, Textarea } from "../../../components/ui/input";
import { Label } from "../../../components/ui/label";
import { cn } from "../../../lib/cn";
import { useAppTranslation } from "../../../lib/i18n";
import { isCategoryCode, type Category } from "../../activities/api";
import type { Region } from "../../onboarding/api";
import type { Venue } from "../api";

/** Native select styled like the Input pill (ui-spec field), as on /onboarding. */
const SELECT =
  "h-12 w-full rounded-full border border-input bg-surface px-4 text-base text-text transition-colors hover:border-text-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-danger md:h-11";
const LEVELS = [1, 2, 3, 4, 5] as const;
const byOrder = <T extends { sort_order: number }>(a: T, b: T) => a.sort_order - b.sort_order;

type Form = UseFormReturn<CreateValues>;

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
  name: Extract<FieldPath<CreateValues>, keyof CreateValues>;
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
        <p id={`create-${name}-hint`} className="text-sm text-text-muted">
          {hint}
        </p>
      )}
      <FieldError id={`create-${name}-error`} message={error} />
    </div>
  );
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
      className="flex min-w-0 flex-col gap-5 rounded-xl border border-glass-edge bg-surface p-5 md:p-6"
    >
      <legend className="float-left mb-1 flex w-full items-baseline gap-3">
        <span aria-hidden="true" className="font-display text-sm text-text-muted">
          {number}
        </span>
        <span className="font-display text-lg font-semibold">{title}</span>
      </legend>
      {children}
    </fieldset>
  );
}

/** Sections 01 and 02: what the activity is, when and where. Locked once the draft is saved. */
export function IdeaAndPlace({
  form,
  categories,
  regions,
  venues,
  today,
  locked,
  categoryLocked = false,
  compactSkillRange = false,
}: {
  form: Form;
  categories: Category[];
  regions: Region[];
  venues: Venue[];
  today: string;
  locked: boolean;
  categoryLocked?: boolean;
  compactSkillRange?: boolean;
}) {
  const { t } = useAppTranslation();
  const { register, setValue, control } = form;
  const [venueId, areaId] = useWatch({ control, name: ["venue_id", "area_id"] });
  const states = regions.filter((region) => region.level === "state").sort(byOrder);
  const areas = (state: string) =>
    regions.filter((region) => region.level === "area" && region.parent_id === state).sort(byOrder);

  /** A typed name that matches one of the user's venues reuses it with its saved address. */
  function pickVenue(name: string) {
    const match = venues.find((venue) => venue.name.toLowerCase() === name.trim().toLowerCase());
    setValue("venue_id", match?.id ?? "");
    if (match) setValue("address", match.address, { shouldValidate: true });
  }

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
            <select
              {...aria}
              className={SELECT}
              required
              {...register("category_id")}
              disabled={categoryLocked}
            >
              <option value="">{t("activity:create.choose")}</option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {isCategoryCode(category.code) ? t(`categories:${category.code}`) : category.name}
                </option>
              ))}
            </select>
          )}
        </Field>
        <div
          className={cn(
            "grid sm:grid-cols-2",
            compactSkillRange ? "grid-cols-2 gap-3 sm:gap-5" : "gap-5",
          )}
        >
          {(["skill_min", "skill_max"] as const).map((name) => (
            <Field
              key={name}
              form={form}
              name={name}
              label={t(
                name === "skill_min" ? "activity:create.skillMin" : "activity:create.skillMax",
              )}
            >
              {(aria) => (
                <select {...aria} className={SELECT} {...register(name, { valueAsNumber: true })}>
                  {LEVELS.map((level) => (
                    <option key={level} value={level}>
                      {t("activity:facts.levelOne", { level })}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          ))}
        </div>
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
        <div className="grid gap-5 sm:grid-cols-3">
          <Field form={form} name="date" label={t("activity:create.date")}>
            {(aria) => <Input {...aria} type="date" min={today} required {...register("date")} />}
          </Field>
          <Field form={form} name="start" label={t("activity:create.start")}>
            {(aria) => <Input {...aria} type="time" required {...register("start")} />}
          </Field>
          <Field form={form} name="end" label={t("activity:create.end")}>
            {(aria) => <Input {...aria} type="time" required {...register("end")} />}
          </Field>
        </div>
        <p className="text-sm text-text-muted">{t("activity:create.timeNote")}</p>
        <Field form={form} name="area_id" label={t("activity:create.area")}>
          {(aria) => (
            <select
              {...aria}
              className={SELECT}
              required
              {...register("area_id", {
                onChange: () => {
                  setValue("venue_id", "");
                },
              })}
            >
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
            </select>
          )}
        </Field>
        <Field
          form={form}
          name="venue"
          label={t("activity:create.venue")}
          hint={t(venueId ? "activity:create.savedVenue" : "activity:create.venueHint")}
        >
          {(aria) => (
            <>
              <Input
                {...aria}
                list={areaId ? "create-venues" : undefined}
                autoComplete="off"
                required
                {...register("venue", { onChange: (event) => pickVenue(event.target.value) })}
              />
              <datalist id="create-venues">
                {venues.map((venue) => (
                  <option key={venue.id} value={venue.name} />
                ))}
              </datalist>
            </>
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
              readOnly={Boolean(venueId)}
              required
              {...register("address")}
            />
          )}
        </Field>
      </Section>
    </>
  );
}

/** Section 03: spots, the host's own seat and the price. */
export function SpotsAndFee({
  form,
  locked,
  editing = false,
}: {
  form: Form;
  locked: boolean;
  editing?: boolean;
}) {
  const { t } = useAppTranslation();
  const { register, control } = form;
  const paid = useWatch({ control, name: "paid" });
  const playError = form.formState.errors.host_plays?.message;
  const numbers = { valueAsNumber: true } as const;
  return (
    <Section number="03" title={t("activity:create.sections.spots")}>
      <fieldset disabled={locked} className="flex min-w-0 flex-col gap-5">
        <div className="grid gap-5 sm:grid-cols-3">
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
                {...register("max_players", numbers)}
              />
            )}
          </Field>
          <Field form={form} name="min_players" label={t("activity:create.minPlayers")}>
            {(aria) => (
              <Input
                {...aria}
                type="number"
                inputMode="numeric"
                min={1}
                {...register("min_players", numbers)}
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
                {...register("waitlist", numbers)}
              />
            )}
          </Field>
        </div>
      </fieldset>
      {/* Outside the lock: the seat is chosen at publish time, so it stays editable. */}
      {!editing && (
        <div className="flex flex-col gap-2">
          <label className="flex min-h-11 items-center gap-3">
            <input
              type="checkbox"
              id="create-host_plays"
              className="size-5 accent-primary"
              aria-invalid={playError ? true : undefined}
              aria-describedby={playError ? "create-host_plays-error" : undefined}
              {...register("host_plays")}
            />
            <span>{t("activity:create.hostPlays")}</span>
          </label>
          <FieldError id="create-host_plays-error" message={playError} />
        </div>
      )}
      <fieldset disabled={locked} className="flex min-w-0 flex-col gap-5">
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-sm font-medium">{t("activity:create.price")}</legend>
          <div className="flex flex-wrap gap-3">
            {([false, true] as const).map((value) => (
              <label key={String(value)} className="flex min-h-11 items-center gap-2">
                <input
                  type="radio"
                  name="create-price"
                  className="size-5 accent-primary"
                  checked={paid === value}
                  onChange={() =>
                    form.setValue("paid", value, {
                      shouldDirty: true,
                      shouldValidate: form.formState.isSubmitted,
                    })
                  }
                />
                <span>{t(value ? "activity:create.paid" : "activity:create.free")}</span>
              </label>
            ))}
          </div>
        </fieldset>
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
            {!editing && (
              <Field
                form={form}
                name="payment_note"
                label={t("activity:create.paymentNote")}
                hint={t("activity:create.paymentNoteHint")}
              >
                {(aria) => <Textarea {...aria} rows={2} {...register("payment_note")} />}
              </Field>
            )}
          </div>
        )}
      </fieldset>
    </Section>
  );
}
