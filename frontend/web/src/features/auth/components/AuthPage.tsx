import { useEffect, useState, type FormEvent } from "react";
import { errorKey } from "../../../lib/errors";
import { useAppTranslation, type TranslationKey } from "../../../lib/i18n";
import { register, restoreSession, signIn, signOut, type Profile } from "../api";
import "./auth.css";

export function AuthPage() {
  const { t } = useAppTranslation();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [profile, setProfile] = useState<Profile | null>(null);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<TranslationKey | null>(null);
  const [notice, setNotice] = useState<TranslationKey | null>(null);

  useEffect(() => {
    let active = true;
    void restoreSession()
      .then((session) => {
        if (active) setProfile(session);
      })
      .catch(() => {
        if (active) setError("auth:error.sessionCheck");
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const password = String(data.get("password") ?? "");
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (mode === "register") {
        await register({ email, password, display_name: String(data.get("name") ?? "") });
        form.reset();
        setMode("login");
        setNotice("auth:notice.registered");
      } else {
        setProfile(await signIn({ email, password }));
        form.reset();
      }
    } catch (cause) {
      setError(errorKey(cause, "auth:error.generic"));
    } finally {
      setBusy(false);
    }
  }

  async function leave() {
    setBusy(true);
    setError(null);
    try {
      await signOut();
      setProfile(null);
      setEmail("");
    } catch (cause) {
      setError(errorKey(cause, "errors:auth.signOutFailed"));
    } finally {
      setBusy(false);
    }
  }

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
        <h1 id="auth-title">
          {profile
            ? t("auth:title.welcome", { name: profile.display_name })
            : isRegistering
              ? t("auth:title.register")
              : t("auth:title.signIn")}
        </h1>
        {profile ? (
          <>
            <p className="account-email">{profile.email}</p>
            {profile.roles.includes("organiser") && (
              <a className="primary-action text-center" href="/organiser">
                {t("auth:action.manageActivities")}
              </a>
            )}
            <button className="primary-action" type="button" onClick={leave} disabled={busy}>
              {t("auth:action.signOut")}
            </button>
          </>
        ) : (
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
        )}
        {error && (
          <p className="form-error" role="alert">
            {t(error)}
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
