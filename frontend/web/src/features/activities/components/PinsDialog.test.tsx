import { screen, within } from "@testing-library/react";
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

function Harness({ pinned, onSave }: { pinned: string[]; onSave: (ids: string[]) => void }) {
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
        onSave={(ids) => {
          setOpen(false);
          onSave(ids);
        }}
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
    expect(screen.getByRole("button", { name: "Open pins" })).toHaveFocus();
  });

  it("allows 1 to 3 pins, as the API does", async () => {
    const onSave = vi.fn();
    const user = userEvent.setup();
    renderWithProviders(
      <Harness pinned={["cat-futsal", "cat-badminton", "cat-board-games"]} onSave={onSave} />,
    );

    const mahjong = await screen.findByRole("checkbox", { name: "Mahjong" });
    expect(mahjong).toBeDisabled();
    expect(screen.getByText("You can pin up to 3. Untick one to pick another.")).toBeVisible();
    await user.click(screen.getByRole("checkbox", { name: "Futsal" }));
    expect(mahjong).toBeEnabled();
    await user.click(mahjong);
    expect(order()).toEqual(["Badminton", "Board games", "Mahjong"]);

    for (const name of ["Badminton", "Board games", "Mahjong"])
      await user.click(screen.getByRole("checkbox", { name }));
    expect(screen.getByText("Pin at least 1 to save.")).toBeVisible();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    expect(onSave).not.toHaveBeenCalled();
  });

  it("discards changes on Cancel and starts from the saved pins on the next open", async () => {
    const onSave = vi.fn();
    const user = userEvent.setup();
    renderWithProviders(<Harness pinned={["cat-futsal", "cat-badminton"]} onSave={onSave} />);

    await user.click(await screen.findByRole("checkbox", { name: "Mahjong" }));
    expect(order()).toEqual(["Futsal", "Badminton", "Mahjong"]);
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open pins" })).toHaveFocus();

    await user.click(screen.getByRole("button", { name: "Open pins" }));
    expect(await screen.findByRole("dialog")).toBeVisible();
    expect(order()).toEqual(["Futsal", "Badminton"]);
    expect(onSave).not.toHaveBeenCalled();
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
    expect(screen.getByRole("checkbox", { name: "麻将" })).toBeInTheDocument();
  });
});
