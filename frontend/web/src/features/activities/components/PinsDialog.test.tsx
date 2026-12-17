import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRef, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { initI18n } from "../../../lib/i18n";
import { renderWithProviders } from "../../../test/render";
import { movePin, PinsDialog } from "./PinsDialog";

const category = (code: string, name: string) => ({
  id: `cat-${code}`,
  code,
  name,
  icon: "circle",
  cover_color_key: "green",
  is_pilot: false,
  is_outdoor: false,
  is_team_based: false,
  sort_order: 0,
});
const categories = [
  category("futsal", "Futsal"),
  category("badminton", "Badminton"),
  category("board-games", "Board games"),
  category("mahjong", "Mahjong"),
];

function Harness({
  pinned,
  onSave,
  interests = categories.map(({ id }) => ({ category_id: id, self_skill: 3 })),
}: {
  pinned: string[];
  onSave: (ids: string[]) => void;
  interests?: { category_id: string; self_skill: number }[];
}) {
  const [open, setOpen] = useState(true);
  const opener = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={opener} type="button" onClick={() => setOpen(true)}>
        Open pins
      </button>
      <PinsDialog
        open={open}
        onOpenChange={setOpen}
        categories={categories}
        pinned={pinned}
        interests={interests}
        onSave={async ({ pins }) => onSave(pins)}
        returnFocus={() => opener.current?.focus()}
      />
    </>
  );
}

const order = () =>
  within(screen.getByRole("list"))
    .getAllByRole("listitem")
    .map((item) => item.textContent?.replace(/^\d/, ""));

describe("movePin", () => {
  it("swaps with the neighbour and ignores moves past either end", () => {
    expect(movePin(["a", "b", "c"], 2, -1)).toEqual(["a", "c", "b"]);
    expect(movePin(["a", "b", "c"], 0, 1)).toEqual(["b", "a", "c"]);
    expect(movePin(["a", "b", "c"], 0, -1)).toEqual(["a", "b", "c"]);
    expect(movePin(["a", "b", "c"], 2, 1)).toEqual(["a", "b", "c"]);
  });
});

describe("PinsDialog", () => {
  afterEach(() => initI18n("en"));

  it("reorders with the keyboard, announces the move and saves the order", async () => {
    const onSave = vi.fn();
    const user = userEvent.setup();
    renderWithProviders(
      <Harness pinned={["cat-futsal", "cat-badminton", "cat-board-games"]} onSave={onSave} />,
    );

    expect(await screen.findByRole("dialog", { name: "Pinned activity types" })).toBeVisible();
    expect(order()).toEqual(["Futsal", "Badminton", "Board games"]);
    const up = screen.getByRole("button", { name: "Move Board games up" });
    up.focus();
    await user.keyboard("{Enter}");
    await user.keyboard("{Enter}");
    expect(order()).toEqual(["Board games", "Futsal", "Badminton"]);
    // At the top the button stays focused and does nothing.
    expect(up).toHaveFocus();
    expect(up).toHaveAttribute("aria-disabled", "true");
    await user.keyboard("{Enter}");
    expect(order()).toEqual(["Board games", "Futsal", "Badminton"]);
    expect(screen.getByRole("status")).toHaveTextContent("Board games is now number 1 of 3.");

    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(onSave).toHaveBeenCalledWith(["cat-board-games", "cat-futsal", "cat-badminton"]);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByRole("button", { name: "Open pins" })).toHaveFocus();
  });

  it("allows 1 to 3 pins, as the API does", async () => {
    const onSave = vi.fn();
    const user = userEvent.setup();
    renderWithProviders(
      <Harness pinned={["cat-futsal", "cat-badminton", "cat-board-games"]} onSave={onSave} />,
    );

    const mahjong = await screen.findByRole("checkbox", { name: "Pin Mahjong" });
    expect(mahjong).toBeDisabled();
    expect(screen.getByText("You can pin up to 3. Untick one to pick another.")).toBeVisible();
    await user.click(screen.getByRole("checkbox", { name: "Pin Futsal" }));
    expect(mahjong).toBeEnabled();
    await user.click(mahjong);
    expect(order()).toEqual(["Badminton", "Board games", "Mahjong"]);

    for (const name of ["Badminton", "Board games"])
      await user.click(screen.getByRole("checkbox", { name: `Pin ${name}` }));
    expect(mahjong).toBeDisabled();
    expect(mahjong).toHaveAccessibleDescription(/Keep at least one pinned interest/);
    expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
    expect(onSave).not.toHaveBeenCalled();
  });

  it("discards changes on Cancel and starts from the saved pins on the next open", async () => {
    const onSave = vi.fn();
    const user = userEvent.setup();
    renderWithProviders(<Harness pinned={["cat-futsal", "cat-badminton"]} onSave={onSave} />);

    await user.click(await screen.findByRole("checkbox", { name: "Pin Mahjong" }));
    expect(order()).toEqual(["Futsal", "Badminton", "Mahjong"]);
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open pins" })).toHaveFocus();

    await user.click(screen.getByRole("button", { name: "Open pins" }));
    expect(await screen.findByRole("dialog")).toBeVisible();
    expect(order()).toEqual(["Futsal", "Badminton"]);
    expect(onSave).not.toHaveBeenCalled();
  });

  it("keeps a legacy pin after choosing its level and names an unresolved pin after saving", async () => {
    const onSave = vi.fn();
    const user = userEvent.setup();
    renderWithProviders(
      <Harness
        pinned={["cat-futsal", "cat-badminton", "cat-mahjong"]}
        interests={[{ category_id: "cat-futsal", self_skill: 3 }]}
        onSave={onSave}
      />,
    );
    const level = await screen.findByRole("combobox", { name: "Level for Badminton" });
    expect(level).toHaveDisplayValue("Needs a level");
    expect(screen.getByRole("combobox", { name: "Level for Mahjong" })).toHaveDisplayValue(
      "Needs a level",
    );
    expect(screen.getByRole("button", { name: "Remove interest in Futsal" })).toBeDisabled();
    await user.selectOptions(level, "4");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(onSave).toHaveBeenCalledWith(["cat-futsal", "cat-badminton"]);
    expect(await screen.findByText("Unpinned because no level was saved: Mahjong.")).toBeVisible();
  });

  it("keeps the only legacy pin selected until there is a replacement", async () => {
    const onSave = vi.fn();
    const user = userEvent.setup();
    renderWithProviders(
      <Harness
        pinned={["cat-mahjong"]}
        interests={[{ category_id: "cat-futsal", self_skill: 3 }]}
        onSave={onSave}
      />,
    );
    const legacy = await screen.findByRole("checkbox", { name: "Pin Mahjong" });
    expect(legacy).toBeDisabled();
    expect(legacy).toHaveAccessibleDescription(/Keep at least one pinned interest/);
    const save = screen.getByRole("button", { name: "Save" });
    expect(save).toBeDisabled();

    await user.click(screen.getByRole("checkbox", { name: "Pin Futsal" }));
    expect(legacy).toBeEnabled();
    await user.click(legacy);
    await user.click(save);
    expect(onSave).toHaveBeenCalledWith(["cat-futsal"]);
  });

  it("fits long Malay and Chinese labels", async () => {
    initI18n("ms");
    const { unmount } = renderWithProviders(
      <Harness pinned={["cat-badminton"]} onSave={() => {}} />,
    );
    expect(
      await screen.findByRole("button", { name: "Alihkan Badminton ke atas" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Simpan" })).toBeInTheDocument();
    unmount();

    initI18n("zh-CN");
    renderWithProviders(<Harness pinned={["cat-badminton"]} onSave={() => {}} />);
    expect(await screen.findByRole("dialog", { name: "置顶的活动类型" })).toBeVisible();
    expect(screen.getByRole("checkbox", { name: "置顶麻将" })).toBeInTheDocument();
  });
});
