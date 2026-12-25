import { zodResolver } from "@hookform/resolvers/zod";
import { matchLocale } from "@gatherx/i18n/metadata";
import { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { Button } from "../../../components/ui/button";
import { FieldError } from "../../../components/ui/field-error";
import { Input } from "../../../components/ui/input";
import { Label } from "../../../components/ui/label";
import { AppError, errorKey } from "../../../lib/errors";
import { useAppTranslation } from "../../../lib/i18n";
import { onboardingSchema, type OnboardingValues } from "../../../lib/schemas";
import { formatDateTime } from "../../../lib/time";
import { useSession } from "../../auth/api";
import { useChangeUsername } from "../api";
import { SettingsSection } from "./SettingsSection";

const usernameSchema = onboardingSchema.pick({ username: true });
type UsernameValues = Pick<OnboardingValues, "username">;

const TAKEN = "errors:onboarding.usernameTaken";

/** The email (read-only) and the username, which may change once every 30 days (D-39). */
export function AccountInformation() {
  const { t, i18n } = useAppTranslation();
  const session = useSession().data;
  const change = useChangeUsername();
  const [openedAt] = useState(Date.now);
  const changeableAt = session?.username_changeable_at;
  const waiting = Boolean(changeableAt && Date.parse(changeableAt) > openedAt);
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors },
  } = useForm<UsernameValues>({
    resolver: zodResolver(usernameSchema),
    defaultValues: { username: "" },
  });

  // The form goes away after a change, so the focus moves to the message that takes its place.
  const done = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (change.isSuccess) done.current?.focus();
  }, [change.isSuccess]);

  const submit = handleSubmit(({ username }) => {
    if (change.isPending) return;
    change.mutate(username, {
      onSuccess: () => reset(),
      onError: (cause) => {
        if (cause instanceof AppError && cause.key === TAKEN)
          setError("username", { message: cause.key }, { shouldFocus: true });
      },
    });
  });
  const failed = change.isError && errorKey(change.error, "settings:username.failed");

  return (
    <SettingsSection
      title={t("settings:account.info")}
      intro={t("settings:account.infoIntro")}
      focusOnOpen
    >
      <dl className="grid gap-3 rounded-md border border-border p-4">
        <div className="flex flex-col gap-0.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
          <dt className="text-label text-text-muted">{t("settings:account.email")}</dt>
          <dd className="flex min-w-0 flex-wrap items-center gap-2 text-body">
            <span className="break-all">{session?.email || t("settings:account.none")}</span>
            {session && (
              <span className="rounded-full bg-surface-muted px-2.5 py-0.5 text-small text-text-muted">
                {t(
                  session.email_verified
                    ? "settings:account.verified"
                    : "settings:account.unverified",
                )}
              </span>
            )}
          </dd>
        </div>
        <div className="flex flex-col gap-0.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
          <dt className="text-label text-text-muted">{t("settings:account.username")}</dt>
          <dd className="min-w-0 break-words text-body">
            {session?.username ? `@${session.username}` : t("settings:account.none")}
          </dd>
        </div>
      </dl>
      <p className="max-w-prose text-body text-text-muted">{t("settings:username.rule")}</p>
      {change.isSuccess && (
        <p
          ref={done}
          role="status"
          tabIndex={-1}
          className="text-body text-success focus:outline-none"
        >
          {t("settings:username.changed", { username: change.data.username ?? "" })}
        </p>
      )}
      {changeableAt && waiting ? (
        <p className="text-body font-semibold">
          {t("settings:username.wait", {
            date: formatDateTime(changeableAt, matchLocale(i18n.languages)),
          })}
        </p>
      ) : (
        <form onSubmit={submit} noValidate className="flex max-w-md flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="new-username">{t("settings:username.new")}</Label>
            <Input
              id="new-username"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              maxLength={64}
              required
              aria-invalid={errors.username ? true : undefined}
              aria-describedby={
                errors.username ? "new-username-note new-username-error" : "new-username-note"
              }
              {...register("username")}
            />
            <p id="new-username-note" className="text-body text-text-muted">
              {t("settings:username.note")}
            </p>
            <FieldError id="new-username-error" message={errors.username?.message} />
          </div>
          <Button type="submit" aria-busy={change.isPending} className="self-start">
            {t("settings:username.save")}
          </Button>
        </form>
      )}
      {failed && failed !== TAKEN && (
        <p role="alert" className="text-body text-danger">
          {t(failed)}
        </p>
      )}
    </SettingsSection>
  );
}
