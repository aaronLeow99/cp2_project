import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { createMemoryRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { initI18n } from "../../../lib/i18n";
import { renderWithProviders } from "../../../test/render";
import { server } from "../../../test/server";
import { OnboardingPage } from "./OnboardingPage";

const CSRF = "test-csrf-token";
const profile = {
  id: crypto.randomUUID(),
  email: "ada@example.com",
  email_verified: true,
  username: null as string | null,
  display_name: "Ada",
  bio: null,
  home_area_id: null as string | null,
  interests: [],
  home_point: null,
  consents: [],
};
const COUNTRY = crypto.randomUUID();
const SELANGOR = crypto.randomUUID();
const KL = crypto.randomUUID();
const PJ = crypto.randomUUID();
const region = (id: string, parent: string | null, level: string, name: string, order: number) => ({
  id,
  parent_id: parent,
  level,
  code: name.toLowerCase().replaceAll(" ", "-"),
  name,
  sort_order: order,
});
const regions = [
  region(COUNTRY, null, "country", "Malaysia", 0),
  region(KL, COUNTRY, "state", "Kuala Lumpur", 1),
  region(SELANGOR, COUNTRY, "state", "Selangor", 2),
  region(crypto.randomUUID(), KL, "area", "Bukit Bintang", 0),
  region(PJ, SELANGOR, "area", "Petaling Jaya", 0),
];
const CODES = [
  "fitness-wellness",
  "sports",
  "tabletop-games",
  "video-games",
  "music-performance",
  "outdoor-adventure",
];
const categories = CODES.map((code, index) => ({
  id: `cat-${code}`,
  code,
  name: code,
  icon: "circle",
  is_pilot: index < 3,
  is_outdoor: false,
  asks_level: true,
  sort_order: index,
}));

type Calls = { interests?: unknown; patch?: unknown };

function backend({ patchStatus = 200, regionsStatus = 200 } = {}) {
  const calls: Calls = {};
  let saved = profile;
  server.use(
    http.get("*/api/v1/users/me", () => HttpResponse.json(saved)),
    http.get("*/api/v1/regions", () =>
      regionsStatus === 200
        ? HttpResponse.json({ items: regions })
        : HttpResponse.json({ error: { code: "X", message: "x" } }, { status: regionsStatus }),
    ),
    http.get("*/api/v1/categories", () => HttpResponse.json({ items: categories })),
    http.put("*/api/v1/users/me/interests", async ({ request }) => {
      const interests = (await request.json()) as object[];
      calls.interests = interests;
      return HttpResponse.json(interests);
    }),
    http.patch("*/api/v1/users/me", async ({ request }) => {
      calls.patch = await request.json();
      if (patchStatus === 409) {
        return HttpResponse.json(
          { error: { code: "USERNAME_TAKEN", message: "x" } },
          { status: 409 },
        );
      }
      if (patchStatus !== 200) {
        return HttpResponse.json({ error: { code: "X", message: "x" } }, { status: patchStatus });
      }
      saved = { ...profile, ...(calls.patch as object) };
      return HttpResponse.json(saved);
    }),
  );
  return calls;
}

function renderAt(path = "/onboarding?next=%2Fexplore") {
  const router = createMemoryRouter(
    [
      { path: "/onboarding", element: <OnboardingPage /> },
      { path: "/", element: <p>Home page</p> },
      { path: "/explore", element: <p>Explore page</p> },
    ],
    { initialEntries: [path] },
  );
  renderWithProviders(<RouterProvider router={router} />);
}

async function fill(user: ReturnType<typeof userEvent.setup>) {
  await user.type(await screen.findByLabelText("Username"), " Ada_L ");
  await user.selectOptions(await screen.findByLabelText("State"), "Selangor");
  await user.selectOptions(screen.getByLabelText("Area"), "Petaling Jaya");
  await user.click(await screen.findByRole("checkbox", { name: "Fitness & Wellness" }));
  const level = screen.getByRole("group", { name: "Your level in Fitness & Wellness" });
  await user.click(within(level).getByRole("radio", { name: "Intermediate" }));
}

beforeEach(() => {
  document.cookie = `__Host-gatherx-csrf=${CSRF}; Path=/; Secure`;
});
afterEach(() => {
  document.cookie = "__Host-gatherx-csrf=; Path=/; Secure; Max-Age=0";
});

describe("OnboardingPage", () => {
  it("saves interests, then the username and area, and goes on to ?next=", async () => {
    const calls = backend();
    const user = userEvent.setup();
    renderAt();
    expect(await screen.findByRole("heading", { name: "Set up your profile" })).toBeVisible();
    await fill(user);
    await user.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByText("Explore page")).toBeInTheDocument();
    expect(calls.interests).toEqual([{ category_id: "cat-fitness-wellness", self_skill: 3 }]);
    expect(calls.patch).toEqual({ username: "ada_l", home_area_id: PJ });
  });

  it("lists only the areas of the chosen state and clears the area when the state changes", async () => {
    backend();
    const user = userEvent.setup();
    renderAt();
    const area = await screen.findByLabelText("Area");
    expect(area).toBeDisabled();
    await user.selectOptions(await screen.findByLabelText("State"), "Selangor");
    expect(
      within(area)
        .getAllByRole("option")
        .map((option) => option.textContent),
    ).toEqual(["Choose", "Petaling Jaya"]);
    await user.selectOptions(area, "Petaling Jaya");
    await user.selectOptions(screen.getByLabelText("State"), "Kuala Lumpur");
    expect(area).toHaveValue("");
  });

  it("shows every missing answer under its field and sends nothing", async () => {
    const calls = backend();
    const user = userEvent.setup();
    renderAt();
    await screen.findByRole("checkbox", { name: "Fitness & Wellness" });
    await user.click(screen.getByRole("button", { name: "Continue" }));
    const username = screen.getByLabelText("Username");
    await waitFor(() => expect(username).toHaveFocus());
    expect(username).toHaveAttribute("aria-invalid", "true");
    expect(username).toHaveAccessibleDescription(
      "3 to 20 lowercase letters, digits or underscores. People see it on your profile. Fill in this field.",
    );
    expect(screen.getByLabelText("Area")).toHaveAccessibleDescription("Choose your area.");
    expect(screen.getByText("Choose 1 to 5 activities.")).toBeInTheDocument();
    expect(calls).toEqual({});
  });

  it("asks for a level for each activity, with none preselected", async () => {
    const calls = backend();
    const user = userEvent.setup();
    renderAt();
    await user.type(await screen.findByLabelText("Username"), "ada");
    await user.selectOptions(await screen.findByLabelText("State"), "Selangor");
    await user.selectOptions(screen.getByLabelText("Area"), "Petaling Jaya");
    await user.click(await screen.findByRole("checkbox", { name: "Sports" }));
    const level = screen.getByRole("group", { name: "Your level in Sports" });
    expect(
      within(level)
        .getAllByRole("radio")
        .filter((radio) => radio.matches(":checked")),
    ).toEqual([]);
    await user.click(screen.getByRole("button", { name: "Continue" }));
    expect(await within(level).findByText("Choose your level.")).toBeInTheDocument();
    expect(level).toHaveAccessibleDescription("Choose your level.");
    expect(calls).toEqual({});
  });

  it("allows at most five activities", async () => {
    backend();
    const user = userEvent.setup();
    renderAt();
    for (const name of [
      "Fitness & Wellness",
      "Sports",
      "Tabletop Games",
      "Video Games",
      "Music & Performance",
    ]) {
      await user.click(await screen.findByRole("checkbox", { name }));
    }
    expect(screen.getByRole("checkbox", { name: "Outdoor & Adventure" })).toBeDisabled();
    await user.click(screen.getByRole("checkbox", { name: "Video Games" }));
    expect(screen.getByRole("checkbox", { name: "Outdoor & Adventure" })).toBeEnabled();
  });

  it("shows a taken username on the field and keeps the answers", async () => {
    backend({ patchStatus: 409 });
    const user = userEvent.setup();
    renderAt();
    await fill(user);
    await user.click(screen.getByRole("button", { name: "Continue" }));
    const username = screen.getByLabelText("Username");
    await waitFor(() => expect(username).toHaveFocus());
    expect(username).toHaveAccessibleDescription(
      "3 to 20 lowercase letters, digits or underscores. People see it on your profile. This username is not available. Try another.",
    );
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Area")).toHaveValue(PJ);
  });

  it("shows a save failure as an alert", async () => {
    backend({ patchStatus: 500 });
    const user = userEvent.setup();
    renderAt();
    await fill(user);
    await user.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not save your profile. Try again.",
    );
  });

  it("shows when the areas cannot be loaded", async () => {
    backend({ regionsStatus: 500 });
    renderAt();
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load the areas.");
  });

  it("sends an onboarded account straight on", async () => {
    backend();
    server.use(
      http.get("*/api/v1/users/me", () => HttpResponse.json({ ...profile, username: "ada" })),
    );
    renderAt("/onboarding?next=https%3A%2F%2Fevil.example");
    expect(await screen.findByText("Home page")).toBeInTheDocument();
  });

  it("is translated into Chinese", async () => {
    initI18n("zh-CN");
    try {
      backend();
      renderAt();
      expect(await screen.findByRole("heading", { name: "设置你的个人资料" })).toBeVisible();
      expect(screen.getByLabelText("用户名")).toBeInTheDocument();
      expect(await screen.findByRole("checkbox", { name: "健身与养生" })).toBeInTheDocument();
    } finally {
      initI18n("en");
    }
  });
});
