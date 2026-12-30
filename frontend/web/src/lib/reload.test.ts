import { renderHook } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { server } from "../test/server";
import { reloadIfReachable, useReload } from "./reload";

const HERE = "http://localhost:3000/explore";
const place = { href: HERE, reload: vi.fn() };

/** The server answers when the test says so. */
function slowServer(status = 200) {
  let answer!: () => void;
  const asked = new Promise<void>((resolve) => (answer = resolve));
  server.use(
    http.get("*/explore", async () => {
      await asked;
      return new HttpResponse(null, { status });
    }),
  );
  return answer;
}

beforeEach(() => {
  place.href = HERE;
  place.reload.mockClear();
  vi.stubGlobal("location", place);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("reloadIfReachable", () => {
  it("loads the page again when the server answers", async () => {
    server.use(http.get("*/explore", () => new HttpResponse(null)));
    expect(await reloadIfReachable()).toBe(true);
    expect(place.reload).toHaveBeenCalledTimes(1);
  });

  it("does not leave the app when the server cannot be reached or answers with an error", async () => {
    server.use(http.get("*/explore", () => HttpResponse.error()));
    expect(await reloadIfReachable()).toBe(false);
    server.use(http.get("*/explore", () => new HttpResponse(null, { status: 503 })));
    expect(await reloadIfReachable()).toBe(false);
    expect(place.reload).not.toHaveBeenCalled();
  });

  it("leaves the page alone that the person went to while the server was asked", async () => {
    const answer = slowServer();
    const result = reloadIfReachable();
    place.href = "http://localhost:3000/chat";
    answer();
    expect(await result).toBe(false);
    expect(place.reload).not.toHaveBeenCalled();
  });
});

describe("useReload", () => {
  it("reloads for a place that is still there, and never for one that is gone", async () => {
    server.use(http.get("*/explore", () => new HttpResponse(null)));
    const there = renderHook(() => useReload());
    expect(await there.result.current()).toBe(true);
    expect(place.reload).toHaveBeenCalledTimes(1);

    // Gone while the server is asked, and gone before it is asked. The address is the same.
    const answer = slowServer();
    const gone = renderHook(() => useReload());
    const result = gone.result.current();
    gone.unmount();
    answer();
    expect(await result).toBe(false);
    expect(await gone.result.current()).toBe(false);
    expect(place.reload).toHaveBeenCalledTimes(1);
  });
});
