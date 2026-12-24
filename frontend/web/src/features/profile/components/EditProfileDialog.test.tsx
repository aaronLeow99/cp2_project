import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Dialog } from "../../../components/ui/dialog";
import { initI18n } from "../../../lib/i18n";
import { renderWithProviders } from "../../../test/render";
import { server } from "../../../test/server";
import type { ProfileView } from "../api";
import EditProfileDialog from "./EditProfileDialog";

const view: ProfileView = {
  username: "ada",
  display_name: "Ada Lovelace",
  bio: "Doubles and board games.",
  avatar_url: "/media/avatar/initial.webp",
  banner_url: "/media/banner/initial.webp",
  home_area_name: "Petaling Jaya",
  member_since: "2026-01-02T00:00:00Z",
  relation: "self",
  profile_visibility: "everyone",
};

function renderDialog(overrides: Partial<ProfileView> = {}) {
  server.use(
    http.get("*/api/v1/users/me", () =>
      HttpResponse.json({
        id: "viewer-1",
        email: "ada@example.com",
        email_verified: true,
        username: "ada",
        display_name: "Ada Lovelace",
        bio: "Doubles and board games.",
        home_area_id: null,
        home_point: null,
        interests: [],
        consents: [],
      }),
    ),
  );
  return renderWithProviders(
    <Dialog open>
      <EditProfileDialog view={{ ...view, ...overrides }} account="viewer-1" />
    </Dialog>,
  );
}

describe("EditProfileDialog", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    initI18n("en");
  });

  it("renders banner, avatar, display name, bio, then preview in order", () => {
    renderDialog();
    const dialog = screen.getByRole("dialog", { name: "Edit profile" });
    const banner = within(dialog).getByRole("group", { name: "Banner" });
    const avatar = within(dialog).getByRole("group", { name: "Avatar" });
    const displayName = within(dialog).getByLabelText("Display name");
    const bio = within(dialog).getByLabelText("Bio");
    const preview = within(dialog).getByRole("region", { name: "Preview" });

    const ordered = [banner, avatar, displayName, bio, preview];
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
    renderDialog({ avatar_url: null, banner_url: null });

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

  it("renders preview heading in Chinese and Malay", () => {
    initI18n("zh-CN");
    const chinese = renderDialog();
    expect(screen.getByRole("region", { name: "预览" })).toBeVisible();
    chinese.unmount();

    initI18n("ms");
    renderDialog();
    expect(screen.getByRole("region", { name: "Pratonton" })).toBeVisible();
  });
});
