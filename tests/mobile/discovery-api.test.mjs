// The browse requests (the web's features/activities/api.ts and recommend/api.ts) against a stub fetch.
import assert from "node:assert/strict";
import { test } from "node:test";

import { createDiscoveryApi } from "../../frontend/mobile/src/l4-features/discovery/api.ts";

async function withFetch(replies, work) {
  const original = globalThis.fetch;
  const seen = [];
  globalThis.fetch = async (input, init) => {
    const request = input instanceof Request ? input : new Request(input, init);
    const url = new URL(request.url);
    seen.push({
      method: request.method,
      path: url.pathname,
      query: Object.fromEntries(url.searchParams),
      authorization: request.headers.get("authorization"),
      body: request.method === "GET" ? null : await request.clone().text(),
    });
    const [status, body] = replies.shift();
    return body === undefined
      ? new Response(null, { status, headers: { "content-length": "0" } })
      : new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  };
  try {
    return await work(seen);
  } finally {
    globalThis.fetch = original;
  }
}

const authorize = async (send) => send("access-token");
const api = () => createDiscoveryApi("http://api.test", authorize);

test("the list sends the filters, the page size and the cursor with the Bearer token", async () => {
  const page = { items: [], next_cursor: "next" };
  await withFetch([[200, page]], async (seen) => {
    const result = await api().list(
      { category_id: "c1", area_id: "a1", price: "free", from_at: "2026-12-18T16:00:00.000Z", until_at: "2026-12-20T16:00:00.000Z" },
      20,
      "cursor-1",
    );
    assert.deepEqual(result, page);
    assert.deepEqual(seen.map(({ method, path, query, authorization }) => [method, path, query, authorization]), [
      [
        "GET",
        "/api/v1/activities",
        {
          category_id: "c1",
          area_id: "a1",
          price: "free",
          from_at: "2026-12-18T16:00:00.000Z",
          until_at: "2026-12-20T16:00:00.000Z",
          limit: "20",
          cursor: "cursor-1",
        },
        "Bearer access-token",
      ],
    ]);
  });
});

test("list failures map to the web's error keys", async () => {
  await withFetch([[403, { error: { code: "X", message: "x" } }]], async () => {
    await assert.rejects(api().list({}, 20), { name: "AppError", key: "errors:home.browseDenied" });
  });
  await withFetch([[500, { error: { code: "X", message: "x" } }]], async () => {
    await assert.rejects(api().list({}, 20), { name: "AppError", key: "errors:home.listFailed" });
  });
});

test("category prefs, saving pins and recommendations use the web's endpoints", async () => {
  await withFetch(
    [
      [200, { category_ids: ["c1"], is_default: true }],
      [200, { interests: [], pins: ["c1"] }],
      [200, { items: [], recommendation_id: "00000000-0000-4000-8000-000000000000" }],
    ],
    async (seen) => {
      assert.deepEqual(await api().categoryPrefs(), { category_ids: ["c1"], is_default: true });
      await api().saveCategories({ interests: [], pins: ["c1"] });
      await api().recommendations();
      assert.deepEqual(seen.map(({ method, path }) => [method, path]), [
        ["GET", "/api/v1/users/me/category-prefs"],
        ["PUT", "/api/v1/users/me/categories"],
        ["GET", "/api/v1/recommendations"],
      ]);
      assert.deepEqual(JSON.parse(seen[1].body), { interests: [], pins: ["c1"] });
    },
  );
});

test("a failed pins save and failed recommendations use the web's error keys", async () => {
  await withFetch([[500, { error: { code: "X", message: "x" } }]], async () => {
    await assert.rejects(api().saveCategories({ interests: [], pins: [] }), { key: "errors:explore.pinsFailed" });
  });
  await withFetch([[500, { error: { code: "X", message: "x" } }]], async () => {
    await assert.rejects(api().recommendations(), { key: "errors:home.recommendationsFailed" });
  });
});

test("events: 204 is accepted, 422 is rejected and dropped, anything else throws so the queue retries", async () => {
  const events = [{ impression_id: "00000000-0000-4000-8000-000000000001", type: "view", occurred_at: "2026-12-11T04:00:01.000Z" }];
  await withFetch([[204], [422, { error: { code: "X", message: "x" } }], [503, { error: { code: "X", message: "x" } }]], async (seen) => {
    assert.equal(await api().sendEvents(events), "accepted");
    assert.equal(await api().sendEvents(events), "rejected");
    await assert.rejects(api().sendEvents(events), /events not accepted: 503/);
    assert.deepEqual(JSON.parse(seen[0].body), { events });
    assert.equal(seen[0].path, "/api/v1/recommendations/events");
  });
});
