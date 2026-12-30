import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import {
  createBrowserRouter,
  createMemoryRouter,
  Navigate,
  Outlet,
  RouterProvider,
  useNavigate,
} from "react-router";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { OverlayGuard } from "./OverlayGuard";
import { Dialog, DialogContent, DialogTitle } from "../ui/dialog";
import { initI18n } from "../../lib/i18n";
import {
  leaveOverlaysOnLoad,
  OverlayCleaner,
  useAnyOverlay,
  useOverlay,
} from "../../lib/overlay-history";

const closed = vi.fn();
const PARAM = ["open", "sheet"] as const;

/** One window, with a field in it and a button that ends its work. */
function Window({ name, param, busy }: { name: string; param?: typeof PARAM; busy?: boolean }) {
  const dialog = useOverlay<string>({ param, onClose: () => closed(name) });
  const [text, setText] = useState("");
  const [answered, setAnswered] = useState(false);
  return (
    <>
      <button onClick={() => dialog.show("first")}>Open {name}</button>
      <Dialog open={dialog.open} onOpenChange={dialog.onOpenChange}>
        <DialogContent closeLabel="Close" aria-describedby={undefined}>
          <OverlayGuard dirty={text !== ""} busy={busy && !answered} />
          <DialogTitle>{name}</DialogTitle>
          <p>{dialog.data}</p>
          <input aria-label="Text" value={text} onChange={(event) => setText(event.target.value)} />
          <button onClick={dialog.finish}>Done</button>
          <button onClick={() => setAnswered(true)}>Answered</button>
          <button
            onClick={() => {
              dialog.close();
              dialog.close();
            }}
          >
            Twice
          </button>
        </DialogContent>
      </Dialog>
    </>
  );
}

function Page({ busy }: { busy?: boolean }) {
  const navigate = useNavigate();
  const [there, setThere] = useState(true);
  const [signedOut, setSignedOut] = useState(false);
  const covered = useAnyOverlay();
  if (signedOut) return <Navigate to="/login" replace />;
  return (
    <>
      <h1>Page</h1>
      <p>{covered ? "covered" : "free"}</p>
      {there && <Window name="Plain" busy={busy} />}
      <Window name="Linked" param={PARAM} />
      <button onClick={() => setTimeout(() => setThere(false), 200)}>Take away</button>
      <button onClick={() => setTimeout(() => setSignedOut(true), 200)}>Sign out</button>
      <button onClick={() => void navigate("/other")}>Elsewhere</button>
    </>
  );
}

const routes = (busy?: boolean) => [
  {
    element: (
      <>
        <Outlet />
        <OverlayCleaner />
      </>
    ),
    children: [
      { path: "/", element: <h1>Before</h1> },
      { path: "/page", element: <Page busy={busy} /> },
      { path: "/other", element: <h1>Other</h1> },
      {
        path: "/login",
        // Its code has to arrive first.
        lazy: async () => {
          await new Promise((done) => setTimeout(done, 100));
          return { element: <h1>Sign in</h1> };
        },
      },
    ],
  },
];

function open({ at = "/page?tab=2", busy = false } = {}) {
  const router = createMemoryRouter(routes(busy), { initialEntries: ["/", at] });
  render(<RouterProvider router={router} />);
  const back = (steps = -1) => act(() => router.navigate(steps));
  const address = () => router.state.location.pathname + router.state.location.search;
  return { router, back, address, user: userEvent.setup() };
}
const press = (user: ReturnType<typeof userEvent.setup>, name: string) =>
  user.click(screen.getByRole("button", { name }));
const dialog = (name: string) => screen.findByRole("dialog", { name });
const gone = () => waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
const question = () => screen.findByRole("alertdialog", { name: "Discard changes?" });

describe("a window and the browser's history", () => {
  beforeAll(() => initI18n("en"));
  beforeEach(() => closed.mockClear());

  describe.each(["Plain", "Linked"])("%s", (name) => {
    it("closes with Back, and the next Back leaves the page", async () => {
      const { back, address, user } = open();
      await press(user, `Open ${name}`);
      expect(await dialog(name)).toHaveTextContent("first");
      expect(screen.getByText("covered")).toBeInTheDocument();
      await back();
      await gone();
      expect(address()).toBe("/page?tab=2");
      expect(closed.mock.calls).toEqual([[name]]);
      expect(screen.getByText("free")).toBeInTheDocument();
      await back();
      expect(address()).toBe("/");
    });

    it.each(["Close", "Done", "Twice", "Escape"])(
      "leaves nothing in the history after %s",
      async (way) => {
        const { back, address, user } = open();
        await press(user, `Open ${name}`);
        await dialog(name);
        await (way === "Escape" ? user.keyboard("{Escape}") : press(user, way));
        await gone();
        expect(address()).toBe("/page?tab=2");
        expect(closed).toHaveBeenCalledTimes(1);
        await back();
        expect(address()).toBe("/");
      },
    );

    it("asks about unsaved text, whatever closes it, and keeps it", async () => {
      const { back, address, user } = open();
      await press(user, `Open ${name}`);
      await user.type(screen.getByLabelText("Text"), "Half");
      for (const way of ["back", "Close", "Escape"]) {
        await (way === "back"
          ? back()
          : way === "Escape"
            ? user.keyboard("{Escape}")
            : press(user, way));
        await question();
        await press(user, "Keep editing");
        expect(await screen.findByLabelText("Text")).toHaveValue("Half");
        expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
      }
      // Back at the question is "Keep editing", and the question can come again.
      await back();
      await question();
      await back();
      await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
      expect(await dialog(name)).toBeVisible();
      await back();
      await question();
      await press(user, "Discard");
      await gone();
      expect(address()).toBe("/page?tab=2");
      await back();
      expect(address()).toBe("/");
    });

    it("does not ask once its work is done", async () => {
      const { address, user } = open();
      await press(user, `Open ${name}`);
      await user.type(screen.getByLabelText("Text"), "Half");
      await press(user, "Done");
      await gone();
      expect(address()).toBe("/page?tab=2");
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    });
  });

  it("stays open while it is busy, without a question", async () => {
    const { back, user } = open({ busy: true });
    const stays = async () => {
      await back();
      await press(user, "Close");
      expect(await dialog("Plain")).toBeVisible();
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    };
    await press(user, "Open Plain");
    await stays();
    await user.type(screen.getByLabelText("Text"), "Half");
    await stays();
    // A press from before the answer is forgotten.
    await back();
    await press(user, "Answered");
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    await press(user, "Done");
    await gone();
  });

  it("is in the address only with a parameter, and Forward opens only that one", async () => {
    const { back, address, user } = open();
    await press(user, "Open Linked");
    expect(address()).toBe("/page?tab=2&open=sheet");
    await back();
    await gone();
    await back(1);
    expect(await dialog("Linked")).toBeVisible();
    await back();
    await gone();

    await press(user, "Open Plain");
    expect(address()).toBe("/page?tab=2");
    await back();
    await gone();
    await back(1);
    // The entry is left again, so the next Back does not seem to do nothing.
    await waitFor(() => expect(address()).toBe("/page?tab=2"));
    await act(() => new Promise((done) => setTimeout(done, 50)));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await back();
    expect(address()).toBe("/");
  });

  it("closes to the page when a link opened it, also with unsaved text", async () => {
    const { back, address, user } = open({ at: "/page?tab=2&open=sheet" });
    await dialog("Linked");
    await user.type(screen.getByLabelText("Text"), "Half");
    await press(user, "Close");
    await question();
    await press(user, "Discard");
    await gone();
    expect(address()).toBe("/page?tab=2");
    await back();
    expect(address()).toBe("/");
  });

  it("leaves the entry of a window whose part of the page went away", async () => {
    const { back, address, user } = open();
    await press(user, "Take away");
    await press(user, "Open Plain");
    await dialog("Plain");
    await gone();
    await act(() => new Promise((done) => setTimeout(done, 50)));
    await back();
    expect(address()).toBe("/");
  });
});

it("does not get in the way of a page that takes the place of the window", async () => {
  const { user, address } = open();
  await press(user, "Sign out");
  await press(user, "Open Plain");
  await dialog("Plain");
  expect(await screen.findByRole("heading", { name: "Sign in" })).toBeVisible();
  await act(() => new Promise((done) => setTimeout(done, 50)));
  expect(address()).toBe("/login");
});

describe("a page that is loaded again with a window open", () => {
  beforeAll(() => initI18n("en"));
  beforeEach(() => window.history.pushState(null, "", "/"));
  afterEach(() => window.history.pushState(null, "", "/"));

  /** The page as it is now, and then as after a reload: only the address and the history are left. */
  async function reload(name: string) {
    const first = createBrowserRouter(routes());
    const view = render(<RouterProvider router={first} />);
    await act(() => first.navigate("/page?tab=2"));
    const user = userEvent.setup();
    await press(user, `Open ${name}`);
    await dialog(name);
    view.unmount();
    first.dispose();
    await leaveOverlaysOnLoad(window);
    // Before the router starts, so the page is not drawn twice.
    const at = JSON.stringify(window.history.state);
    if (name === "Plain") expect(at).not.toContain("overlays");
    const router = createBrowserRouter(routes());
    render(<RouterProvider router={router} />);
    return router;
  }

  it("is at the page itself, so the first Back leaves it", async () => {
    const router = await reload("Plain");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(router.state.location.search).toBe("?tab=2");
    await act(() => router.navigate(-1));
    await waitFor(() => expect(router.state.location.pathname).toBe("/"));
    router.dispose();
  });

  it("opens a window that is in the address again, and Back closes it", async () => {
    const router = await reload("Linked");
    expect(await dialog("Linked")).toBeVisible();
    await act(() => router.navigate(-1));
    await gone();
    expect(router.state.location.search).toBe("?tab=2");
    router.dispose();
  });
});
