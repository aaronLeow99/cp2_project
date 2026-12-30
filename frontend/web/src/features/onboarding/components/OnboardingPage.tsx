import { zodResolver } from "@hookform/resolvers/zod";
import { MAX_INTERESTS, onboardingSchema, type OnboardingValues } from "../../../lib/schemas";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useController, useForm } from "react-hook-form";
import { Navigate, useSearchParams } from "react-router";
import { Button } from "../../../components/ui/button";
import { Input } from "../../../components/ui/input";
import { Label } from "../../../components/ui/label";
import { AppError, errorKey } from "../../../lib/errors";
import { useAppTranslation } from "../../../lib/i18n";
import { isCategoryCode, useCategories } from "../../activities/api";
import { sessionKeys, useSession } from "../../auth/api";
import { FieldError } from "../../../components/ui/field-error";
import { AUTH_TITLE } from "../../../components/ui/auth-typography";
import { safeNext } from "../../auth/next";
import { saveOnboarding } from "../api";

const webOnboardingSchema = onboardingSchema.pick({ username: true, interests: true });
type WebOnboardingValues = Pick<OnboardingValues, "username" | "interests">;

/**
 * /onboarding (T-W1.06, ADR 0027): username and 1 to 5 activities (no region question and no
 * level: a participant gives a level per activity on joining, PR 6). Saving sets the username,
 * which ends onboarding; then on to ?next= or /.
 */
export function OnboardingPage() {
  const { t } = useAppTranslation();
  const client = useQueryClient();
  const session = useSession();
  const [params] = useSearchParams();
  const categories = useCategories();
  const {
    register,
    handleSubmit,
    control,
    setError,
    formState: { errors },
  } = useForm<WebOnboardingValues>({
    resolver: zodResolver(webOnboardingSchema),
    defaultValues: { username: "", interests: [] },
  });
  // Registered before the interests controller: an error focuses the first field in this order.
  const usernameField = register("username");
  const { field: interests } = useController({ control, name: "interests" });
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

  const chosen = interests.value;
  const full = chosen.length >= MAX_INTERESTS;
  const listError = errors.interests?.message ?? errors.interests?.root?.message;
  const usernameTaken = errors.username?.message === "errors:onboarding.usernameTaken";

  function toggle(categoryId: string) {
    const without = chosen.filter((interest) => interest.category_id !== categoryId);
    interests.onChange(
      without.length < chosen.length ? without : [...chosen, { category_id: categoryId }],
    );
  }

  return (
    <>
      <h1 id="onboarding-title" className={AUTH_TITLE}>
        {t("onboarding:title")}
      </h1>
      <p className="text-text-muted">{t("onboarding:intro")}</p>
      <form
        onSubmit={handleSubmit(({ username, interests: picked }) =>
          save.mutate({ username, interests: picked }),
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
          <p id="onboarding-username-note" className="text-body text-text-muted">
            {t("onboarding:username.note")}
          </p>
          <FieldError id="onboarding-username-error" message={errors.username?.message} />
        </div>

        <fieldset
          className="flex flex-col gap-3"
          aria-describedby={
            listError
              ? "onboarding-interests-note onboarding-interests-error"
              : "onboarding-interests-note"
          }
        >
          <legend className="mb-2 font-semibold">{t("onboarding:interests.legend")}</legend>
          <p id="onboarding-interests-note" className="text-body text-text-muted">
            {t("onboarding:interests.note")}
          </p>
          {categories.isError && (
            <p role="alert" className="text-body text-danger">
              {t(errorKey(categories.error, "errors:categories.loadFailed"))}
            </p>
          )}
          <ul className="flex flex-col gap-3">
            {(categories.data ?? []).map((category, index) => {
              const name = isCategoryCode(category.code)
                ? t(`categories:${category.code}`)
                : category.name;
              // An interest is a category only; levels are given per activity (PR 6).
              const picked = chosen.some((item) => item.category_id === category.id);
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
                </li>
              );
            })}
          </ul>
          <FieldError id="onboarding-interests-error" message={listError} />
        </fieldset>

        <Button type="submit" loading={save.isPending} className="w-full">
          {t("onboarding:action")}
        </Button>
      </form>
      {save.isError && !usernameTaken && (
        <p role="alert" className="text-body text-danger">
          {t(errorKey(save.error, "errors:onboarding.saveFailed"))}
        </p>
      )}
    </>
  );
}
