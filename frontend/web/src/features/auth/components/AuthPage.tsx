import { matchLocale } from "@gatherx/i18n/metadata";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  registerSchema,
  signInBody,
  signInSchema,
  type RegisterValues,
  type SignInValues,
} from "../../../lib/schemas";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { Link, Navigate, useLocation, useSearchParams } from "react-router";
import { Button } from "../../../components/ui/button";
import { Input } from "../../../components/ui/input";
import { Label } from "../../../components/ui/label";
import { errorKey } from "../../../lib/errors";
import { useAppTranslation, type TranslationKey } from "../../../lib/i18n";
import { register, signIn, useSession } from "../api";
import { setBrowserSession } from "../session-cache";
import { isAccountDeleted, safeNext } from "../next";
import { FieldError } from "../../../components/ui/field-error";
import { AUTH_TITLE, TEXT_LINK } from "../../../components/ui/auth-typography";

type Mode = "login" | "register";

interface FormProps {
  /** Text carried over from the other form (an email or a username). */
  carried: string;
  /** The session check is still running. */
  sessionPending: boolean;
  onError: (key: TranslationKey | null) => void;
  onSwitch: (carried: string) => void;
}

/** Ids joined for aria-describedby, leaving out the ones not shown. */
function describedBy(...ids: (string | false | undefined)[]): string | undefined {
  return ids.filter(Boolean).join(" ") || undefined;
}

function SignInForm({ carried, sessionPending, onError, onSwitch }: FormProps) {
  const { t } = useAppTranslation();
  const client = useQueryClient();
  const {
    register: field,
    handleSubmit,
    getValues,
    formState: { errors, isSubmitting },
  } = useForm<SignInValues>({
    resolver: zodResolver(signInSchema),
    defaultValues: { identifier: carried, password: "" },
  });
  const busy = isSubmitting || sessionPending;

  async function submit(values: SignInValues) {
    onError(null);
    try {
      const profile = await signIn(signInBody(values));
      setBrowserSession(client, profile);
    } catch (cause) {
      onError(errorKey(cause, "auth:error.generic"));
    }
  }

  return (
    <form
      onSubmit={handleSubmit(submit)}
      noValidate
      aria-labelledby="auth-title"
      aria-busy={busy}
      className="flex flex-col gap-4"
    >
      <div className="flex flex-col gap-2">
        <Label htmlFor="auth-identifier">{t("auth:field.identifier")}</Label>
        <Input
          id="auth-identifier"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={254}
          required
          aria-invalid={errors.identifier ? true : undefined}
          aria-describedby={describedBy(errors.identifier && "auth-identifier-error")}
          {...field("identifier")}
        />
        <FieldError id="auth-identifier-error" message={errors.identifier?.message} />
      </div>
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-4">
          <Label htmlFor="auth-password">{t("auth:field.password")}</Label>
          <Link to="/forgot-password" className={`text-body ${TEXT_LINK}`}>
            {t("auth:link.forgotPassword")}
          </Link>
        </div>
        <Input
          id="auth-password"
          type="password"
          autoComplete="current-password"
          maxLength={128}
          required
          aria-invalid={errors.password ? true : undefined}
          aria-describedby={describedBy(errors.password && "auth-password-error")}
          {...field("password")}
        />
        <FieldError id="auth-password-error" message={errors.password?.message} />
      </div>
      <Button type="submit" loading={busy} className="mt-2 w-full">
        {t("auth:action.signIn")}
      </Button>
      <p className="text-center text-body text-text-muted">
        {t("auth:switch.newHere")}{" "}
        <button
          type="button"
          onClick={() => onSwitch(getValues("identifier"))}
          disabled={busy}
          className={TEXT_LINK}
        >
          {t("auth:action.switchToRegister")}
        </button>
      </p>
    </form>
  );
}

function RegisterForm({
  carried,
  sessionPending,
  onError,
  onSwitch,
  onRegistered,
}: FormProps & { onRegistered: (email: string) => void }) {
  const { t, i18n } = useAppTranslation();
  const {
    register: field,
    handleSubmit,
    getValues,
    formState: { errors, isSubmitting },
  } = useForm<RegisterValues>({
    resolver: zodResolver(registerSchema),
    // Only an email address carries over; a username typed on the sign-in form does not.
    defaultValues: { display_name: "", email: carried.includes("@") ? carried : "", password: "" },
  });
  const busy = isSubmitting || sessionPending;

  async function submit(values: RegisterValues) {
    onError(null);
    try {
      await register({ ...values, locale: matchLocale([i18n.language]) });
      onRegistered(values.email);
    } catch (cause) {
      onError(errorKey(cause, "auth:error.generic"));
    }
  }

  return (
    <form
      onSubmit={handleSubmit(submit)}
      noValidate
      aria-labelledby="auth-title"
      aria-busy={busy}
      className="flex flex-col gap-4"
    >
      <div className="flex flex-col gap-2">
        <Label htmlFor="auth-name">{t("auth:field.displayName")}</Label>
        <Input
          id="auth-name"
          autoComplete="nickname"
          maxLength={100}
          required
          aria-invalid={errors.display_name ? true : undefined}
          aria-describedby={describedBy(errors.display_name && "auth-name-error")}
          {...field("display_name")}
        />
        <FieldError id="auth-name-error" message={errors.display_name?.message} />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="auth-email">{t("auth:field.email")}</Label>
        <Input
          id="auth-email"
          type="email"
          autoComplete="email"
          maxLength={254}
          required
          aria-invalid={errors.email ? true : undefined}
          aria-describedby={describedBy(errors.email && "auth-email-error")}
          {...field("email")}
        />
        <FieldError id="auth-email-error" message={errors.email?.message} />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="auth-password">{t("auth:field.password")}</Label>
        <Input
          id="auth-password"
          type="password"
          autoComplete="new-password"
          maxLength={128}
          required
          aria-invalid={errors.password ? true : undefined}
          aria-describedby={describedBy("password-note", errors.password && "auth-password-error")}
          {...field("password")}
        />
        <p id="password-note" className="text-body text-text-muted">
          {t("auth:passwordNote")}
        </p>
        <FieldError id="auth-password-error" message={errors.password?.message} />
      </div>
      <Button type="submit" loading={busy} className="mt-2 w-full">
        {t("auth:action.createAccount")}
      </Button>
      <p className="text-center text-body text-text-muted">
        {t("auth:switch.haveAccount")}{" "}
        <button
          type="button"
          onClick={() => onSwitch(getValues("email"))}
          disabled={busy}
          className={TEXT_LINK}
        >
          {t("auth:action.signIn")}
        </button>
      </p>
    </form>
  );
}

/**
 * Sign in (email or username) or register (layout sample "Login"); then go to ?next= (a path on
 * this site) or /. /login opens in sign-in mode and /signup in register mode. Forms use React
 * Hook Form with the @gatherx/schemas rules (D-16).
 */
export function AuthPage({ initialMode = "login" }: { initialMode?: Mode }) {
  const { t } = useAppTranslation();
  const session = useSession();
  const [params] = useSearchParams();
  const [mode, setMode] = useState<Mode>(initialMode);
  const [carried, setCarried] = useState("");
  const [error, setError] = useState<TranslationKey | null>(null);
  const [notice, setNotice] = useState<TranslationKey | null>(null);
  const accountDeleted = isAccountDeleted(useLocation().state);
  const farewell = useRef<HTMLParagraphElement>(null);
  // The page the person was on is gone, and with it the focus.
  useEffect(() => farewell.current?.focus(), []);
  // A failed session check still lets the user sign in.
  const shownError = error ?? (session.isError ? "auth:error.sessionCheck" : null);

  function show(next: Mode, text: string, message: TranslationKey | null = null) {
    setCarried(text);
    setMode(next);
    setError(null);
    setNotice(message);
  }

  // Signed in already, or just now: go where the user was heading.
  if (session.data) return <Navigate replace to={safeNext(params.get("next"))} />;

  const props = {
    carried,
    sessionPending: session.isPending,
    onError: (key: TranslationKey | null) => {
      setError(key);
      setNotice(null);
    },
  };
  return (
    <>
      <h1 id="auth-title" className={AUTH_TITLE}>
        {mode === "register" ? t("auth:title.register") : t("auth:title.signIn")}
      </h1>
      {accountDeleted && (
        <p
          ref={farewell}
          role="status"
          tabIndex={-1}
          className="rounded-md border border-border bg-surface-muted p-4 text-body focus:outline-none"
        >
          {t("auth:notice.accountDeleted")}
        </p>
      )}
      {mode === "register" ? (
        <RegisterForm
          key="register"
          {...props}
          onSwitch={(text) => show("login", text)}
          onRegistered={(email) => show("login", email, "auth:notice.registered")}
        />
      ) : (
        <SignInForm key="login" {...props} onSwitch={(text) => show("register", text)} />
      )}
      {shownError && (
        <p role="alert" className="text-body text-danger">
          {t(shownError)}
        </p>
      )}
      {notice && (
        <p role="status" className="text-body text-success">
          {t(notice)}
        </p>
      )}
    </>
  );
}
