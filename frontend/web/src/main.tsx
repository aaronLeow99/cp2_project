import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router/dom";
import { AppProviders, createQueryClient } from "./app/providers";
import { leaveOverlaysOnLoad } from "./lib/overlay-history";
import { createAppRouter, needsAccountLocale } from "./app/router";
import { sessionOptions } from "./features/auth/api";
import { settingsOptions } from "./features/settings/api";
import { applyDisplay, readDisplayCache } from "./lib/display";
import { browserLocale, initI18n } from "./lib/i18n";
import { applyTheme } from "./lib/theme";
import "./styles/fonts";
import "./styles/globals.css";

// The saved settings from the last visit (public/theme-init.js already set the theme), else the
// OS theme and the browser language. The shell then applies what the API says (T-W1.07).
const saved = readDisplayCache();
applyTheme(saved?.theme ?? "system");

async function start() {
  const root = document.getElementById("root");
  if (!root) throw new Error("Missing React root");
  await leaveOverlaysOnLoad(window);
  const client = createQueryClient();
  const account = needsAccountLocale(window.location)
    ? await client.fetchQuery(sessionOptions(client)).catch(() => undefined)
    : undefined;
  const settings = account
    ? await client.fetchQuery(settingsOptions(account.id)).catch(() => undefined)
    : undefined;
  await initI18n((settings ? settings.locale : saved?.locale) ?? browserLocale());
  if (settings) await applyDisplay(settings);
  createRoot(root).render(
    <AppProviders client={client}>
      <RouterProvider router={createAppRouter()} />
    </AppProviders>,
  );
}

void start();
