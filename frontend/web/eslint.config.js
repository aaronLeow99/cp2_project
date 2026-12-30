// @ts-check
// ESLint guardrails for the web app. Every message says:
// "<what is banned>. Root cause: <why>. Fix: <what to do instead>."
// Exceptions are file-scoped below (LEGACY, UI_TEXT_EXEMPT); inline eslint-disable comments are
// ignored.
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
      "Map libraries are banned. Root cause: no map UI, map SDK or geocoding API in GatherX; maps are out of scope (ADR 0010). Fix: show the area name and venue address as text, with the server-built maps_url link (T-W3.01).",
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
      "Importing frontend/mobile is banned. Root cause: the web and the Android app are separate clients and the web never imports the app. Fix: keep the code in the web app; moving web code to frontend/shared needs the owner's approval.",
  }),
  sharedSchemas: /** @type {Pattern} */ ({
    group: ["@gatherx/schemas"],
    message:
      "Import the shared schemas through src/lib/schemas.ts. Root cause: the Web CSP needs Zod set to jitless before any schema is built, and that setting lives in src/lib/zod-config.ts, which only src/lib/schemas.ts loads first. A direct import can build a schema before it runs. Fix: import from the relative path to src/lib/schemas.",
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
  overlay: /** @type {Syntax} */ ({
    selector:
      "JSXOpeningElement[name.name=/^(Dialog|Sheet)$/]:not(:has(JSXAttribute[name.name='open'] > JSXExpressionContainer > MemberExpression[property.name='open']))",
    message:
      "A Dialog or Sheet without useOverlay is banned. Root cause: Back must close a window before it leaves the page (ui-spec 6.1), and a window kept in useState has no entry in the browser's history. Fix: const dialog = useOverlay() from src/lib/overlay-history.ts, then <Dialog open={dialog.open} onOpenChange={dialog.onOpenChange}>; with typed input also <OverlayGuard dirty={...} /> inside.",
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

/** Letters in a word (two or more Latin letters, or any CJK character): text a user would read. */
const WORDS = "/[A-Za-z]{2,}|[\\u3400-\\u9fff]/";
const UI_TEXT_MESSAGE =
  'Hard-coded UI text is banned. Root cause: every screen ships in en, zh-CN and ms, so a literal stays English for everyone. Fix: add the key to frontend/shared/i18n/{en,zh-CN,ms}/<namespace>.json (the ms key also to review.json) and render t("namespace:key") from useAppTranslation() in src/lib/i18n.ts.';
/** Attributes whose value is read out or shown: aria text, placeholder, title, alt, *Label props. */
const TEXT_ATTRIBUTES =
  "/^(aria-(label|description|placeholder|roledescription|valuetext)|placeholder|title|alt|label|\\w+Label)$/";

/** no-restricted-syntax entries for hard-coded UI text (T-W1.03). */
const UI_TEXT = /** @type {Syntax[]} */ (
  [
    `JSXText[value=${WORDS}]`,
    `:matches(JSXElement, JSXFragment) > JSXExpressionContainer > Literal[value=${WORDS}]`,
    `:matches(JSXElement, JSXFragment) > JSXExpressionContainer > :matches(ConditionalExpression, LogicalExpression) > Literal[value=${WORDS}]`,
    `:matches(JSXElement, JSXFragment) > JSXExpressionContainer > TemplateLiteral > TemplateElement[value.raw=${WORDS}]`,
    `JSXAttribute[name.name=${TEXT_ATTRIBUTES}] > Literal[value=${WORDS}]`,
    `JSXAttribute[name.name=${TEXT_ATTRIBUTES}] > JSXExpressionContainer > Literal[value=${WORDS}]`,
    `JSXAttribute[name.name=${TEXT_ATTRIBUTES}] > JSXExpressionContainer > TemplateLiteral > TemplateElement[value.raw=${WORDS}]`,
  ].map((selector) => ({ selector, message: UI_TEXT_MESSAGE }))
);

/**
 * Files allowed to hard-code UI text: glob -> why, and when the exemption ends. Adding an entry
 * needs the owner's approval; a dated entry is removed by the task it names.
 * @type {Record<string, string>}
 */
export const UI_TEXT_EXEMPT = {
  "src/**/*.test.tsx": "permanent: tests render and assert on text",
  "src/test/**": "permanent: test helpers",
  "src/features/devtools/**": "permanent: /dev/ui is dev-only and English only",
};

/** Browser globals banned in modules that the Android rebuild reuses. */
const BROWSER_GLOBALS = [
  "window",
  "document",
  "localStorage",
  "sessionStorage",
  "navigator",
  "location",
].map((name) => ({
  name,
  message: `${name} is banned here. Root cause: api.ts, schemas, formatters and time helpers are reused by the Android rebuild and must not touch browser APIs. Fix: take the value as a parameter, or read it in src/lib/api.ts or a component.`,
}));

/** Layer boundaries (web_architecture section 3): key = files, value = banned import globs. */
const LAYERS = {
  "src/lib/**": ["**/app/**", "**/routes/**", "**/features/**", "**/components/**"],
  "src/components/**": ["**/app/**", "**/routes/**", "**/features/**"],
  "src/features/**": ["**/app/**", "**/routes/**"],
};

/**
 * UI layers inside src/components (ui-spec section 1.1). Checked with the typescript-eslint rule,
 * which lets `import type` through, so it never replaces the no-restricted-imports blocks above.
 * components/ui is L1/L2 (no business, no data, no routing); components/common is L3 (no data,
 * no imperative navigation; a plain <Link> is fine). Violations at the start: 0 for both.
 */
const UI_LAYER_MESSAGE =
  "This import breaks the ui-spec layer rules (section 1.1). Root cause: components/ui (L1, L2) may use only tokens and other primitives, and components/common (L3) receives data and actions through props; neither fetches, mutates or navigates. Fix: move the call up into the feature or route and pass the result or a callback (onJoin, onVote) down as props.";
const DATA_IMPORTS = [
  "@tanstack/react-query",
  "@gatherx/api-client",
  "**/lib/api",
  "**/lib/api.ts",
  "**/lib/ws",
  "**/lib/ws.ts",
  "**/api",
  "**/api.ts",
];
const UI_LAYERS = {
  "src/components/ui/**/*.{ts,tsx}": {
    patterns: [
      {
        group: [
          ...DATA_IMPORTS,
          "**/components/common/**",
          "../common/**",
          "**/features/**",
          "**/routes/**",
          "**/app/**",
          "react-router",
          "react-router/*",
        ],
        allowTypeImports: true,
        message: UI_LAYER_MESSAGE,
      },
    ],
  },
  "src/components/common/**/*.{ts,tsx}": {
    paths: [
      {
        name: "react-router",
        importNames: ["useNavigate", "redirect"],
        message: UI_LAYER_MESSAGE,
      },
    ],
    patterns: [
      {
        group: [...DATA_IMPORTS, "**/features/**", "**/routes/**", "**/app/**"],
        allowTypeImports: true,
        message: UI_LAYER_MESSAGE,
      },
    ],
  },
};

/**
 * File-scoped exemptions from named restrictions: file path -> restriction keys. Emptied in
 * T-W1.01; adding an entry needs the owner's approval and a removal task in PLAN.md.
 * @type {Record<string, string[]>}
 */
const LEGACY = {};

/** Windows that Back closes in another way; each file says how. */
const OWN_BACK = {
  "src/app/layouts/ActivityPanelHost.tsx": [],
  "src/features/notifications/components/OfferPopup.tsx": LAYERS["src/features/**"],
  "src/components/common/OverlayGuard.tsx": LAYERS["src/components/**"],
  "src/features/devtools/**": LAYERS["src/features/**"],
  "src/components/ui/*.test.tsx": LAYERS["src/components/**"],
  "src/features/**/*.test.tsx": LAYERS["src/features/**"],
};

/**
 * @param {{ skip?: string[], layer?: string[], allowApiClient?: boolean, uiText?: boolean }} options
 * @returns {import("eslint").Linter.RulesRecord}
 */
function restrictions({ skip = [], layer = [], allowApiClient = false, uiText = true } = {}) {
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
  if (uiText) syntax.push(...UI_TEXT);
  return {
    "no-restricted-imports": ["error", { patterns: imports }],
    "no-restricted-syntax": ["error", ...syntax],
  };
}

/**
 * A restrictions block plus its UI-text exemption: the same rules without UI_TEXT for exempt files
 * inside `files` (a nested array means "matches both"). no-restricted-syntax is replaced wholesale
 * by the last matching block, so every block carries its own exemption right after it.
 * @param {string[]} files
 * @param {Parameters<typeof restrictions>[0]} [options]
 * @returns {import("eslint").Linter.Config[]}
 */
function checked(files, options = {}) {
  const exempt = Object.keys(UI_TEXT_EXEMPT);
  return [
    { files, rules: restrictions(options) },
    {
      files: files.flatMap((glob) => exempt.map((file) => [glob, file])),
      rules: restrictions({ ...options, uiText: false }),
    },
  ];
}

export default defineConfig(
  { ignores: ["dist/", "node_modules/", "playwright-report/", "test-results/", "screenshots/"] },
  {
    linterOptions: { noInlineConfig: true, reportUnusedDisableDirectives: "error" },
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["src/**/*.{ts,tsx}"],
    extends: [reactHooks.configs.flat.recommended, jsxA11y.flatConfigs.recommended],
    languageOptions: { globals: globals.browser },
  },
  ...checked(["src/**/*.{ts,tsx}"]),
  ...Object.entries(LAYERS).flatMap(([files, layer]) => checked([files], { layer })),
  ...checked(["src/features/*/api.ts", "src/lib/api.ts"], {
    layer: LAYERS["src/features/**"],
    allowApiClient: true,
  }),
  ...Object.entries(OWN_BACK).flatMap(([file, layer]) =>
    checked([file], { layer, skip: ["overlay"] }),
  ),
  ...checked(["src/app/providers.tsx"], { skip: ["queryClient"] }),
  ...checked(["src/lib/schemas.ts"], { skip: ["sharedSchemas"], layer: LAYERS["src/lib/**"] }),
  {
    files: ["src/features/*/api.ts", "src/lib/time.ts", "src/lib/format*.ts", "src/**/schemas*.ts"],
    rules: { "no-restricted-globals": ["error", ...BROWSER_GLOBALS] },
  },
  ...Object.entries(UI_LAYERS).map(([files, options]) => ({
    files: [files],
    ignores: ["**/*.test.{ts,tsx}"],
    rules: { "@typescript-eslint/no-restricted-imports": ["error", options] },
  })),
  ...Object.entries(LEGACY).flatMap(([file, skip]) => checked([file], { skip })),
  {
    // Plain scripts served as they are (public/theme-init.js runs before the app).
    files: ["public/**/*.js"],
    languageOptions: { globals: globals.browser, sourceType: "script" },
  },
  {
    files: ["*.{js,ts}", "e2e/**/*.ts", "scripts/**/*.mjs"],
    languageOptions: { globals: globals.node },
  },
  prettier,
);
