import { createBrowserRouter, type RouteObject } from "react-router";
import { useAppTranslation } from "../lib/i18n";
import { HomeRoute } from "../routes/HomeRoute";
import { StatusRoute } from "../routes/StatusRoute";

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
      { path: "/", element: <HomeRoute /> },
      { path: "/status", element: <StatusRoute /> },
      {
        path: "/organiser",
        lazy: async () => ({
          Component: (await import("../routes/OrganiserRoute")).OrganiserRoute,
        }),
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
      { path: "*", element: <HomeRoute /> },
    ],
  },
];

export function createAppRouter() {
  return createBrowserRouter(routes);
}
