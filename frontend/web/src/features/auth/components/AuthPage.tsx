import { useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Navigate, useSearchParams } from "react-router";
import { errorKey } from "../../../lib/errors";
import { useAppTranslation, type TranslationKey } from "../../../lib/i18n";
import { register, sessionKeys, signIn, useSession } from "../api";
import { safeNext } from "../next";
import "./auth.css";

export function AuthPage() {
  const { t } = useAppTranslation();
  const client = useQueryClient();
  const session = useSession();
  const [params] = useSearchParams();
  const [mode, setMode] = useState<"login" | "register">("login");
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
    <main className="auth-shell">
      <header className="auth-header">
        <a className="wordmark" href="/">
          <span className="brand-mark" aria-hidden="true">
            G
          </span>{" "}
          {t("common:appName")}
        </a>
        <a className="status-link" href="/status">
          {t("common:systemStatus")}
        </a>
      </header>
      <section className="auth-card" aria-labelledby="auth-title">
        <h1 id="auth-title">{isRegistering ? t("auth:title.register") : t("auth:title.signIn")}</h1>
        <form onSubmit={submit} aria-busy={busy}>
          {isRegistering && (
            <label>
              {t("auth:field.displayName")}
              <input name="name" autoComplete="nickname" maxLength={100} required />
            </label>
          )}
          <label>
            {t("auth:field.email")}
            <input
              name="email"
              type="email"
              autoComplete="username"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              maxLength={254}
              required
            />
          </label>
          <label>
            {t("auth:field.password")}
            <input
              key={mode}
              name="password"
              type="password"
              autoComplete={isRegistering ? "new-password" : "current-password"}
              aria-describedby={isRegistering ? "password-note" : undefined}
              minLength={isRegistering ? 12 : undefined}
              maxLength={128}
              required
            />
          </label>
          {isRegistering && (
            <p className="password-note" id="password-note">
              {t("auth:passwordNote")}
            </p>
          )}
          <button className="primary-action" type="submit" disabled={busy}>
            {busy
              ? t("common:pleaseWait")
              : isRegistering
                ? t("auth:action.createAccount")
                : t("auth:action.signIn")}
          </button>
          <p className="form-switch">
            {isRegistering ? t("auth:switch.haveAccount") : t("auth:switch.newHere")}{" "}
            <button
              type="button"
              onClick={() => {
                setMode(isRegistering ? "login" : "register");
                setError(null);
                setNotice(null);
              }}
              disabled={busy}
            >
              {isRegistering ? t("auth:action.signIn") : t("auth:action.switchToRegister")}
            </button>
          </p>
        </form>
        {shownError && (
          <p className="form-error" role="alert">
            {t(shownError)}
          </p>
        )}
        {notice && (
          <p className="form-notice" role="status">
            {t(notice)}
          </p>
        )}
      </section>
    </main>
  );
}
