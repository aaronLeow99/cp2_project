import { useLayoutEffect } from "react";
import type { ReactNode } from "react";
import { Link, Navigate, Outlet, useLocation, useNavigate } from "react-router";
import { Button } from "../components/ui/button";
import { useSession } from "../features/auth/api";
import { stashInvite } from "../features/invites/storage";
import { loginPath } from "../features/auth/next";
import { useAppTranslation } from "../lib/i18n";

/**
 * Route guards (web_architecture section 6). Account roles are participant, admin and researcher;
 * hosting is per activity (D-12), so no guard checks a host or organiser role.
 */

/** Roles a route may require. */
export type GuardedRole = "admin" | "researcher";

function SessionState() {
  const { t } = useAppTranslation();
  const session = useSession();
  if (session.isError) {
    return (
      <div className="flex flex-col items-start gap-3 p-6">
        <p role="alert">{t("errors:session.profileFailed")}</p>
        <Button variant="outline" onClick={() => void session.refetch()}>
          {t("common:retry")}
        </Button>
      </div>
    );
  }
  return (
    <p role="status" className="p-6">
      {t("common:loading")}
    </p>
  );
}

/** Renders its children (or the child routes) only when signed in; else goes to /login?next=. */
export function RequireAuth({ children }: { children?: ReactNode }) {
  const session = useSession();
  const location = useLocation();
  const navigate = useNavigate();
  const slug = /^\/a\/([A-Za-z0-9]{10})$/.exec(location.pathname)?.[1];
  const token = slug && location.hash.startsWith("#invite=") ? location.hash.slice(8) : undefined;
  useLayoutEffect(() => {
    if (slug && token !== undefined) {
      stashInvite(slug, token);
      void navigate(location.pathname + location.search, { replace: true, state: location.state });
    }
  }, [slug, token, navigate, location.pathname, location.search, location.state]);
  if (token !== undefined) return <SessionState />;
  if (session.isPending || session.isError) return <SessionState />;
  if (!session.data) {
    return <Navigate replace to={loginPath(location.pathname + location.search)} />;
  }
  return children ?? <Outlet />;
}

/**
 * Inside RequireAuth: sends an account without a username (not onboarded yet, including
 * existing accounts and admins) to /onboarding?next=, then back here (T-W1.06).
 */
export function RequireOnboarded({ children }: { children?: ReactNode }) {
  const session = useSession();
  const location = useLocation();
  if (session.isPending || session.isError) return <SessionState />;
  if (session.data && session.data.username === null) {
    const next = encodeURIComponent(location.pathname + location.search);
    return <Navigate replace to={`/onboarding?next=${next}`} />;
  }
  return children ?? <Outlet />;
}

/** Inside RequireAuth: renders only for an account holding one of `roles`; else a no-access notice. */
export function RequireRole({ roles, children }: { roles: GuardedRole[]; children?: ReactNode }) {
  const { t } = useAppTranslation();
  const session = useSession();
  if (session.isPending || session.isError) return <SessionState />;
  const held = session.data?.roles ?? [];
  if (!roles.some((role) => held.includes(role))) {
    return (
      <section className="flex flex-col items-start gap-3 p-6">
        <h1 className="font-display text-2xl font-semibold">{t("common:forbidden.title")}</h1>
        <Button asChild variant="outline">
          <Link to="/">{t("common:forbidden.home")}</Link>
        </Button>
      </section>
    );
  }
  return children ?? <Outlet />;
}
