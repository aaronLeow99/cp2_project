import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRef, type ReactElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { initI18n } from "../../../lib/i18n";
import { useOverlay } from "../../../lib/overlay-history";
import { renderOnPage } from "../../../test/render";
import { movePin, PinsDialog } from "./PinsDialog";

const category = (code: string, name: string) => ({
  id: `cat-${code}`,
  code,
  name,
  icon: "circle",
  is_pilot: false,
  is_outdoor: false,
  asks_level: true,
  sort_order: 0,
});
const categories = [
  category("fitness-wellness", "Fitness & Wellness"),
  category("sports", "Sports"),
  category("tabletop-games", "Tabletop Games"),
  category("video-games", "Video Games"),
];

const EDITOR = ["edit", "categories"] as const;

function Harness({
  pinned,
  onSave,
  interests = categories.map(({ id }) => ({ category_id: id })),
}: {
  pinned: string[];
  onSave: (ids: string[]) => void;
  interests?: { category_id: string }[];
}) {
  const editor = useOverlay({ param: EDITOR });
  const opener = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={opener} type="button" onClick={() => editor.show()}>
        Open pins
      </button>
      <PinsDialog
        overlay={editor}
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

/** The dialog is open from the start. */
const show = (page: ReactElement) => renderOnPage(page, undefined, "/?edit=categories");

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
    show(
      <Harness
        pinned={["cat-fitness-wellness", "cat-sports", "cat-tabletop-games"]}
        onSave={onSave}
      />,
    );

    expect(await screen.findByRole("dialog", { name: "Pinned activity types" })).toBeVisible();
    expect(order()).toEqual(["Fitness & Wellness", "Sports", "Tabletop Games"]);
    const up = screen.getByRole("button", { name: "Move Tabletop Games up" });
    up.focus();
    await user.keyboard("{Enter}");
    await user.keyboard("{Enter}");
    expect(order()).toEqual(["Tabletop Games", "Fitness & Wellness", "Sports"]);
    // At the top the button stays focused and does nothing.
    expect(up).toHaveFocus();
    expect(up).toHaveAttribute("aria-disabled", "true");
    await user.keyboard("{Enter}");
    expect(order()).toEqual(["Tabletop Games", "Fitness & Wellness", "Sports"]);
    expect(screen.getByRole("status")).toHaveTextContent("Tabletop Games is now number 1 of 3.");

    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(onSave).toHaveBeenCalledWith([
      "cat-tabletop-games",
      "cat-fitness-wellness",
      "cat-sports",
    ]);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByRole("button", { name: "Open pins" })).toHaveFocus();
  });

  it("allows 1 to 3 pins, as the API does", async () => {
    const onSave = vi.fn();
    const user = userEvent.setup();
    show(
      <Harness
        pinned={["cat-fitness-wellness", "cat-sports", "cat-tabletop-games"]}
        onSave={onSave}
      />,
    );

    const mahjong = await screen.findByRole("checkbox", { name: "Pin Video Games" });
    expect(mahjong).toBeDisabled();
    expect(screen.getByText("You can pin up to 3. Untick one to pick another.")).toBeVisible();
    await user.click(screen.getByRole("checkbox", { name: "Pin Fitness & Wellness" }));
    expect(mahjong).toBeEnabled();
    await user.click(mahjong);
    expect(order()).toEqual(["Sports", "Tabletop Games", "Video Games"]);

    for (const name of ["Sports", "Tabletop Games"])
      await user.click(screen.getByRole("checkbox", { name: `Pin ${name}` }));
    expect(mahjong).toBeDisabled();
    expect(mahjong).toHaveAccessibleDescription(/Keep at least one pinned interest/);
    expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
    expect(onSave).not.toHaveBeenCalled();
  });

  it("discards changes on Cancel and starts from the saved pins on the next open", async () => {
    const onSave = vi.fn();
    const user = userEvent.setup();
    show(<Harness pinned={["cat-fitness-wellness", "cat-sports"]} onSave={onSave} />);

    await user.click(await screen.findByRole("checkbox", { name: "Pin Video Games" }));
    expect(order()).toEqual(["Fitness & Wellness", "Sports", "Video Games"]);
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await user.click(await screen.findByRole("button", { name: "Discard" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByRole("button", { name: "Open pins" })).toHaveFocus();

    await user.click(screen.getByRole("button", { name: "Open pins" }));
    expect(await screen.findByRole("dialog")).toBeVisible();
    expect(order()).toEqual(["Fitness & Wellness", "Sports"]);
    expect(onSave).not.toHaveBeenCalled();
  });

  it("keeps a legacy pin once added as an interest and names an unresolved pin after saving", async () => {
    const onSave = vi.fn();
    const user = userEvent.setup();
    show(
      <Harness
        pinned={["cat-fitness-wellness", "cat-sports", "cat-video-games"]}
        interests={[{ category_id: "cat-fitness-wellness" }]}
        onSave={onSave}
      />,
    );
    const add = await screen.findByRole("button", { name: "Add interest in Sports" });
    expect(screen.getByRole("button", { name: "Add interest in Video Games" })).toBeInTheDocument();
    // No level is asked: an interest is a category only (PR 6).
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Remove interest in Fitness & Wellness" }),
    ).toBeDisabled();
    await user.click(add);
    expect(
      screen.queryByRole("button", { name: "Add interest in Sports" }),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(onSave).toHaveBeenCalledWith(["cat-fitness-wellness", "cat-sports"]);
    expect(
      await screen.findByText("Unpinned because they are not among your interests: Video Games."),
    ).toBeVisible();
  });

  it("keeps the only legacy pin selected until there is a replacement", async () => {
    const onSave = vi.fn();
    const user = userEvent.setup();
    show(
      <Harness
        pinned={["cat-video-games"]}
        interests={[{ category_id: "cat-fitness-wellness" }]}
        onSave={onSave}
      />,
    );
    const legacy = await screen.findByRole("checkbox", { name: "Pin Video Games" });
    expect(legacy).toBeDisabled();
    expect(legacy).toHaveAccessibleDescription(/Keep at least one pinned interest/);
    const save = screen.getByRole("button", { name: "Save" });
    expect(save).toBeDisabled();

    await user.click(screen.getByRole("checkbox", { name: "Pin Fitness & Wellness" }));
    expect(legacy).toBeEnabled();
    await user.click(legacy);
    await user.click(save);
    expect(onSave).toHaveBeenCalledWith(["cat-fitness-wellness"]);
  });

  it("fits long Malay and Chinese labels", async () => {
    initI18n("ms");
    const { unmount } = show(<Harness pinned={["cat-sports"]} onSave={() => {}} />);
    expect(
      await screen.findByRole("button", { name: "Alihkan Sukan ke atas" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Simpan" })).toBeInTheDocument();
    unmount();

    initI18n("zh-CN");
    show(<Harness pinned={["cat-sports"]} onSave={() => {}} />);
    expect(await screen.findByRole("dialog", { name: "置顶的活动类型" })).toBeVisible();
    expect(screen.getByRole("checkbox", { name: "置顶电子游戏" })).toBeInTheDocument();
  });
});
