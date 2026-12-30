import type { Page, Route } from "@playwright/test";
import type { Profile } from "../src/lib/api";

/** The mocked backend (page.route) of the activity page and the activity panel. */
export const AREA = "00000000-0000-4000-8000-000000000020";
export const STATE = "00000000-0000-4000-8000-000000000021";
export const VIEWER = "00000000-0000-4000-8000-000000000001";
export const profile: Profile = {
  id: VIEWER,
  email: "ada@example.com",
  email_verified: true,
  username: "ada",
  display_name: "Ada Lovelace",
  bio: null,
  home_area_id: AREA,
  interests: [],
  home_point: null,
  consents: [],
};
export const regions = [
  { id: STATE, parent_id: null, level: "state", code: "kl", name: "Kuala Lumpur", sort_order: 0 },
  { id: AREA, parent_id: STATE, level: "area", code: "cheras", name: "Cheras", sort_order: 0 },
];
export const badminton = {
  id: "00000000-0000-4000-8000-000000000031",
  code: "sports",
  name: "sports",
  icon: "trophy",
  is_pilot: true,
  is_outdoor: false,
  asks_level: true,
  sort_order: 1,
};
/** Where `World.asksLevel` is off, the same category asks no level, so joins go straight through. */
export const category = (world: World) => ({ ...badminton, asks_level: world.asksLevel === true });
export const ADDRESS = "Dewan Komuniti Cheras, Jalan Cheras 9, 56100 Kuala Lumpur";
export const MAPS = "https://www.google.com/maps/search/?api=1&query=Cheras+community+hall";

/** What the mocked server says about the viewer (`ActivityView.viewer`, T-W3.02). */
export type World = {
  role: "host" | "member" | "offered" | "waitlisted" | "visitor";
  actions: string[];
  joinBlocked?: string | null;
  rsvpStatus?: string | null;
  offerUntil?: string | null;
  position?: number | null;
  status?: string;
  startsAt?: string;
  fee?: number;
  confirmed?: number;
  waiting?: number;
  /** The host keeps their name private and the viewer is outside the activity (T-W6.01). */
  hostHidden?: boolean;
  /** The answer to each join, accept or cancel. */
  answer?: { status: number; json: unknown };
  /** How the world changes once an RSVP request is answered (what the refetch then shows). */
  after?: Partial<World>;
  /** PR 6: the category asks a joiner's level; the activity's level; the viewer's own and last. */
  asksLevel?: boolean;
  level?: string;
  rsvpLevel?: string | null;
  lastLevel?: string | null;
  title?: string;
  version?: number;
  visibility?: "public" | "unlisted" | "invite_only";
  /** The address of the host's photo. */
  cover?: string | null;
};

export const VISITOR: World = { role: "visitor", actions: ["join"] };
export const MEMBER: World = { role: "member", actions: ["leave"], rsvpStatus: "confirmed" };
export const RSVP_ID = "00000000-0000-4000-8000-000000000201";

export function activity(world: World) {
  const member = ["host", "member", "offered"].includes(world.role);
  return {
    id: "00000000-0000-4000-8000-000000000101",
    public_slug: "Game1abcde",
    title: world.title ?? "Doubles night, intermediate",
    description: "Shuttles provided.\nBring indoor shoes and water.",
    cover_url: world.cover ?? null,
    visibility: world.visibility ?? "public",
    category_id: badminton.id,
    asks_level: world.asksLevel === true,
    organiser_id: "00000000-0000-4000-8000-000000000099",
    organiser_name: world.hostHidden ? "Host" : "Mei Ling",
    organiser_hidden: world.hostHidden === true,
    status: world.status ?? "published",
    starts_at: world.startsAt ?? "2099-12-19T12:00:00Z",
    ends_at: "2099-12-19T14:00:00Z",
    min_players: 4,
    max_players: 8,
    level: world.level ?? "all_levels",
    fee_minor_units: world.fee ?? 1200,
    currency: "MYR",
    waitlist_capacity: 4,
    confirmed_count: world.confirmed ?? 3,
    waitlist_count: world.waiting ?? 0,
    cancelled_at: world.status === "cancelled" ? "2099-12-10T00:00:00Z" : null,
    version: world.version ?? 1,
    viewer: {
      role: world.role,
      actions: world.actions,
      join_blocked: world.joinBlocked ?? null,
      last_level: world.lastLevel ?? null,
      rsvp: world.rsvpStatus
        ? {
            id: RSVP_ID,
            status: world.rsvpStatus,
            version: 2,
            queued_at: "2099-12-01T00:00:00Z",
            offer_expires_at: world.offerUntil ?? null,
            position: world.position ?? null,
            level: world.rsvpLevel ?? null,
          }
        : null,
    },
    venue: {
      id: "00000000-0000-4000-8000-000000000050",
      name: "Cheras community hall",
      address: member ? ADDRESS : null,
      area_id: AREA,
      latitude: 3.1,
      longitude: 101.7,
      location_precision: member ? "exact" : "area",
      maps_url: member ? MAPS : null,
    },
  };
}

export type Sent = { path: string; body: unknown; key: string | null };

/**
 * The mocked backend. `world` is read on every request, so a test changes it and the next
 * refetch shows the new state. Every RSVP request is recorded in the returned list.
 */
export async function mockBackend(page: Page, world: World = VISITOR, { signedIn = true } = {}) {
  const sent: Sent[] = [];
  await page.route("**/api/v1/**", (route) =>
    route.fulfill({ status: 404, json: { error: { code: "NOT_FOUND", message: "x" } } }),
  );
  await page.route("**/api/v1/users/me", (route) =>
    signedIn
      ? route.fulfill({ json: profile })
      : route.fulfill({ status: 401, json: { error: { code: "AUTH_REQUIRED", message: "x" } } }),
  );
  await page.route("**/api/v1/regions", (route) => route.fulfill({ json: { items: regions } }));
  await page.route("**/api/v1/categories", (route) =>
    route.fulfill({ json: { items: [category(world)] } }),
  );
  await page.route("**/api/v1/users/me/category-prefs", (route) =>
    route.fulfill({ json: { category_ids: [badminton.id], is_default: true } }),
  );
  await page.route("**/api/v1/users/me/rsvps?*", (route) =>
    route.fulfill({ json: { items: [], next_cursor: null } }),
  );
  await page.route("**/api/v1/activities?*", (route) =>
    route.fulfill({ json: { items: [activity(world)], next_cursor: null, total_count: 1 } }),
  );
  await page.route("**/api/v1/activities/home-sections*", (route) =>
    route.fulfill({
      json: { sections: [{ category_id: badminton.id, items: [activity(world)] }] },
    }),
  );
  await page.route("**/api/v1/activities/Game1abcde", (route) =>
    route.fulfill({ json: activity(world) }),
  );
  const rsvp = async (route: Route) => {
    const request = route.request();
    sent.push({
      path: new URL(request.url()).pathname,
      body: request.postDataJSON() as unknown,
      key: await request.headerValue("Idempotency-Key"),
    });
    const answer = world.answer ?? {
      status: 200,
      json: {
        id: RSVP_ID,
        activity_id: activity(world).id,
        status: "confirmed",
        version: 3,
        queued_at: "2099-12-01T00:00:00Z",
        offer_expires_at: null,
      },
    };
    if (world.after) Object.assign(world, world.after, { after: undefined });
    return route.fulfill(answer);
  };
  await page.route("**/api/v1/activities/*/rsvps", rsvp);
  await page.route("**/api/v1/rsvps/*/accept", rsvp);
  await page.route("**/api/v1/rsvps/*/cancel", rsvp);
  await page.route("**/api/v1/rsvps/*/level", rsvp);
  await page.route("**/api/v1/recommendations?*", (route) =>
    route.fulfill({
      json: {
        recommendation_id: "00000000-0000-4000-8000-000000000060",
        items: [
          {
            impression_id: "00000000-0000-4000-8000-000000000070",
            position: 1,
            activity: activity(world),
          },
        ],
      },
    }),
  );
  await page.route("**/api/v1/recommendations/events", (route) => route.fulfill({ status: 204 }));
  await page.route("**/api/v1/auth/csrf", (route) =>
    route.fulfill({
      status: 204,
      headers: { "Set-Cookie": "__Host-gatherx-csrf=e2e; Path=/; Secure; SameSite=Lax" },
    }),
  );
  return sent;
}
