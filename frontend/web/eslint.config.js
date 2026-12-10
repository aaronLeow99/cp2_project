// @ts-check
// ESLint guardrails for the web app. Messages are written for coding agents:
// "<what is banned>. Root cause: <why>. Fix: <what to do instead>."
// Exceptions are file-scoped below (LEGACY); inline eslint-disable comments are ignored.
import js from "@eslint/js";
import { defineConfig } from "eslint/config";
import prettier from "eslint-config-prettier";
import jsxA11y from "eslint-plugin-jsx-a11y";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import tseslint from "typescript-eslint";

/** @typedef {{ name: string, message: string }} Path */
/** @typedef {{ group: string[], message: string }} Pattern */
/** @typedef {{ selector: string, message: string }} Syntax */

const MAP_LIBRARIES = [
  "leaflet",
  "leaflet/*",
  "react-leaflet",
  "maplibre-gl",
  "mapbox-gl",
  "@vis.gl/*",
  "@react-google-maps/*",
  "ol",
  "ol/*",
];

/** Import restrictions by name. */
const IMPORTS = {
  mapLibraries: /** @type {Pattern} */ ({
    group: MAP_LIBRARIES,
    message:
      "Map libraries are banned. Root cause: no map UI, map SDK or geocoding API in GatherX (ADR 0010, AGENTS.md section 7). Fix: show the area name and venue address as text, with the server-built maps_url link (T-W3.01).",
  }),
  bannedStack: /** @type {Pattern} */ ({
    group: [
      "moment",
      "redux",
      "@reduxjs/*",
      "react-redux",
      "socket.io-client",
      "styled-components",
      "@emotion/*",
    ],
    message:
      "This package is outside the fixed web stack. Root cause: web_architecture section 2 bans moment, Redux, Socket.IO and CSS-in-JS. Fix: date-fns with @date-fns/tz, TanStack Query or Zustand, src/lib/ws.ts, Tailwind with tokens.",
  }),
  mobile: /** @type {Pattern} */ ({
    group: ["**/mobile/**", "mobile/*"],
    message:
      "Importing frontend/mobile is banned. Root cause: the Android app is frozen and will be rebuilt from the web. Fix: put shared code in frontend/shared (schemas, i18n) or in the web app.",
  }),
  apiClient: /** @type {Pattern} */ ({
    group: ["@gatherx/api-client"],
    message:
      "Only src/features/*/api.ts and src/lib/api.ts may import @gatherx/api-client. Root cause: API calls spread through components cannot share query keys, CSRF handling or the single-flight refresh. Fix: add a function or query hook to src/features/<feature>/api.ts and call that.",
  }),
};

/** no-restricted-syntax entries by name. */
const SYNTAX = {
  innerHtml: /** @type {Syntax} */ ({
    selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']",
    message:
      "dangerouslySetInnerHTML is banned. Root cause: chat and user text are plain text (INV-22); raw HTML enables XSS. Fix: render the string as a text child and let React escape it.",
  }),
  attendanceProbability: /** @type {Syntax} */ ({
    selector: "Identifier[name=/^(p_attend|pAttend)$/], Literal[value=/^p_attend$/]",
    message:
      "Individual attendance probability must never reach the UI. Root cause: INV-13 forbids showing p_attend to anyone. Fix: show only the aggregate risk band the API returns for organisers.",
  }),
  uuid: /** @type {Syntax} */ ({
    selector:
      "Literal[value=/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/]",
    message:
      "Hard-coded UUIDs are banned. Root cause: ids differ between databases and drift from the backend. Fix: read them from the API, for example categories from GET /api/v1/categories, regions from GET /api/v1/regions.",
  }),
  queryClient: /** @type {Syntax} */ ({
    selector: "NewExpression[callee.name='QueryClient']",
    message:
      "new QueryClient() is allowed only in src/app/providers.tsx. Root cause: a client per page splits the cache and breaks invalidation across pages. Fix: use the app-wide client with useQueryClient().",
  }),
  tailwindHex: /** @type {Syntax} */ ({
    selector:
      ":matches(Literal[value=/\\[#[0-9a-fA-F]{3,8}\\]/], TemplateElement[value.raw=/\\[#[0-9a-fA-F]{3,8}\\]/])",
    message:
      "Tailwind arbitrary hex colours like bg-[#20503b] are banned. Root cause: colours must come from tokens so light and dark themes stay consistent. Fix: add a token in src/styles/tokens.css and use the Tailwind class mapped to it.",
  }),
  hexColor: /** @type {Syntax} */ ({
    selector:
      ":matches(Literal[value=/(^|[^\\[\\w])#[0-9a-fA-F]{3,8}\\b/], TemplateElement[value.raw=/(^|[^\\[\\w])#[0-9a-fA-F]{3,8}\\b/])",
    message:
      "Hex colour literals are banned in .ts and .tsx. Root cause: colours must come from tokens so light and dark themes stay consistent. Fix: add a token in src/styles/tokens.css and use var(--token) or its Tailwind class.",
  }),
};

/** Browser globals banned in modules that the Android rebuild reuses (web AGENTS rule 15). */
const BROWSER_GLOBALS = [
  "window",
  "document",
  "localStorage",
  "sessionStorage",
  "navigator",
  "location",
].map((name) => ({
  name,
  message: `${name} is banned here. Root cause: api.ts, schemas, formatters and time helpers are reused by the Android rebuild and must not touch browser APIs (web AGENTS rule 15). Fix: take the value as a parameter, or read it in src/lib/api.ts or a component.`,
}));

/** Layer boundaries (web_architecture section 3): key = files, value = banned import globs. */
const LAYERS = {
  "src/lib/**": ["**/app/**", "**/routes/**", "**/features/**", "**/components/**"],
  "src/components/**": ["**/app/**", "**/routes/**", "**/features/**"],
  "src/features/**": ["**/app/**", "**/routes/**"],
};

/**
 * Existing violations, exempt only from the named restrictions until the task that removes
 * them. T-W1.01 must empty this list (T-W3.01 for the map, T-W2.04 for category ids).
 * @type {Record<string, string[]>}
 */
const LEGACY = {
  "src/main.tsx": ["apiClient"],
  "src/session.ts": ["apiClient"],
  "src/organiser/activities.ts": ["apiClient"],
  "src/organiser/ActivityEditor.tsx": ["uuid"],
  "src/organiser/OrganiserPage.tsx": ["queryClient"],
  "src/organiser/VenueMap.tsx": ["mapLibraries", "hexColor"],
};

/**
 * @param {{ skip?: string[], layer?: string[], allowApiClient?: boolean }} options
 * @returns {import("eslint").Linter.RulesRecord}
 */
function restrictions({ skip = [], layer = [], allowApiClient = false } = {}) {
  const imports = Object.entries(IMPORTS)
    .filter(([key]) => !skip.includes(key) && !(allowApiClient && key === "apiClient"))
    .map(([, pattern]) => pattern);
  if (layer.length > 0) {
    imports.push({
      group: layer,
      message:
        "This import crosses a layer boundary. Root cause: web_architecture section 3 allows routes -> features -> components and lib, never the reverse. Fix: move the shared piece down into src/components or src/lib, or pass it in as a prop.",
    });
  }
  const syntax = Object.entries(SYNTAX)
    .filter(([key]) => !skip.includes(key))
    .map(([, entry]) => entry);
  return {
    "no-restricted-imports": ["error", { patterns: imports }],
    "no-restricted-syntax": ["error", ...syntax],
  };
}

export default defineConfig(
  { ignores: ["dist/", "node_modules/", "playwright-report/", "test-results/"] },
  {
    linterOptions: { noInlineConfig: true, reportUnusedDisableDirectives: "error" },
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["src/**/*.{ts,tsx}"],
    extends: [reactHooks.configs.flat.recommended, jsxA11y.flatConfigs.recommended],
    languageOptions: { globals: globals.browser },
    rules: restrictions(),
  },
  ...Object.entries(LAYERS).map(([files, layer]) => ({
    files: [files],
    rules: restrictions({ layer }),
  })),
  {
    files: ["src/features/*/api.ts", "src/lib/api.ts"],
    rules: restrictions({ layer: LAYERS["src/features/**"], allowApiClient: true }),
  },
  {
    files: ["src/app/providers.tsx"],
    rules: restrictions({ skip: ["queryClient"] }),
  },
  {
    files: ["src/features/*/api.ts", "src/lib/time.ts", "src/lib/format*.ts", "src/**/schemas*.ts"],
    rules: { "no-restricted-globals": ["error", ...BROWSER_GLOBALS] },
  },
  ...Object.entries(LEGACY).map(([file, skip]) => ({
    files: [file],
    rules: restrictions({ skip }),
  })),
  {
    files: ["*.{js,ts}", "e2e/**/*.ts"],
    languageOptions: { globals: globals.node },
  },
  prettier,
);
