import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderOnPage } from "../../../test/render";
import { AppError } from "../../../lib/errors";
import { PollDialog } from "./PollDialog";

const FAR = "2026-12-30T10:00:00Z";

function show(onCreate = vi.fn(() => Promise.resolve()), startsAt = FAR) {
  renderOnPage(<PollDialog startsAt={startsAt} onCreate={onCreate} />);
  return onCreate;
}

async function open(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "Start a poll" }));
  return screen.getByRole("dialog", { name: "Start a poll" });
}

afterEach(() => vi.useRealTimers());

describe("PollDialog", () => {
  it("starts with a question, two options and no deadline", async () => {
    const user = userEvent.setup();
    show();
    await open(user);
    expect(screen.getByRole("textbox", { name: "Question" })).toHaveValue("");
    expect(screen.getAllByRole("textbox", { name: /^Option \d$/ })).toHaveLength(2);
    expect(screen.getByRole("radio", { name: "No deadline" })).toBeChecked();
  });

  it("sends the question, the filled options and the deadline as one absolute time", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-18T10:00:00Z") });
    const user = userEvent.setup();
    const onCreate = show();
    await open(user);
    await user.type(screen.getByRole("textbox", { name: "Question" }), "  <b>Eat?</b> ");
    await user.type(screen.getByRole("textbox", { name: "Option 1" }), "Nasi lemak");
    await user.type(screen.getByRole("textbox", { name: "Option 2" }), "Roti canai");
    await user.click(screen.getByRole("button", { name: "Add an option" }));
    await user.click(screen.getByRole("radio", { name: "In 24 hours" }));
    await user.click(screen.getByRole("button", { name: "Start poll" }));
    await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(1));
    expect(onCreate).toHaveBeenCalledWith({
      client_message_id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      question: "<b>Eat?</b>",
      options: ["Nasi lemak", "Roti canai"],
      closes_at: "2026-12-19T10:00:00.000Z",
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("asks for 2 to 6 different options before sending anything", async () => {
    const user = userEvent.setup();
    const onCreate = show();
    await open(user);
    await user.type(screen.getByRole("textbox", { name: "Question" }), "Eat?");
    await user.type(screen.getByRole("textbox", { name: "Option 1" }), "Tea");
    await user.click(screen.getByRole("button", { name: "Start poll" }));
    expect(await screen.findByText("Give 2 to 6 different options.")).toBeInTheDocument();
    await user.type(screen.getByRole("textbox", { name: "Option 2" }), " tea ");
    await user.click(screen.getByRole("button", { name: "Start poll" }));
    expect(await screen.findByText("This option is already in the list.")).toBeInTheDocument();
    expect(onCreate).not.toHaveBeenCalled();
  });

  it("holds between 2 and 6 option rows", async () => {
    const user = userEvent.setup();
    show();
    await open(user);
    expect(screen.getByRole("button", { name: "Remove option 1" })).toBeDisabled();
    for (let row = 0; row < 4; row++)
      await user.click(screen.getByRole("button", { name: "Add an option" }));
    expect(screen.getAllByRole("textbox", { name: /^Option \d$/ })).toHaveLength(6);
    expect(screen.getByRole("button", { name: "Add an option" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Remove option 6" }));
    expect(screen.getAllByRole("textbox", { name: /^Option \d$/ })).toHaveLength(5);
  });

  it("offers 'before the activity starts' only while the activity is ahead", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-18T10:00:00Z") });
    const user = userEvent.setup();
    const { unmount } = renderOnPage(
      <PollDialog startsAt="2026-12-18T12:00:00Z" onCreate={vi.fn()} />,
    );
    await open(user);
    expect(screen.getByRole("radio", { name: "Before the activity starts" })).toBeInTheDocument();
    unmount();
    renderOnPage(<PollDialog startsAt="2026-12-18T09:00:00Z" onCreate={vi.fn()} />);
    await open(user);
    expect(screen.queryByRole("radio", { name: "Before the activity starts" })).toBeNull();
    expect(screen.getAllByRole("radio")).toHaveLength(3);
  });

  it("keeps the dialog open with the reason when the server refuses, and retries as one poll", async () => {
    const user = userEvent.setup();
    const onCreate = vi
      .fn<(request: { client_message_id: string }) => Promise<void>>()
      .mockRejectedValueOnce(new AppError("errors:chat.pollLimit"))
      .mockResolvedValue(undefined);
    renderOnPage(<PollDialog startsAt={FAR} onCreate={onCreate} />);
    await open(user);
    await user.type(screen.getByRole("textbox", { name: "Question" }), "Eat?");
    await user.type(screen.getByRole("textbox", { name: "Option 1" }), "Tea");
    await user.type(screen.getByRole("textbox", { name: "Option 2" }), "Kopi");
    await user.click(screen.getByRole("button", { name: "Start poll" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This group already has 5 open polls. Wait for one to close.",
    );
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Start poll" }));
    await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(2));
    expect(onCreate.mock.calls[1]?.[0].client_message_id).toBe(
      onCreate.mock.calls[0]?.[0].client_message_id,
    );
  });

  it("forgets a cancelled poll", async () => {
    const user = userEvent.setup();
    show();
    await open(user);
    await user.type(screen.getByRole("textbox", { name: "Question" }), "Eat?");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await user.click(await screen.findByRole("button", { name: "Discard" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await open(user);
    expect(screen.getByRole("textbox", { name: "Question" })).toHaveValue("");
  });
});
