import { expect, type Page } from "@playwright/test";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { promisify } from "node:util";
import type { Schemas } from "../src/lib/api";

const root = resolve(import.meta.dirname, "../../..");
const run = promisify(execFile);
const api = "/api/v1";

export async function fixture(args: string[], env = process.env) {
  const { stdout } = await run(
    "uv",
    [
      "run",
      "--project",
      "backend",
      "--locked",
      "--offline",
      "python",
      "tests/e2e/w3_fixtures.py",
      ...args,
    ],
    { cwd: root, env, timeout: 60_000 },
  );
  return stdout.trim();
}

export async function fixtureData<T>(args: string[]) {
  return JSON.parse(await fixture(args)) as T;
}

export async function signIn(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("Email or username").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

export async function read<T>(page: Page, path: string) {
  const reply = await page.request.get(api + path);
  await expect(reply).toBeOK();
  return (await reply.json()) as T;
}

async function post<T>(page: Page, path: string, data: object) {
  const csrf = (await page.context().cookies()).find(({ name }) => name === "__Host-gatherx-csrf");
  if (!csrf) throw new Error("Sign in before writing to the test API");
  const reply = await page.request.post(api + path, {
    data,
    headers: {
      Origin: new URL(page.url()).origin,
      "X-GatherX-Client": "web",
      "X-CSRF-Token": csrf.value,
      "Idempotency-Key": randomUUID(),
    },
  });
  await expect(reply).toBeOK();
  return (await reply.json()) as T;
}

export type Venue = Schemas["VenueSuggestion"];
export type Activity = Schemas["ActivityView"];
export type Seed = { categoryId: string; areaId: string };

export function makeVenue(page: Page, areaId: string, name: string) {
  return post<Venue>(page, "/venues", { area_id: areaId, name, address: "18 Jalan " + name });
}

export async function publish(
  host: Page,
  seed: Seed,
  title: string,
  venue: Venue,
  days: number,
  paid = false,
) {
  const starts = Date.now() + days * 86_400_000;
  const draft = await post<Activity>(host, "/activities", {
    category_id: seed.categoryId,
    title,
    starts_at: new Date(starts).toISOString(),
    ends_at: new Date(starts + 3_600_000).toISOString(),
    venue_id: venue.id,
    min_players: 2,
    max_players: 6,
    fee_minor_units: paid ? 1200 : 0,
    payment_note: paid ? "W6 fixture payment details" : null,
  });
  return post<Activity>(host, `/activities/${draft.id}/publish`, {
    version: draft.version,
    host_plays: true,
  });
}

export async function join(page: Page, item: Activity) {
  const seat = await post<Schemas["RsvpView"]>(page, `/activities/${item.id}/rsvps`, {
    version: item.version,
  });
  expect(seat.status).toBe("confirmed");
}

export function finish(item: Activity, ...options: string[]) {
  return fixtureData<{ day: string; verifiedAt: string }>([
    "w6-finish",
    item.public_slug,
    ...options,
  ]);
}

export function state(item: Activity) {
  return fixtureData<{
    events: { event_type: string; delivered: boolean; revision: string | null }[];
    awards: { id: string; user: string; code: string; at: string }[];
    ledger: { rsvp: string; user: string; category: string; revision: number; at: string }[];
    notices: { user: string; channel: string; badge: string }[];
  }>(["w6-badges", item.public_slug]);
}

/** Observe the actual socket upgrade before sending an event to the open page. */
export async function watchInbox(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Network.enable");
  const paths = new Map<string, string>();
  cdp.on("Network.webSocketCreated", ({ requestId, url }) => paths.set(requestId, url));
  const ready = new Promise<void>((resolve) => {
    cdp.on("Network.webSocketHandshakeResponseReceived", ({ requestId, response }) => {
      const url = paths.get(requestId);
      if (url && new URL(url).pathname === "/ws/me" && response.status === 101) resolve();
    });
  });
  await page.goto("/notifications");
  await ready;
  await cdp.detach();
  await expect(page.getByRole("heading", { name: "Notifications", level: 1 })).toBeVisible();
}
