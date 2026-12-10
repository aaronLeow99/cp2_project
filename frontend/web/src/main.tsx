import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router/dom";
import { AppProviders } from "./app/providers";
import { createAppRouter } from "./app/router";
import { browserLocale, initI18n } from "./lib/i18n";
import { applyTheme } from "./lib/theme";
import "./styles/fonts";
import "./styles/globals.css";

// Follow the OS theme until T-W1.07 stores the user's choice.
applyTheme("system");
// Follow the browser language until T-W1.07 stores the user's choice.
initI18n(browserLocale());

const root = document.getElementById("root");
if (!root) throw new Error("Missing React root");
createRoot(root).render(
  <AppProviders>
    <RouterProvider router={createAppRouter()} />
  </AppProviders>,
);
