import { useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link, Navigate, useSearchParams } from "react-router";
import { Button } from "../../../components/ui/button";
import { Input } from "../../../components/ui/input";
import { Label } from "../../../components/ui/label";
import { errorKey } from "../../../lib/errors";
import { useAppTranslation, type TranslationKey } from "../../../lib/i18n";
import { register, sessionKeys, signIn, useSession } from "../api";
import { safeNext } from "../next";
import { AUTH_TITLE, AuthLayout, TEXT_LINK } from "./AuthLayout";

/**
 * Sign in or register (layout sample "Login"); then go to ?next= (a path on this site) or /.
 * /login opens in sign-in mode and /signup in register mode.
 */
export function AuthPage({ initialMode = "login" }: { initialMode?: "login" | "register" }) {
  const { t } = useAppTranslation();
  const client = useQueryClient();
  const session = useSession();
  const [params] = useSearchParams();
  const [mode, setMode] = useState<"login" | "register">(initialMode);
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<TranslationKey | null>(null);
  const [notice, setNotice] = useState<TranslationKey | null>(null);
  const busy = submitting || session.isPending;
  // A failed session check still lets the user sign in.
  const shownError = error ?? (session.isError ? "auth:error.sessionCheck" : null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const password = String(data.get("password") ?? "");
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      if (mode === "register") {
        await register({ email, password, display_name: String(data.get("name") ?? "") });
        form.reset();
        setMode("login");
        setNotice("auth:notice.registered");
      } else {
        const profile = await signIn({ email, password });
        form.reset();
        client.setQueryData(sessionKeys.session, profile);
      }
    } catch (cause) {
      setError(errorKey(cause, "auth:error.generic"));
    } finally {
      setSubmitting(false);
    }
  }

  // Signed in already, or just now: go where the user was heading.
  if (session.data) return <Navigate replace to={safeNext(params.get("next"))} />;

  const isRegistering = mode === "register";
  return (
    <AuthLayout>
      <h1 id="auth-title" className={AUTH_TITLE}>
        {isRegistering ? t("auth:title.register") : t("auth:title.signIn")}
      </h1>
      <form
        onSubmit={submit}
        aria-labelledby="auth-title"
        aria-busy={busy}
        className="flex flex-col gap-4"
      >
        {isRegistering && (
          <div className="flex flex-col gap-2">
            <Label htmlFor="auth-name">{t("auth:field.displayName")}</Label>
            <Input id="auth-name" name="name" autoComplete="nickname" maxLength={100} required />
          </div>
        )}
        <div className="flex flex-col gap-2">
          <Label htmlFor="auth-email">{t("auth:field.email")}</Label>
          <Input
            id="auth-email"
            name="email"
            type="email"
            autoComplete="username"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            maxLength={254}
            required
          />
        </div>
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-4">
            <Label htmlFor="auth-password">{t("auth:field.password")}</Label>
            {!isRegistering && (
              <Link to="/forgot-password" className={`text-sm ${TEXT_LINK}`}>
                {t("auth:link.forgotPassword")}
              </Link>
            )}
          </div>
          <Input
            key={mode}
            id="auth-password"
            name="password"
            type="password"
            autoComplete={isRegistering ? "new-password" : "current-password"}
            aria-describedby={isRegistering ? "password-note" : undefined}
            minLength={isRegistering ? 12 : undefined}
            maxLength={128}
            required
          />
          {isRegistering && (
            <p id="password-note" className="text-sm text-text-muted">
              {t("auth:passwordNote")}
            </p>
          )}
        </div>
        <Button type="submit" loading={busy} className="mt-2 w-full">
          {busy
            ? t("common:pleaseWait")
            : isRegistering
              ? t("auth:action.createAccount")
              : t("auth:action.signIn")}
        </Button>
        <p className="text-center text-sm text-text-muted">
          {isRegistering ? t("auth:switch.haveAccount") : t("auth:switch.newHere")}{" "}
          <button
            type="button"
            onClick={() => {
              setMode(isRegistering ? "login" : "register");
              setError(null);
              setNotice(null);
            }}
            disabled={busy}
            className={TEXT_LINK}
          >
            {isRegistering ? t("auth:action.signIn") : t("auth:action.switchToRegister")}
          </button>
        </p>
      </form>
      {shownError && (
        <p role="alert" className="text-sm text-danger">
          {t(shownError)}
        </p>
      )}
      {notice && (
        <p role="status" className="text-sm text-success">
          {t(notice)}
        </p>
      )}
    </AuthLayout>
  );
}
