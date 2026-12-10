import { createBrowserRouter, Navigate, type RouteObject } from "react-router";
import { useAppTranslation } from "../lib/i18n";
import {
  ForgotPasswordRoute,
  ResetPasswordRoute,
  SignupRoute,
  VerifyEmailRoute,
} from "../routes/AuthRoutes";
import { ForYouRoute } from "../routes/ForYouRoute";
import { LoginRoute } from "../routes/LoginRoute";
import { OnboardingRoute } from "../routes/OnboardingRoute";
import { StatusRoute } from "../routes/StatusRoute";
import { RequireAuth, RequireOnboarded } from "./guards";
import { AppShell } from "./layouts/AppShell";

function Loading() {
  const { t } = useAppTranslation();
  return (
    <p role="status" className="p-6">
      {t("common:loading")}
    </p>
  );
}

/** Route table (web_architecture section 4). Exported for tests with createMemoryRouter. */
export const routes: RouteObject[] = [
  {
    // Pathless root: shows the loading text while a lazy route loads on first visit.
    hydrateFallbackElement: <Loading />,
    children: [
      { path: "/login", element: <LoginRoute /> },
      { path: "/signup", element: <SignupRoute /> },
      // Public: links from email work signed in or out.
      { path: "/verify-email", element: <VerifyEmailRoute /> },
      { path: "/forgot-password", element: <ForgotPasswordRoute /> },
      { path: "/reset-password", element: <ResetPasswordRoute /> },
      { path: "/status", element: <StatusRoute /> },
      // Signed-in pages; the app itself only after onboarding (T-W1.06).
      {
        element: <RequireAuth />,
        children: [
          { path: "/onboarding", element: <OnboardingRoute /> },
          {
            element: <RequireOnboarded />,
            children: [
              { element: <AppShell />, children: [{ path: "/", element: <ForYouRoute /> }] },
            ],
          },
        ],
      },
      // Dev-only gallery; the condition is false in production builds, so the chunk is dropped.
      ...(import.meta.env.DEV
        ? [
            {
              path: "/dev/ui",
              lazy: async () => ({ Component: (await import("../routes/DevUiRoute")).DevUiRoute }),
            },
          ]
        : []),
      { path: "*", element: <Navigate replace to="/" /> },
    ],
  },
];

export function createAppRouter() {
  return createBrowserRouter(routes);
}
