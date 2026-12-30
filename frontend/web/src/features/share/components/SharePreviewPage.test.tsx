import { cleanup, fireEvent, screen } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { MemoryRouter } from "react-router";
import { expect, it } from "vitest";
import { renderWithProviders } from "../../../test/render";
import { server } from "../../../test/server";
import type { SharePreview } from "../api";
import { SharePreviewPage } from "./SharePreviewPage";

async function open(cover_url: string | null) {
  const preview: SharePreview = {
    title: "Friday night futsal",
    unlisted: false,
    starts_at: "2099-06-12T12:00:00Z",
    ends_at: "2099-06-12T14:00:00Z",
    occupied: 6,
    max_players: 8,
    fee_minor_units: 1500,
    currency: "MYR",
    category_code: "sports",
    category_name: "Sports",
    category_icon: "trophy",
    area_name: "Petaling Jaya",
    cover_url,
  };
  server.use(
    http.get("*/api/v1/users/me", () => HttpResponse.json({}, { status: 401 })),
    http.get("*/api/v1/share/activity/SharePubl1", () => HttpResponse.json(preview)),
  );
  renderWithProviders(
    <MemoryRouter>
      <SharePreviewPage slug="SharePubl1" />
    </MemoryRouter>,
  );
  await screen.findByRole("heading", { name: "Friday night futsal" });
}
const card = () => screen.getByRole("main").innerHTML;

it("shows the host's photo above the title, and nothing in its place when it cannot be loaded", async () => {
  await open("/media/cover/court.webp");
  const photo = document.querySelector("img") as HTMLImageElement;
  expect(photo).toHaveAttribute("src", "/media/cover/court.webp");
  expect(photo).toHaveAttribute("alt", "");
  const title = screen.getByRole("heading", { name: "Friday night futsal" });
  expect(photo.compareDocumentPosition(title)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);

  fireEvent.error(photo);
  expect(document.querySelector("img")).toBeNull();
  const without = card();
  cleanup();
  await open(null);
  expect(card()).toBe(without);
});
