import { useEffect, useState, type FormEvent } from "react";
import { register, restoreSession, signIn, signOut, type Profile } from "./session";

export function AuthPage() {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [profile, setProfile] = useState<Profile | null>(null);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    void restoreSession()
      .then((session) => {
        if (active) setProfile(session);
      })
      .catch(() => {
        if (active) setError("Could not check your session. You can try signing in.");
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
    setError("");
    setNotice("");
    try {
      if (mode === "register") {
        await register({ email, password, display_name: String(data.get("name") ?? "") });
        form.reset();
        setMode("login");
        setNotice("Registration submitted. Sign in with your email and password.");
      } else {
        setProfile(await signIn({ email, password }));
        form.reset();
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function leave() {
    setBusy(true);
    setError("");
    try {
      await signOut();
      setProfile(null);
      setEmail("");
    } catch {
      setError("Could not sign you out. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const isRegistering = mode === "register";
  return (
    <main className="auth-shell">
      <header className="auth-header">
        <a className="wordmark" href="/" aria-label="GatherX home">
          <span className="brand-mark" aria-hidden="true">
            G
          </span>{" "}
          GatherX
        </a>
        <a className="status-link" href="/status">
          System status
        </a>
      </header>
      <section className="auth-card" aria-labelledby="auth-title">
        <h1 id="auth-title">
          {profile
            ? `Welcome, ${profile.display_name}`
            : isRegistering
              ? "Create your account"
              : "Sign in to GatherX"}
        </h1>
        {profile ? (
          <>
            <p className="account-email">{profile.email}</p>
            {profile.roles.includes("organiser") && (
              <a className="primary-action text-center" href="/organiser">
                Manage activities
              </a>
            )}
            <button className="primary-action" type="button" onClick={leave} disabled={busy}>
              Sign out
            </button>
          </>
        ) : (
          <form onSubmit={submit} aria-busy={busy}>
            {isRegistering && (
              <label>
                Display name
                <input name="name" autoComplete="nickname" maxLength={100} required />
              </label>
            )}
            <label>
              Email address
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
              Password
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
                Use at least 12 characters.
              </p>
            )}
            <button className="primary-action" type="submit" disabled={busy}>
              {busy ? "Please wait…" : isRegistering ? "Create account" : "Sign in"}
            </button>
            <p className="form-switch">
              {isRegistering ? "Already have an account?" : "New to GatherX?"}{" "}
              <button
                type="button"
                onClick={() => {
                  setMode(isRegistering ? "login" : "register");
                  setError("");
                  setNotice("");
                }}
                disabled={busy}
              >
                {isRegistering ? "Sign in" : "Create an account"}
              </button>
            </p>
          </form>
        )}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        {notice && (
          <p className="form-notice" role="status">
            {notice}
          </p>
        )}
      </section>
    </main>
  );
}
