// @vitest-environment node
// Proves every web guardrail in eslint.config.js fires on bad code and stays quiet on good code.
import { existsSync } from "node:fs";
import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";
import { UI_TEXT_EXEMPT } from "./eslint.config.js";

const eslint = new ESLint({ cwd: import.meta.dirname });

async function problems(filePath: string, code: string) {
  const [result] = await eslint.lintText(code, { filePath });
  return result.messages.map((message) => ({
    rule: message.ruleId,
    message: message.message,
    severity: message.severity,
  }));
}

async function expectBanned(filePath: string, code: string, rule: string, text: string) {
  const found = await problems(filePath, code);
  expect(found).toContainEqual(
    expect.objectContaining({ rule, severity: 2, message: expect.stringContaining(text) }),
  );
  return found;
}

const COMPONENT = "src/features/activities/components/Card.tsx";

describe("web guardrails fire", () => {
  it.each([
    ["leaflet", 'import "leaflet";'],
    ["react-leaflet", 'import { MapContainer } from "react-leaflet";\nvoid MapContainer;'],
    ["leaflet css", 'import "leaflet/dist/leaflet.css";'],
    ["maplibre", 'import maplibre from "maplibre-gl";\nvoid maplibre;'],
  ])("bans map library %s", async (_name, code) => {
    await expectBanned(COMPONENT, code, "no-restricted-imports", "Map libraries are banned");
  });

  it.each([
    ["a state of its own", "<Dialog open={open} onOpenChange={setOpen} />"],
    ["no state", "<Dialog />"],
    ["a sheet", "<Sheet open={value !== null} />"],
  ])("bans a window that Back does not close: %s", async (_name, element) => {
    const code = `import { Dialog, Sheet } from "../../../components/ui/any";\nexport const x = (open: boolean, setOpen: () => void, value: null) => ${element};\nvoid [Dialog, Sheet];`;
    await expectBanned(COMPONENT, code, "no-restricted-syntax", "without useOverlay is banned");
  });

  it("allows a window opened with useOverlay", async () => {
    const code =
      'import { Dialog } from "../../../components/ui/dialog";\nimport { useOverlay } from "../../../lib/overlay-history";\nexport function X() {\n  const x = useOverlay();\n  return <Dialog open={x.open} onOpenChange={x.onOpenChange} />;\n}';
    expect(await problems(COMPONENT, code)).toEqual([]);
  });

  it("bans packages outside the stack", async () => {
    const code = 'import moment from "moment";\nvoid moment;';
    await expectBanned(COMPONENT, code, "no-restricted-imports", "outside the fixed web stack");
  });

  it("bans importing frontend/mobile", async () => {
    const code = 'import { x } from "../../../../mobile/src/x";\nvoid x;';
    await expectBanned(COMPONENT, code, "no-restricted-imports", "frontend/mobile is banned");
  });

  it("bans the API client outside features/*/api.ts and lib/api.ts", async () => {
    const code = 'import { createApiClient } from "@gatherx/api-client";\nvoid createApiClient;';
    await expectBanned("src/routes/Home.tsx", code, "no-restricted-imports", "Only src/features");
    expect(await problems("src/features/activities/api.ts", code)).toEqual([]);
    expect(await problems("src/lib/api.ts", code)).toEqual([]);
  });

  it("bans imports that cross a layer boundary", async () => {
    const code = 'import { x } from "../features/activities/api";\nvoid x;';
    await expectBanned("src/lib/time.ts", code, "no-restricted-imports", "layer boundary");
    const component = 'import { y } from "../../features/chat/api";\nvoid y;';
    await expectBanned(
      "src/components/common/Chip.tsx",
      component,
      "no-restricted-imports",
      "layer",
    );
  });

  it.each([
    [
      "ui -> query",
      "src/components/ui/button.tsx",
      'import { useQuery } from "@tanstack/react-query";',
    ],
    [
      "ui -> common",
      "src/components/ui/card.tsx",
      'import { ActivityCard } from "../common/ActivityCard";',
    ],
    [
      "ui -> feature api",
      "src/components/ui/card.tsx",
      'import { x } from "../../features/chat/api";',
    ],
    ["ui -> router", "src/components/ui/card.tsx", 'import { Link } from "react-router";'],
    ["common -> lib/api", "src/components/common/Chip.tsx", 'import { api } from "../../lib/api";'],
    [
      "common -> query",
      "src/components/common/Chip.tsx",
      'import { useMutation } from "@tanstack/react-query";',
    ],
    [
      "common -> navigate",
      "src/components/common/Chip.tsx",
      'import { useNavigate } from "react-router";',
    ],
    [
      "common -> route",
      "src/components/common/Chip.tsx",
      'import { Home } from "../../routes/Home";',
    ],
  ])("bans %s in the UI layers (ui-spec section 1.1)", async (_name, filePath, code) => {
    await expectBanned(
      filePath,
      `${code}\nexport {};`,
      "@typescript-eslint/no-restricted-imports",
      "ui-spec layer rules",
    );
  });

  it("allows type imports, cn, i18n and plain links in the UI layers", async () => {
    const ui =
      'import { cn } from "../../lib/cn";\nimport type { Schemas } from "../../lib/api";\nexport const c = cn("a");\nexport type S = Schemas;';
    expect(await problems("src/components/ui/card.tsx", ui)).toEqual([]);
    const common =
      'import { Link } from "react-router";\nimport type { Schemas } from "../../lib/api";\nexport { Link };\nexport type S = Schemas;';
    expect(await problems("src/components/common/Chip.tsx", common)).toEqual([]);
  });

  it("bans dangerouslySetInnerHTML", async () => {
    const code = "export const A = () => <p dangerouslySetInnerHTML={{ __html: 'x' }} />;";
    await expectBanned(COMPONENT, code, "no-restricted-syntax", "INV-22");
  });

  it("bans the individual attendance probability", async () => {
    const code = "export const show = (row: { p_attend: number }) => row.p_attend;";
    await expectBanned(COMPONENT, code, "no-restricted-syntax", "INV-13");
  });

  it("bans hard-coded UUIDs", async () => {
    const code = 'export const futsal = "498d10d3-df01-4dec-a2bc-2c181696f57c";';
    await expectBanned(COMPONENT, code, "no-restricted-syntax", "Hard-coded UUIDs");
  });

  it("bans new QueryClient outside app/providers.tsx", async () => {
    const code =
      'import { QueryClient } from "@tanstack/react-query";\nexport const c = new QueryClient();';
    await expectBanned(
      "src/routes/Home.tsx",
      code,
      "no-restricted-syntax",
      "src/app/providers.tsx",
    );
    expect(await problems("src/app/providers.tsx", code)).toEqual([]);
  });

  it.each([
    ["string", 'export const colour = "#20503b";'],
    ["short", 'export const style = { color: "#fff" };'],
    ["template", "export const shadow = `0 0 4px #20503bcc`;"],
    ["ts file", 'export const brand = "#FFAA00";', "src/lib/colours.ts"],
  ])("bans a hex colour literal (%s)", async (_name, code, file = COMPONENT) => {
    await expectBanned(file, code, "no-restricted-syntax", "Hex colour literals are banned");
  });

  it.each([
    ["className", 'export const A = () => <div className="bg-[#20503b] p-4" />;'],
    ["template", "export const cls = (on: boolean) => `text-[#fff] ${on ? 'a' : 'b'}`;"],
  ])("bans Tailwind arbitrary hex colours (%s) with one message", async (_name, code) => {
    const found = await expectBanned(COMPONENT, code, "no-restricted-syntax", "bg-[#20503b]");
    expect(found.filter((problem) => problem.rule === "no-restricted-syntax")).toHaveLength(1);
  });

  it("bans browser globals in modules reused by the Android rebuild", async () => {
    const code = "export const origin = () => window.location.origin;";
    await expectBanned(
      "src/features/chat/api.ts",
      code,
      "no-restricted-globals",
      "must not touch browser APIs",
    );
    await expectBanned(
      "src/lib/time.ts",
      "export const z = () => navigator.language;",
      "no-restricted-globals",
      "must not touch browser APIs",
    );
  });

  it.each([
    ["JSX text", "export const A = () => <p>Sign in</p>;"],
    ["Chinese JSX text", "export const A = () => <p>登录</p>;"],
    ["string child", 'export const A = () => <p>{"Sign in"}</p>;'],
    ["conditional child", 'export const A = (b: boolean) => <p>{b ? "Please wait" : "Go"}</p>;'],
    ["logical child", 'export const A = (b: boolean) => <p>{b && "Saved"}</p>;'],
    ["template child", "export const A = (n: string) => <h1>{`Welcome, ${n}`}</h1>;"],
    ["fragment child", 'export const A = () => <>{"Retry"}</>;'],
    ["aria-label", 'export const A = () => <button aria-label="Close" />;'],
    ["placeholder", 'export const A = () => <input placeholder={"Friday futsal"} />;'],
    ["title", "export const A = (n: string) => <abbr title={`Area ${n}`} />;"],
    ["alt", 'export const A = () => <img alt="Cover" src="x.png" />;'],
    [
      "*Label prop",
      'export const A = () => <Dialog closeLabel="Close" />;\ndeclare const Dialog: any;',
    ],
  ])("bans hard-coded UI text (%s)", async (_name, code) => {
    await expectBanned(COMPONENT, code, "no-restricted-syntax", "Hard-coded UI text is banned");
  });

  it("keeps every other rule on files exempt from the UI text rule", async () => {
    const editor = "src/features/devtools/components/UiGallery.tsx";
    await expectBanned(editor, 'export const c = "#fff";', "no-restricted-syntax", "Hex colour");
    await expectBanned(
      editor,
      'import { x } from "../../../app/providers";\nvoid x;',
      "no-restricted-imports",
      "layer boundary",
    );
    await expectBanned(
      "src/features/auth/components/AuthPage.test.tsx",
      'import { x } from "../../../app/providers";\nvoid x;',
      "no-restricted-imports",
      "layer boundary",
    );
  });

  it("checks the paths of the old console removed in T-W1.04", async () => {
    await expectBanned(
      "src/features/activities/components/OrganiserPage.tsx",
      "export const A = () => <p>Sign in</p>;",
      "no-restricted-syntax",
      "Hard-coded UI text is banned",
    );
  });

  it("lists only existing files as UI text exemptions, each with a reason", () => {
    for (const [glob, reason] of Object.entries(UI_TEXT_EXEMPT)) {
      expect(reason, glob).toMatch(/^(permanent: |T-W\d\.\d{2} )/);
      if (!glob.includes("*")) expect(existsSync(glob), glob).toBe(true);
    }
  });

  it("ignores inline disable comments", async () => {
    const code = '// eslint-disable-next-line no-restricted-syntax\nexport const c = "#fff";';
    await expectBanned(COMPONENT, code, "no-restricted-syntax", "Hex colour literals");
  });

  it("has no legacy exemptions: files emptied from LEGACY in T-W1.01 are fully checked", async () => {
    const features = "src/features/activities/components";
    await expectBanned(
      `${features}/VenueMap.tsx`,
      'import "leaflet";',
      "no-restricted-imports",
      "Map libraries",
    );
    await expectBanned(
      `${features}/VenueMap.tsx`,
      'export const c = "#e6eee4";',
      "no-restricted-syntax",
      "Hex colour",
    );
    await expectBanned(
      `${features}/ActivityEditor.tsx`,
      'export const id = "498d10d3-df01-4dec-a2bc-2c181696f57c";',
      "no-restricted-syntax",
      "Hard-coded UUIDs",
    );
    await expectBanned(
      "src/main.tsx",
      'import { createApiClient } from "@gatherx/api-client";\nvoid createApiClient;',
      "no-restricted-imports",
      "@gatherx/api-client",
    );
    await expectBanned(
      `${features}/OrganiserPage.tsx`,
      'import { QueryClient } from "@tanstack/react-query";\nexport const c = new QueryClient();',
      "no-restricted-syntax",
      "new QueryClient",
    );
  });
});

describe("web guardrails allow", () => {
  it("token-based code without banned patterns", async () => {
    const code = [
      'import { useQuery } from "@tanstack/react-query";',
      'import { activityQuery } from "../api";',
      "export function Card({ id }: { id: string }) {",
      "  const activity = useQuery(activityQuery(id));",
      '  return <a className="bg-primary text-foreground" href="#details">{activity.data?.title}</a>;',
      "}",
    ].join("\n");
    expect(await problems(COMPONENT, code)).toEqual([]);
  });

  it("translated text, single letters, numbers and non-text attributes", async () => {
    const code = [
      'import { useAppTranslation } from "../../../lib/i18n";',
      "export function Card({ count }: { count: number }) {",
      "  const { t } = useAppTranslation();",
      "  return (",
      '    <a className="bg-primary px-4" href="/status" aria-hidden="true" lang="zh-CN">',
      '      <span aria-hidden="true">G</span> {t("common:systemStatus")} · {count}/8 {" "}',
      '      <input type="email" autoComplete="username" aria-label={t("auth:field.email")} />',
      "    </a>",
      "  );",
      "}",
    ].join("\n");
    expect(await problems(COMPONENT, code)).toEqual([]);
  });

  it.each([
    ["a test", "src/features/auth/components/AuthPage.test.tsx"],
    ["a test helper", "src/test/render.tsx"],
    ["the dev gallery", "src/features/devtools/components/UiGallery.tsx"],
  ])("hard-coded text in %s", async (_name, file) => {
    const code = 'export const A = () => <p title="Hello">Sign in</p>;';
    expect(await problems(file, code)).toEqual([]);
  });
});
