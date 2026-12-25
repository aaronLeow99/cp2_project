import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../../test/render";
import { Composer } from "./Composer";

const HELP = "Enter to send · Shift + Enter for a new line";

function show(phone: boolean) {
  vi.spyOn(window, "matchMedia").mockImplementation(
    (media) =>
      ({
        media,
        matches: phone && media === "(width < 48rem), (pointer: coarse)",
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      }) as unknown as MediaQueryList,
  );
  const onSend = vi.fn<(body: string) => void>();
  renderWithProviders(<Composer onSend={onSend} />);
  return { onSend, box: screen.getByRole("textbox", { name: "Message" }) };
}

describe("Composer", () => {
  afterEach(() => vi.restoreAllMocks());

  it("on a phone starts a new line with Enter, and only the button sends", async () => {
    const user = userEvent.setup();
    const { onSend, box } = show(true);
    await user.type(box, "one{Enter}two");
    expect(box).toHaveValue("one\ntwo");
    expect(onSend).not.toHaveBeenCalled();
    expect(box).toHaveAttribute("enterkeyhint", "enter");
    expect(screen.queryByText(HELP)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Send message" }));
    expect(onSend).toHaveBeenCalledExactlyOnceWith("one\ntwo");
    expect(box).toHaveValue("");
  });

  it("on a computer sends with Enter, starts a new line with Shift+Enter, and says so", async () => {
    const user = userEvent.setup();
    const { onSend, box } = show(false);
    expect(box).toHaveAttribute("enterkeyhint", "send");
    expect(screen.getByText(HELP)).toBeInTheDocument();
    await user.type(box, "one{Shift>}{Enter}{/Shift}two{Enter}");
    expect(onSend).toHaveBeenCalledExactlyOnceWith("one\ntwo");
    expect(box).toHaveValue("");
  });
});
