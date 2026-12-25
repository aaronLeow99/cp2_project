import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, describe, expect, it } from "vitest";
import { initI18n } from "../../../lib/i18n";
import { renderWithProviders } from "../../../test/render";
import { server } from "../../../test/server";
import type { Activity } from "../../activities/api";
import { Attendance } from "./Attendance";
import { Roster } from "./HostActions";

/** The host's lists after somebody deleted their account (ADR 0028). The API sends English. */
const activity = { id: "act-1", version: 3, asks_level: false } as Activity;
const GONE = { display_name: "Deleted user", is_deleted: true };

const texts = {
  en: ["Deleted user", "Remove Deleted user", "Present: Deleted user", "Absent: Deleted user"],
  "zh-CN": ["已注销用户", "移除已注销用户", "出席：已注销用户", "缺席：已注销用户"],
  ms: [
    "Pengguna dipadam",
    "Keluarkan Pengguna dipadam",
    "Hadir: Pengguna dipadam",
    "Tidak hadir: Pengguna dipadam",
  ],
} as const;
const correct = {
  en: "Correct attendance for Deleted user",
  "zh-CN": "更正已注销用户的出勤",
  ms: "Betulkan kehadiran Pengguna dipadam",
} as const;

describe.each(["en", "zh-CN", "ms"] as const)(
  "a deleted person in the host's lists, %s",
  (locale) => {
    const [name, remove, present, absent] = texts[locale];
    afterEach(() => initI18n("en"));

    it("has the translated name in the roster and its dialog, and no link to a profile", async () => {
      initI18n(locale);
      const row = { status: "confirmed", version: 1, is_organiser: false, level: null };
      server.use(
        http.get("*/api/v1/activities/act-1/rsvps", () =>
          HttpResponse.json({
            items: [
              { id: "r1", ...row, ...GONE },
              { id: "r2", ...row, display_name: "Sam Lee", is_deleted: false },
            ],
            next_cursor: null,
          }),
        ),
      );
      renderWithProviders(<Roster account="host" activity={activity} canRemove />);
      expect(await screen.findByText(name)).toBeVisible();
      expect(screen.getByText("Sam Lee")).toBeVisible();
      expect(screen.queryByRole("link")).not.toBeInTheDocument();
      await userEvent.setup().click(screen.getByRole("button", { name: remove }));
      expect(await screen.findByRole("dialog", { name: remove })).toBeVisible();
    });

    it("has the translated name in the attendance, its buttons and its dialog", async () => {
      initI18n(locale);
      const row = { label: "attended", source: "organiser", label_version: 1 };
      server.use(
        http.get("*/api/v1/activities/act-1/attendance", () =>
          HttpResponse.json({
            activity_version: 3,
            activity_status: "published",
            verification_open: true,
            verification_opens_at: "2026-12-18T12:00:00Z",
            verification_deadline: "2026-12-19T12:00:00Z",
            next_cursor: null,
            items: [
              { rsvp_id: "r1", ...row, ...GONE },
              { rsvp_id: "r2", ...row, display_name: "Sam Lee", is_deleted: false },
            ],
          }),
        ),
      );
      renderWithProviders(<Attendance account="host" activity={activity} />);
      expect(await screen.findByText(name)).toBeVisible();
      expect(screen.getByText("Sam Lee")).toBeVisible();
      expect(screen.queryByRole("link")).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: present })).toBeDisabled();
      await userEvent.setup().click(screen.getByRole("button", { name: absent }));
      const dialog = await screen.findByRole("dialog", { name: correct[locale] });
      expect(within(dialog).queryByText(/Deleted user/)).toEqual(
        locale === "en" ? expect.anything() : null,
      );
    });
  },
);
