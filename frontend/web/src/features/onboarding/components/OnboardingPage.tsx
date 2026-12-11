import { zodResolver } from "@hookform/resolvers/zod";
import { MAX_INTERESTS, onboardingSchema, type OnboardingValues } from "@gatherx/schemas";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useController, useForm, useWatch } from "react-hook-form";
import { Navigate, useSearchParams } from "react-router";
import { Button } from "../../../components/ui/button";
import { Input } from "../../../components/ui/input";
import { Label } from "../../../components/ui/label";
import { AppError, errorKey } from "../../../lib/errors";
import { useAppTranslation } from "../../../lib/i18n";
import { isCategoryCode, useCategories } from "../../activities/api";
import { sessionKeys, useSession } from "../../auth/api";
import { FieldError } from "../../../components/ui/field-error";
import { AUTH_TITLE, AuthLayout } from "../../auth/components/AuthLayout";
import { safeNext } from "../../auth/next";
import { saveOnboarding, useRegions } from "../api";

/** Native select styled like the Input pill (ui-spec field). */
const SELECT =
  "h-12 w-full rounded-full border border-input bg-surface px-4 text-base text-text transition-colors hover:border-text-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-danger md:h-11";
const LEVELS = [1, 2, 3, 4, 5] as const;
/** 0 = no level chosen yet; the schema asks for 1 to 5 (nothing preselected, owner 2026-12-11). */
const NO_LEVEL = 0;

const byOrder = <T extends { sort_order: number }>(a: T, b: T) => a.sort_order - b.sort_order;

/**
 * /onboarding (T-W1.06): username, home area (state, then area) and 1 to 5 activities with a
 * level each. Saving sets the username, which ends onboarding; then on to ?next= or /.
 */
export function OnboardingPage() {
  const { t } = useAppTranslation();
  const client = useQueryClient();
  const session = useSession();
  const [params] = useSearchParams();
  const regions = useRegions();
  const categories = useCategories();
  const {
    register,
    handleSubmit,
    control,
    setValue,
    setError,
    formState: { errors },
  } = useForm<OnboardingValues>({
    resolver: zodResolver(onboardingSchema),
    defaultValues: { username: "", state_id: "", home_area_id: "", interests: [] },
  });
  // Registered before the interests controller: an error focuses the first field in this order.
  const usernameField = register("username");
  const stateField = register("state_id", { onChange: () => setValue("home_area_id", "") });
  const areaField = register("home_area_id");
  const { field: interests } = useController({ control, name: "interests" });
  const stateId = useWatch({ control, name: "state_id" });
  const save = useMutation({
    mutationFn: saveOnboarding,
    // The profile now has a username, so the redirect below takes over.
    onSuccess: (profile) => client.setQueryData(sessionKeys.session, profile),
    onError: (cause) => {
      if (cause instanceof AppError && cause.key === "errors:onboarding.usernameTaken") {
        setError("username", { message: cause.key }, { shouldFocus: true });
      }
    },
  });

  if (session.data?.username) return <Navigate replace to={safeNext(params.get("next"))} />;

  const states = (regions.data ?? []).filter((region) => region.level === "state").sort(byOrder);
  const areas = (regions.data ?? [])
    .filter((region) => region.level === "area" && region.parent_id === stateId)
    .sort(byOrder);
  const chosen = interests.value;
  const full = chosen.length >= MAX_INTERESTS;
  const listError = errors.interests?.message ?? errors.interests?.root?.message;
  const usernameTaken = errors.username?.message === "errors:onboarding.usernameTaken";

  function toggle(categoryId: string) {
    const without = chosen.filter((interest) => interest.category_id !== categoryId);
    interests.onChange(
      without.length < chosen.length
        ? without
        : [...chosen, { category_id: categoryId, self_skill: NO_LEVEL }],
    );
  }

  function setLevel(categoryId: string, level: number) {
    interests.onChange(
      chosen.map((interest) =>
        interest.category_id === categoryId ? { ...interest, self_skill: level } : interest,
      ),
    );
  }

  return (
    <AuthLayout>
      <h1 id="onboarding-title" className={AUTH_TITLE}>
        {t("onboarding:title")}
      </h1>
      <p className="text-text-muted">{t("onboarding:intro")}</p>
      <form
        onSubmit={handleSubmit(({ username, home_area_id, interests: picked }) =>
          save.mutate({ username, home_area_id, interests: picked }),
        )}
        noValidate
        aria-labelledby="onboarding-title"
        aria-busy={save.isPending}
        className="flex flex-col gap-6"
      >
        <div className="flex flex-col gap-2">
          <Label htmlFor="onboarding-username">{t("onboarding:username.label")}</Label>
          <Input
            id="onboarding-username"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={64}
            required
            aria-invalid={errors.username ? true : undefined}
            aria-describedby={
              errors.username
                ? "onboarding-username-note onboarding-username-error"
                : "onboarding-username-note"
            }
            {...usernameField}
          />
          <p id="onboarding-username-note" className="text-sm text-text-muted">
            {t("onboarding:username.note")}
          </p>
          <FieldError id="onboarding-username-error" message={errors.username?.message} />
        </div>

        <fieldset className="flex flex-col gap-3">
          <legend className="mb-2 font-semibold">{t("onboarding:area.legend")}</legend>
          {regions.isError ? (
            <p role="alert" className="text-sm text-danger">
              {t(errorKey(regions.error, "errors:onboarding.regionsFailed"))}
            </p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-2">
                <Label htmlFor="onboarding-state">{t("onboarding:area.state")}</Label>
                <select
                  id="onboarding-state"
                  className={SELECT}
                  disabled={regions.isPending}
                  aria-invalid={errors.state_id ? true : undefined}
                  aria-describedby={errors.state_id ? "onboarding-state-error" : undefined}
                  {...stateField}
                >
                  <option value="">{t("onboarding:area.choose")}</option>
                  {states.map((state) => (
                    <option key={state.id} value={state.id}>
                      {state.name}
                    </option>
                  ))}
                </select>
                <FieldError id="onboarding-state-error" message={errors.state_id?.message} />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="onboarding-area">{t("onboarding:area.area")}</Label>
                <select
                  id="onboarding-area"
                  className={SELECT}
                  disabled={!stateId}
                  aria-invalid={errors.home_area_id ? true : undefined}
                  aria-describedby={errors.home_area_id ? "onboarding-area-error" : undefined}
                  {...areaField}
                >
                  <option value="">{t("onboarding:area.choose")}</option>
                  {areas.map((area) => (
                    <option key={area.id} value={area.id}>
                      {area.name}
                    </option>
                  ))}
                </select>
                <FieldError id="onboarding-area-error" message={errors.home_area_id?.message} />
              </div>
            </div>
          )}
        </fieldset>

        <fieldset
          className="flex flex-col gap-3"
          aria-describedby={
            listError
              ? "onboarding-interests-note onboarding-interests-error"
              : "onboarding-interests-note"
          }
        >
          <legend className="mb-2 font-semibold">{t("onboarding:interests.legend")}</legend>
          <p id="onboarding-interests-note" className="text-sm text-text-muted">
            {t("onboarding:interests.note")}
          </p>
          {categories.isError && (
            <p role="alert" className="text-sm text-danger">
              {t(errorKey(categories.error, "errors:categories.loadFailed"))}
            </p>
          )}
          <ul className="flex flex-col gap-3">
            {(categories.data ?? []).map((category, index) => {
              const name = isCategoryCode(category.code)
                ? t(`categories:${category.code}`)
                : category.name;
              const position = chosen.findIndex((item) => item.category_id === category.id);
              const picked = position >= 0;
              const level = picked ? chosen[position].self_skill : NO_LEVEL;
              const levelError = picked
                ? errors.interests?.[position]?.self_skill?.message
                : undefined;
              const levelErrorId = `onboarding-level-${category.id}-error`;
              return (
                <li key={category.id} className="flex flex-col gap-2">
                  <label className="flex min-h-11 items-center gap-3">
                    <input
                      ref={index === 0 ? interests.ref : undefined}
                      type="checkbox"
                      className="size-5 accent-primary"
                      checked={picked}
                      disabled={!picked && full}
                      aria-invalid={listError ? true : undefined}
                      onChange={() => toggle(category.id)}
                    />
                    <span>{name}</span>
                  </label>
                  {picked && (
                    <fieldset
                      className="ml-8 flex flex-col gap-2"
                      aria-describedby={levelError ? levelErrorId : undefined}
                    >
                      <legend className="sr-only">
                        {t("onboarding:interests.level", { name })}
                      </legend>
                      <div className="flex flex-wrap gap-2">
                        {LEVELS.map((value) => (
                          <label
                            key={value}
                            className="flex min-h-11 cursor-pointer items-center gap-2 rounded-full border border-input px-3 text-sm has-checked:border-primary has-checked:bg-primary has-checked:text-primary-fg has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring"
                          >
                            <input
                              type="radio"
                              className="sr-only"
                              name={`level-${category.id}`}
                              value={value}
                              checked={level === value}
                              onChange={() => setLevel(category.id, value)}
                            />
                            {t(`onboarding:interests.levels.${value}`)}
                          </label>
                        ))}
                      </div>
                      <FieldError id={levelErrorId} message={levelError} />
                    </fieldset>
                  )}
                </li>
              );
            })}
          </ul>
          <FieldError id="onboarding-interests-error" message={listError} />
        </fieldset>

        <Button type="submit" loading={save.isPending} className="w-full">
          {save.isPending ? t("common:pleaseWait") : t("onboarding:action")}
        </Button>
      </form>
      {save.isError && !usernameTaken && (
        <p role="alert" className="text-sm text-danger">
          {t(errorKey(save.error, "errors:onboarding.saveFailed"))}
        </p>
      )}
    </AuthLayout>
  );
}
