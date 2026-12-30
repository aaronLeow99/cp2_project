import { namespaces } from "@gatherx/i18n/metadata";
import { createBrowserRouter, matchRoutes, Navigate, Outlet, type RouteObject } from "react-router";
import { ForYouRoute } from "../routes/ForYouRoute";
import { OverlayCleaner } from "../lib/overlay-history";
import { forgetPanelOnLoad } from "../components/common/panel-link";
import { RequireAuth, RequireOnboarded } from "./guards";
import { AppShell } from "./layouts/AppShell";
import { lazyPage, page } from "./pages";
import { TranslationGate, TranslationLoading } from "../components/common/TranslationGate";

/** The sign-up, verification and recovery routes come from one module. */
const auth = () => import("../routes/AuthRoutes");

/** Route table (web_architecture section 4). Exported for tests with createMemoryRouter. */
export const routes: RouteObject[] = [
  {
    // Pathless root: shows the loading text while a lazy route loads on first visit.
    hydrateFallbackElement: <TranslationLoading />,
    element: (
      <>
        <Outlet />
        <OverlayCleaner />
      </>
    ),
    children: [
      {
        lazy: lazyPage(async () => (await import("./layouts/AuthLayout")).AuthLayout),
        children: [
          {
            path: "/login",
            lazy: lazyPage(async () => (await import("../routes/LoginRoute")).LoginRoute),
          },
          { path: "/signup", lazy: lazyPage(async () => (await auth()).SignupRoute) },
          // Public: links from email work signed in or out.
          {
            path: "/verify-email",
            lazy: lazyPage(async () => (await auth()).VerifyEmailRoute),
          },
          {
            path: "/forgot-password",
            lazy: lazyPage(async () => (await auth()).ForgotPasswordRoute),
          },
          {
            path: "/reset-password",
            lazy: lazyPage(async () => (await auth()).ResetPasswordRoute),
          },
          {
            element: <RequireAuth />,
            handle: { accountLocale: true },
            children: [
              {
                path: "/onboarding",
                element: page(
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
        element: page(["status"], async () => (await import("../routes/StatusRoute")).StatusRoute),
      },
      {
        path: "/a/:slug",
        handle: { accountLocale: true, hasSharePreview: true },
        element: page(
          ["activity", "categories", "notifications"],
          async () => (await import("../routes/ActivityRoute")).ActivityEntryRoute,
        ),
      },
      {
        path: "/u/:username",
        element: page(
          ["profile", "categories"],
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
                      <TranslationGate required={["home", "explore", "categories"]} reloadsPage>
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
                    element: page(
                      ["history", "activity", "profile", "categories"],
                      async () => (await import("../routes/HistoryRoute")).HistoryRoute,
                    ),
                  },
                  {
                    path: "/a/:slug/manage",
                    element: page(
                      ["activity", "categories"],
                      async () =>
                        (await import("../routes/ManageActivityRoute")).ManageActivityRoute,
                    ),
                  },
                  {
                    path: "/create",
                    element: page(
                      ["activity", "home", "categories", "explore"],
                      async () => (await import("../routes/CreateRoute")).CreateRoute,
                    ),
                  },
                  {
                    path: "/explore",
                    element: page(
                      ["explore", "home", "categories"],
                      async () => (await import("../routes/ExploreRoute")).ExploreRoute,
                    ),
                  },
                  {
                    path: "/chat/:slug?",
                    element: page(
                      ["chat", "activity", "notifications", "categories"],
                      async () => (await import("../routes/ChatRoute")).ChatRoute,
                    ),
                  },
                  {
                    path: "/notifications",
                    element: page(
                      ["notifications", "chat", "activity"],
                      async () => (await import("../routes/NotificationsRoute")).NotificationsRoute,
                    ),
                  },
                  {
                    path: "/calendar",
                    element: page(
                      ["calendar", "categories", "activity"],
                      async () => (await import("../routes/CalendarRoute")).CalendarRoute,
                    ),
                  },
                  {
                    path: "/search",
                    element: page(
                      ["explore", "home", "categories"],
                      async () => (await import("../routes/SearchRoute")).SearchRoute,
                    ),
                  },
                  {
                    path: "/settings/:section?/:item?",
                    element: page(
                      ["settings", "auth", "explore", "categories"],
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
              element: page(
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
  forgetPanelOnLoad(window.history);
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
