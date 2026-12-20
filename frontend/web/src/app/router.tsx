import { namespaces, type Namespace } from "@gatherx/i18n/metadata";
import { lazy, Suspense, type ComponentType } from "react";
import { createBrowserRouter, matchRoutes, Navigate, type RouteObject } from "react-router";
import { ForYouRoute } from "../routes/ForYouRoute";
import { RequireAuth, RequireOnboarded } from "./guards";
import { AppShell } from "./layouts/AppShell";
import { TranslationGate, TranslationLoading } from "../components/common/TranslationGate";

function translatedRoute(required: readonly Namespace[], load: () => Promise<ComponentType>) {
  let loaded: Promise<{ default: ComponentType }> | undefined;
  const preload = () => (loaded ??= load().then((Component) => ({ default: Component })));
  const Component = lazy(preload);
  return (
    <TranslationGate required={required} preload={preload}>
      <Suspense fallback={<TranslationLoading />}>
        <Component />
      </Suspense>
    </TranslationGate>
  );
}

/** The sign-up, verification and recovery routes come from one module. */
const auth = () => import("../routes/AuthRoutes");

/** Route table (web_architecture section 4). Exported for tests with createMemoryRouter. */
export const routes: RouteObject[] = [
  {
    // Pathless root: shows the loading text while a lazy route loads on first visit.
    hydrateFallbackElement: <TranslationLoading />,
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
            handle: { accountLocale: true },
            children: [
              {
                path: "/onboarding",
                element: translatedRoute(
                  ["onboarding", "categories"],
                  async () => (await import("../routes/OnboardingRoute")).OnboardingRoute,
                ),
              },
            ],
          },
        ],
      },
      {
        path: "/status",
        element: translatedRoute(
          ["status"],
          async () => (await import("../routes/StatusRoute")).StatusRoute,
        ),
      },
      {
        path: "/a/:slug",
        handle: { accountLocale: true, hasSharePreview: true },
        element: translatedRoute(
          ["activity", "categories", "notifications"],
          async () => (await import("../routes/ActivityRoute")).ActivityEntryRoute,
        ),
      },
      {
        path: "/u/:username",
        element: translatedRoute(
          ["profile", "categories", "badges"],
          async () => (await import("../routes/ProfileRoute")).ProfileRoute,
        ),
      },
      // Signed-in pages; the app itself only after onboarding (T-W1.06).
      {
        element: <RequireAuth />,
        handle: { accountLocale: true },
        children: [
          {
            element: <RequireOnboarded />,
            children: [
              {
                element: <AppShell />,
                children: [
                  {
                    path: "/",
                    element: (
                      <TranslationGate required={["home", "explore", "categories"]}>
                        <ForYouRoute />
                      </TranslationGate>
                    ),
                  },
                  {
                    path: "/hosted",
                    element: <Navigate replace to="/history?filter=hosting" />,
                  },
                  {
                    path: "/history",
                    element: translatedRoute(
                      ["history", "activity", "profile", "categories"],
                      async () => (await import("../routes/HistoryRoute")).HistoryRoute,
                    ),
                  },
                  {
                    path: "/a/:slug/manage",
                    element: translatedRoute(
                      ["activity", "categories"],
                      async () =>
                        (await import("../routes/ManageActivityRoute")).ManageActivityRoute,
                    ),
                  },
                  {
                    path: "/create",
                    element: translatedRoute(
                      ["activity", "home", "categories", "explore"],
                      async () => (await import("../routes/CreateRoute")).CreateRoute,
                    ),
                  },
                  {
                    path: "/explore",
                    element: translatedRoute(
                      ["explore", "home", "categories"],
                      async () => (await import("../routes/ExploreRoute")).ExploreRoute,
                    ),
                  },
                  {
                    path: "/chat/:slug?",
                    element: translatedRoute(
                      ["chat", "activity", "notifications", "categories"],
                      async () => (await import("../routes/ChatRoute")).ChatRoute,
                    ),
                  },
                  {
                    path: "/notifications",
                    element: translatedRoute(
                      ["notifications", "chat", "activity", "categories", "badges"],
                      async () => (await import("../routes/NotificationsRoute")).NotificationsRoute,
                    ),
                  },
                  {
                    path: "/calendar",
                    element: translatedRoute(
                      ["calendar", "categories", "activity"],
                      async () => (await import("../routes/CalendarRoute")).CalendarRoute,
                    ),
                  },
                  {
                    path: "/search",
                    element: translatedRoute(
                      ["explore", "home", "categories"],
                      async () => (await import("../routes/SearchRoute")).SearchRoute,
                    ),
                  },
                  {
                    path: "/settings/:section?",
                    element: translatedRoute(
                      ["settings", "explore", "categories"],
                      async () => (await import("../routes/SettingsRoute")).SettingsRoute,
                    ),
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
              element: translatedRoute(
                namespaces,
                async () => (await import("../routes/DevUiRoute")).DevUiRoute,
              ),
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

/** The public profile and public share view retain their existing access paths. */
export function needsAccountLocale(location: Pick<Location, "pathname" | "search">) {
  return (
    matchRoutes(routes, location)?.some(({ route }) => {
      const handle = route.handle as
        { accountLocale?: boolean; hasSharePreview?: boolean } | undefined;
      return (
        handle?.accountLocale &&
        !(handle.hasSharePreview && new URLSearchParams(location.search).get("preview") === "share")
      );
    }) ?? false
  );
}
