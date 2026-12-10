import { useQueryClient } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { useState, type FormEvent } from "react";
import { Navigate, useSearchParams } from "react-router";
import { Button } from "../../../components/ui/button";
import { GlassSurface } from "../../../components/ui/glass";
import { Input } from "../../../components/ui/input";
import { Label } from "../../../components/ui/label";
import { errorKey } from "../../../lib/errors";
import { useAppTranslation, type TranslationKey } from "../../../lib/i18n";
import { isCategoryCode, useCategories, type Category } from "../../activities/api";
import { register, sessionKeys, signIn, useSession } from "../api";
import { safeNext } from "../next";

/** The Android download page, served by Nginx (T-W8.06). */
const DOWNLOAD_PATH = "/download/";
const MAX_CHIPS = 6;

/** Pilot categories first, then the catalogue order; at most six. */
function chipCategories(categories: Category[]): Category[] {
  return [...categories]
    .sort((a, b) => Number(b.is_pilot) - Number(a.is_pilot) || a.sort_order - b.sort_order)
    .slice(0, MAX_CHIPS);
}

/** Left on wide screens, below the form on phones: logo, headline, pitch, categories, place. */
function BrandPanel() {
  const { t } = useAppTranslation();
  const categories = useCategories();
  // Decoration only: while loading or after an error the chips are simply left out.
  const chips = chipCategories(categories.data ?? []);
  return (
    <section
      aria-labelledby="brand-headline"
      className="flex flex-col justify-between gap-12 border-brand-panel-edge bg-brand-panel px-6 py-12 text-brand-panel-fg md:px-16 lg:basis-130 lg:py-16 dark:border-b lg:dark:border-r lg:dark:border-b-0"
    >
      <div className="flex items-center gap-3">
        <span
          aria-hidden="true"
          className="grid size-10 place-items-center rounded-md bg-primary font-display text-xl font-bold text-primary-fg"
        >
          {t("common:appMark")}
        </span>
        <span className="font-display text-2xl font-bold tracking-tight">
          {t("common:appName")}
        </span>
      </div>
      <div className="flex max-w-140 flex-col gap-5">
        <h2
          id="brand-headline"
          className="font-display text-4xl leading-tight font-bold tracking-tight"
        >
          <span className="block">{t("auth:brand.headlineTop")}</span>{" "}
          <span className="block">{t("auth:brand.headlineBottom")}</span>
        </h2>
        <p className="text-lg text-brand-panel-muted">{t("auth:brand.pitch")}</p>
        {chips.length > 0 && (
          <ul aria-label={t("auth:brand.categories")} className="flex flex-wrap gap-2">
            {chips.map((category) => (
              <li
                key={category.id}
                className="rounded-full border border-brand-panel-edge px-4 py-2 text-sm"
              >
                {isCategoryCode(category.code) ? t(`categories:${category.code}`) : category.name}
              </li>
            ))}
          </ul>
        )}
      </div>
      <p className="text-xs text-brand-panel-muted">{t("auth:brand.location")}</p>
    </section>
  );
}

/** Floating "Get the app" card with a QR code to the Android download (wide screens only). */
function AppCard() {
  const { t } = useAppTranslation();
  const url = new URL(DOWNLOAD_PATH, window.location.origin).href;
  return (
    <GlassSurface asChild>
      <aside
        aria-labelledby="app-card-title"
        className="m-8 hidden items-center gap-4 self-end rounded-xl p-4 lg:flex"
      >
        <div
          role="img"
          aria-label={t("auth:app.qr")}
          className="rounded-md bg-qr-bg p-2 text-qr-fg"
        >
          <QRCodeSVG
            value={url}
            size={104}
            marginSize={0}
            bgColor="transparent"
            fgColor="currentColor"
            aria-hidden="true"
          />
        </div>
        <div className="flex max-w-38 flex-col gap-1">
          <strong id="app-card-title" className="text-sm">
            {t("auth:app.title")}
          </strong>
          <span className="text-xs text-text-muted">{t("auth:app.scan")}</span>
        </div>
      </aside>
    </GlassSurface>
  );
}

/** Sign in or register (layout sample "Login"); then go to ?next= (a path on this site) or /. */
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
    // The form comes first in the DOM and on phones; from 1024 px the brand panel sits on the left.
    <div className="flex min-h-dvh flex-col bg-bg text-text lg:flex-row-reverse">
      <div className="flex flex-1 flex-col">
        <main className="flex flex-1 items-center justify-center px-6 py-12">
          <div className="flex w-full max-w-100 flex-col gap-4">
            <h1 id="auth-title" className="mb-2 font-display text-3xl font-bold tracking-tight">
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
                  <Input
                    id="auth-name"
                    name="name"
                    autoComplete="nickname"
                    maxLength={100}
                    required
                  />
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
                <Label htmlFor="auth-password">{t("auth:field.password")}</Label>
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
                  className="rounded-sm font-semibold text-primary underline underline-offset-4 hover:decoration-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-50"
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
            {/* Phones and tablets get a link; the QR card is for wide screens. */}
            <a
              href={DOWNLOAD_PATH}
              className="mt-4 inline-flex items-center gap-2 self-center rounded-sm text-sm font-semibold text-primary underline underline-offset-4 hover:decoration-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring lg:hidden [&_svg]:size-4"
            >
              <Download aria-hidden="true" />
              {t("auth:app.download")}
            </a>
          </div>
        </main>
        <AppCard />
      </div>
      <BrandPanel />
    </div>
  );
}
