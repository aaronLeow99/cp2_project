import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Dialog } from "../../../components/ui/dialog";
import type { Profile } from "../../../lib/api";
import { initI18n } from "../../../lib/i18n";
import { renderWithProviders } from "../../../test/render";
import { server } from "../../../test/server";
import { sessionKeys, useSession } from "../../auth/api";
import type { ProfileView } from "../api";
import { profileKeys } from "../keys";
import EditProfileDialog from "./EditProfileDialog";

const view: ProfileView = {
  username: "ada",
  display_name: "Ada Lovelace",
  bio: "Doubles and board games.",
  avatar_url: "/media/avatar/initial.webp",
  banner_url: "/media/banner/initial.webp",
  home_area_name: "Kajang",
  location_name: "Petaling Jaya",
  member_since: "2026-01-02T00:00:00Z",
  relation: "self",
  profile_visibility: "everyone",
};

const me: Profile = {
  id: "viewer-1",
  email: "ada@example.com",
  email_verified: true,
  username: "ada",
  display_name: "Ada Lovelace",
  bio: "Doubles and board games.",
  home_area_id: null,
  profile_location_id: "pj",
  home_point: null,
  interests: [],
  consents: [],
};

const region = (id: string, level: string, name: string, sort_order: number, parent_id = "my") => ({
  id,
  level,
  name,
  code: id,
  sort_order,
  parent_id: level === "country" ? null : parent_id,
});
const regions = [
  region("my", "country", "Malaysia", 0),
  region("labuan", "state", "Labuan", 3),
  region("sgr", "state", "Selangor", 1),
  region("pj", "area", "Petaling Jaya", 2, "sgr"),
  region("kajang", "area", "Kajang", 1, "sgr"),
];

/** As on the profile page: the editor is there only once the own profile is. */
function Editor({ shown }: { shown: ProfileView }) {
  const session = useSession().data;
  return session ? (
    <Dialog open>
      <EditProfileDialog view={shown} account={session.id} />
    </Dialog>
  ) : null;
}

async function renderDialog(overrides: Partial<ProfileView> = {}) {
  server.use(http.get("*/api/v1/users/me", () => HttpResponse.json(me)));
  const shown = { ...view, ...overrides };
  const result = renderWithProviders(<Editor shown={shown} />);
  await screen.findByRole("dialog");
  // After the sign-in, which empties the private cache.
  result.client.setQueryData(profileKeys(me.id, "ada").header, shown);
  return result;
}

/** Records the profile writes; the answer is the saved profile. */
function saves() {
  const bodies: Partial<Profile>[] = [];
  document.cookie = "__Host-gatherx-csrf=t; Path=/; Secure";
  server.use(
    http.patch("*/api/v1/users/me", async ({ request }) => {
      const body = (await request.json()) as Partial<Profile>;
      bodies.push(body);
      return HttpResponse.json({ ...me, ...body });
    }),
  );
  return bodies;
}

describe("EditProfileDialog", () => {
  beforeEach(() => {
    server.use(http.get("*/api/v1/regions", () => HttpResponse.json({ items: regions })));
  });
  afterEach(() => {
    document.cookie = "__Host-gatherx-csrf=; Path=/; Secure; Max-Age=0";
    vi.restoreAllMocks();
    initI18n("en");
  });

  it("renders banner, avatar, display name, bio, location, then preview in order", async () => {
    await renderDialog();
    const dialog = screen.getByRole("dialog", { name: "Edit profile" });
    const banner = within(dialog).getByRole("group", { name: "Banner" });
    const avatar = within(dialog).getByRole("group", { name: "Avatar" });
    const displayName = within(dialog).getByLabelText("Display name");
    const bio = within(dialog).getByLabelText("Bio");
    const location = within(dialog).getByLabelText("Location (optional)");
    const preview = within(dialog).getByRole("region", { name: "Preview" });

    const ordered = [banner, avatar, displayName, bio, location, preview];
    for (let i = 0; i < ordered.length - 1; i++) {
      expect(
        ordered[i].compareDocumentPosition(ordered[i + 1]) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    }
  });

  it("updates the live preview as display name, bio and banner selection change", async () => {
    const createUrl = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:preview-banner");
    const revokeUrl = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const user = userEvent.setup();
    await renderDialog({ avatar_url: null, banner_url: null });

    const dialog = screen.getByRole("dialog", { name: "Edit profile" });
    const preview = within(dialog).getByRole("region", { name: "Preview" });
    expect(within(preview).getByText("Ada Lovelace")).toBeVisible();
    expect(within(preview).getByText("@ada")).toBeVisible();
    expect(within(preview).getByText("Doubles and board games.")).toBeVisible();

    const nameInput = within(dialog).getByLabelText("Display name");
    await user.clear(nameInput);
    await user.type(nameInput, "Ada Byron");
    expect(within(preview).getByText("Ada Byron")).toBeVisible();

    const bioInput = within(dialog).getByLabelText("Bio");
    await user.clear(bioInput);
    await user.type(bioInput, "Weekend badminton");
    expect(within(preview).getByText("Weekend badminton")).toBeVisible();

    // Selecting a valid WebP banner updates the preview immediately and discarding restores it.
    const webpHeader = new Uint8Array([
      0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
    ]);
    const bannerInput = within(dialog)
      .getByRole("group", { name: "Banner" })
      .querySelector('input[type="file"]') as HTMLInputElement;
    await user.upload(bannerInput, new File([webpHeader], "cover.webp", { type: "image/webp" }));
    await waitFor(() => expect(createUrl).toHaveBeenCalled());
    await waitFor(() =>
      expect(preview.querySelector('img[src="blob:preview-banner"]')).toBeInTheDocument(),
    );

    await user.click(within(dialog).getByRole("button", { name: "Discard selection" }));
    await waitFor(() =>
      expect(preview.querySelector('img[src="blob:preview-banner"]')).not.toBeInTheDocument(),
    );
    expect(revokeUrl).toHaveBeenCalledWith("blob:preview-banner");
  });

  it("offers states and areas, starts at the saved location and shows a new one in the preview", async () => {
    const bodies = saves();
    const user = userEvent.setup();
    const { client } = await renderDialog();
    const location = screen.getByLabelText("Location (optional)");
    const preview = screen.getByRole("region", { name: "Preview" });
    // The saved one is there before the list is.
    expect(location).toHaveDisplayValue("Petaling Jaya");
    expect(within(preview).getByText("Petaling Jaya")).toBeVisible();

    await screen.findByRole("option", { name: "Labuan" });
    expect(location).toHaveDisplayValue("Petaling Jaya");
    expect(
      within(location)
        .getAllByRole("option")
        .map((option) => option.textContent),
    ).toEqual(["No location", "Malaysia", "Selangor", "Kajang", "Petaling Jaya", "Labuan"]);
    const group = within(location).getByRole("group", { name: "Selangor" });
    expect(within(group).getAllByRole("option")).toHaveLength(3);

    await user.selectOptions(location, "Kajang");
    expect(within(preview).getByText("Kajang")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Save details" }));
    expect(await screen.findByText("Profile details saved.")).toBeVisible();
    expect(bodies).toEqual([
      {
        display_name: "Ada Lovelace",
        bio: "Doubles and board games.",
        profile_location_id: "kajang",
      },
    ]);
    // The profile behind the dialog has it without another request.
    expect(client.getQueryData<ProfileView>(profileKeys(me.id, "ada").header)?.location_name).toBe(
      "Kajang",
    );
    expect(client.getQueryData<Profile>(sessionKeys.session)?.profile_location_id).toBe("kajang");
    expect(screen.getByRole("button", { name: "Save details" })).toBeDisabled();
  });

  it("clears the location", async () => {
    const bodies = saves();
    const user = userEvent.setup();
    const { client } = await renderDialog();
    await screen.findByRole("option", { name: "Labuan" });
    await user.selectOptions(screen.getByLabelText("Location (optional)"), "No location");
    const preview = screen.getByRole("region", { name: "Preview" });
    expect(within(preview).queryByText("Petaling Jaya")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save details" }));
    expect(await screen.findByText("Profile details saved.")).toBeVisible();
    expect(bodies[0]).toHaveProperty("profile_location_id", null);
    expect(
      client.getQueryData<ProfileView>(profileKeys(me.id, "ada").header)?.location_name,
    ).toBeNull();
  });

  it("does not send the location when only the name changes", async () => {
    const bodies = saves();
    const user = userEvent.setup();
    const { client } = await renderDialog();
    await user.type(screen.getByLabelText("Display name"), " B");
    await user.click(screen.getByRole("button", { name: "Save details" }));
    expect(await screen.findByText("Profile details saved.")).toBeVisible();
    expect(bodies).toEqual([{ display_name: "Ada Lovelace B", bio: "Doubles and board games." }]);
    expect(client.getQueryData<ProfileView>(profileKeys(me.id, "ada").header)?.location_name).toBe(
      "Petaling Jaya",
    );
  });

  it("keeps the saved location and offers Retry when the list does not load", async () => {
    let calls = 0;
    server.use(
      http.get("*/api/v1/regions", () =>
        ++calls === 1
          ? new HttpResponse(null, { status: 500 })
          : HttpResponse.json({ items: regions }),
      ),
    );
    const user = userEvent.setup();
    await renderDialog();
    expect(await screen.findByText("Could not load the areas.")).toBeVisible();
    expect(screen.getByLabelText("Location (optional)")).toHaveDisplayValue("Petaling Jaya");
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("option", { name: "Labuan" })).toBeInTheDocument();
    expect(screen.queryByText("Could not load the areas.")).not.toBeInTheDocument();
  });

  it("renders preview heading in Chinese and Malay", async () => {
    initI18n("zh-CN");
    const chinese = await renderDialog();
    expect(screen.getByRole("region", { name: "预览" })).toBeVisible();
    expect(screen.getByLabelText("所在地区（可不填）")).toBeVisible();
    chinese.unmount();

    initI18n("ms");
    await renderDialog();
    expect(screen.getByRole("region", { name: "Pratonton" })).toBeVisible();
    expect(screen.getByLabelText("Lokasi (pilihan)")).toBeVisible();
  });
});
