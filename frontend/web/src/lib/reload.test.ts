import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { server } from "../test/server";
import { reloadIfReachable } from "./reload";

describe("reloadIfReachable", () => {
  it("does not leave the app when the server cannot be reached or answers with an error", async () => {
    server.use(http.get(window.location.href, () => HttpResponse.error()));
    expect(await reloadIfReachable()).toBe(false);
    server.use(http.get(window.location.href, () => new HttpResponse(null, { status: 503 })));
    expect(await reloadIfReachable()).toBe(false);
  });
});
