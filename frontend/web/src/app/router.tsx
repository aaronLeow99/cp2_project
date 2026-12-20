import { createBrowserRouter, Navigate, type RouteObject } from "react-router";
import { useAppTranslation } from "../lib/i18n";
import { ForYouRoute } from "../routes/ForYouRoute";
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

/** The sign-up, verification and recovery routes come from one module. */
const auth = () => import("../routes/AuthRoutes");

/** Route table (web_architecture section 4). Exported for tests with createMemoryRouter. */
export const routes: RouteObject[] = [
  {
    // Pathless root: shows the loading text while a lazy route loads on first visit.
    hydrateFallbackElement: <Loading />,
    children: [
      {
        lazy: async () => ({ Component: (await import("./layouts/AuthLayout")).AuthLayout }),
        children: [
          {
            path: "/login",
            lazy: async () => ({ Component: (await import("../routes/LoginRoute")).LoginRoute }),
          },
          { path: "/signup", lazy: async () => ({ Component: (await auth()).SignupRoute }) },
          // Public: links from email work signed in or out.
          {
            path: "/verify-email",
            lazy: async () => ({ Component: (await auth()).VerifyEmailRoute }),
          },
          {
            path: "/forgot-password",
            lazy: async () => ({ Component: (await auth()).ForgotPasswordRoute }),
          },
          {
            path: "/reset-password",
            lazy: async () => ({ Component: (await auth()).ResetPasswordRoute }),
          },
          {
            element: <RequireAuth />,
            children: [
              {
                path: "/onboarding",
                lazy: async () => ({
                  Component: (await import("../routes/OnboardingRoute")).OnboardingRoute,
                }),
              },
            ],
          },
        ],
      },
      {
        path: "/status",
        lazy: async () => ({ Component: (await import("../routes/StatusRoute")).StatusRoute }),
      },
      {
        path: "/a/:slug",
        lazy: async () => ({
          Component: (await import("../routes/ActivityRoute")).ActivityEntryRoute,
        }),
      },
      {
        path: "/u/:username",
        lazy: async () => ({ Component: (await import("../routes/ProfileRoute")).ProfileRoute }),
      },
      // Signed-in pages; the app itself only after onboarding (T-W1.06).
      {
        element: <RequireAuth />,
        children: [
          {
            element: <RequireOnboarded />,
            children: [
              {
                element: <AppShell />,
                children: [
                  { path: "/", element: <ForYouRoute /> },
                  {
                    path: "/hosted",
                    lazy: async () => ({
                      Component: (await import("../routes/HostedRoute")).HostedRoute,
                    }),
                  },
                  {
                    path: "/a/:slug/manage",
                    lazy: async () => ({
                      Component: (await import("../routes/ManageActivityRoute"))
                        .ManageActivityRoute,
                    }),
                  },
                  {
                    path: "/create",
                    lazy: async () => ({
                      Component: (await import("../routes/CreateRoute")).CreateRoute,
                    }),
                  },
                  {
                    path: "/explore",
                    lazy: async () => ({
                      Component: (await import("../routes/ExploreRoute")).ExploreRoute,
                    }),
                  },
                  {
                    path: "/chat/:slug?",
                    lazy: async () => ({
                      Component: (await import("../routes/ChatRoute")).ChatRoute,
                    }),
                  },
                  {
                    path: "/notifications",
                    lazy: async () => ({
                      Component: (await import("../routes/NotificationsRoute")).NotificationsRoute,
                    }),
                  },
                  {
                    path: "/calendar",
                    lazy: async () => ({
                      Component: (await import("../routes/CalendarRoute")).CalendarRoute,
                    }),
                  },
                  {
                    path: "/search",
                    lazy: async () => ({
                      Component: (await import("../routes/SearchRoute")).SearchRoute,
                    }),
                  },
                  {
                    path: "/settings/:section?",
                    lazy: async () => ({
                      Component: (await import("../routes/SettingsRoute")).SettingsRoute,
                    }),
                  },
                ],
              },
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
