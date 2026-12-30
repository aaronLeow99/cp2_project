import type { ReactNode } from "react";
import { Navigate, Outlet, useLocation } from "react-router";
import { shownPath } from "../components/common/panel-link";
import { PageWaiting } from "../components/common/Waiting";
import { Button } from "../components/ui/button";
import { useSession } from "../features/auth/api";
import { useCaptureInvite } from "../features/invites/useCaptureInvite";
import { ACCOUNT_DELETED, isAccountDeleted, loginPath } from "../features/auth/next";
import { useAppTranslation } from "../lib/i18n";

/**
 * Route guards (web_architecture section 6). There is one user type and no account roles
 * (ADR 0026); hosting is per activity (D-12), so no guard checks a role.
 */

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
  return <PageWaiting />;
}

/**
 * Renders its children (or the child routes) only when signed in; else goes to /login?next=. After
 * the account was deleted there is nothing to come back to, and the sign-in page says so.
 */
export function RequireAuth({ children }: { children?: ReactNode }) {
  const session = useSession();
  const location = useLocation();
  const capturing = useCaptureInvite();
  if (capturing || session.isPending || session.isError) return <SessionState />;
  if (!session.data && isAccountDeleted(location.state))
    return <Navigate replace to="/login" state={ACCOUNT_DELETED} />;
  if (!session.data) {
    return <Navigate replace to={loginPath(shownPath(location))} />;
  }
  return children ?? <Outlet />;
}

/**
 * Inside RequireAuth: sends an account without a username (not onboarded yet, including
 * existing accounts) to /onboarding?next=, then back here (T-W1.06).
 */
export function RequireOnboarded({ children }: { children?: ReactNode }) {
  const session = useSession();
  const location = useLocation();
  if (session.isPending || session.isError) return <SessionState />;
  if (session.data && session.data.username === null) {
    const next = encodeURIComponent(shownPath(location));
    return <Navigate replace to={`/onboarding?next=${next}`} />;
  }
  return children ?? <Outlet />;
}
