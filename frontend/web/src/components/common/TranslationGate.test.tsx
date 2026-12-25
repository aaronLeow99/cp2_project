import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { server } from "../../test/server";
import { TranslationGate } from "./TranslationGate";

const text = vi.hoisted(() => ({ load: vi.fn<() => Promise<void>>(), ready: false }));
vi.mock("../../lib/i18n", async (original) => ({
  ...(await original<typeof import("../../lib/i18n")>()),
  hasTranslations: () => text.ready,
  loadTranslations: text.load,
}));

const required = ["settings"] as const;
const preload = () => Promise.resolve();
const reload = vi.fn();
const message = () => screen.findByRole("alert");

async function pressRetry() {
  await userEvent.setup().click(await screen.findByRole("button", { name: "Retry" }));
}

describe("a page's text that cannot be downloaded", () => {
  beforeEach(() => {
    text.ready = false;
    text.load.mockReset().mockRejectedValue(new TypeError("Failed to fetch"));
    reload.mockClear();
    vi.stubGlobal("location", { href: "http://localhost:3000/", reload });
    server.use(http.get("http://localhost:3000/", () => new HttpResponse(null)));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("downloads it again on Retry, without loading the whole page", async () => {
    render(
      <TranslationGate required={required} reloadsPage>
        Hello
      </TranslationGate>,
    );
    await message();
    text.load.mockImplementation(() => {
      text.ready = true;
      return Promise.resolve();
    });
    await pressRetry();
    expect(await screen.findByText("Hello")).toBeInTheDocument();
    expect(reload).not.toHaveBeenCalled();
  });

  it("loads the whole page when Retry fails too, for the gate of a page", async () => {
    render(
      <TranslationGate required={required} reloadsPage>
        Hello
      </TranslationGate>,
    );
    await message();
    expect(reload).not.toHaveBeenCalled();
    await pressRetry();
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
  });

  it("never loads the whole page for a part of one, also when its code is read ahead", async () => {
    render(
      <TranslationGate required={required} preload={preload}>
        Hello
      </TranslationGate>,
    );
    await message();
    for (const times of [2, 3]) {
      await pressRetry();
      await waitFor(() => expect(text.load).toHaveBeenCalledTimes(times));
      await message();
    }
    expect(reload).not.toHaveBeenCalled();
  });

  it("leaves the next page alone when the person goes there after Retry", async () => {
    const view = render(
      <TranslationGate required={required} reloadsPage>
        Hello
      </TranslationGate>,
    );
    await message();
    let fail!: () => void;
    text.load.mockImplementation(
      () => new Promise((_, reject) => (fail = () => reject(new TypeError("Failed to fetch")))),
    );
    const asked = vi.fn(() => new HttpResponse(null));
    server.use(http.get("http://localhost:3000/", asked));
    await pressRetry();
    view.rerender(<p>Next page</p>);
    fail();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(asked).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
  });
});
