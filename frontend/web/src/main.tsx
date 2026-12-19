import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router/dom";
import { config as configureZod } from "zod/v4/core";
import { AppProviders } from "./app/providers";
import { createAppRouter } from "./app/router";
import { readDisplayCache } from "./lib/display";
import { browserLocale, initI18n } from "./lib/i18n";
import { applyTheme } from "./lib/theme";
import "./styles/fonts";
import "./styles/globals.css";

// The Web CSP blocks runtime code generation. Use the parser Zod already falls back to.
configureZod({ jitless: true });

// The saved settings from the last visit (public/theme-init.js already set the theme), else the
// OS theme and the browser language. The shell then applies what the API says (T-W1.07).
const saved = readDisplayCache();
applyTheme(saved?.theme ?? "system");
initI18n(saved?.locale ?? browserLocale());

const root = document.getElementById("root");
if (!root) throw new Error("Missing React root");
createRoot(root).render(
  <AppProviders>
    <RouterProvider router={createAppRouter()} />
  </AppProviders>,
);
