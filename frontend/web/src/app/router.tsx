import { createBrowserRouter, Navigate, type RouteObject } from "react-router";
import { useAppTranslation } from "../lib/i18n";
import { ForYouRoute } from "../routes/ForYouRoute";
import { LoginRoute } from "../routes/LoginRoute";
import { StatusRoute } from "../routes/StatusRoute";
import { RequireAuth } from "./guards";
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
      { path: "/status", element: <StatusRoute /> },
      // Signed-in pages.
      {
        element: <RequireAuth />,
        children: [{ element: <AppShell />, children: [{ path: "/", element: <ForYouRoute /> }] }],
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
