import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { createAuthApi } from "../../frontend/mobile/src/l4-features/auth/api.ts";
import { createOnboardingApi } from "../../frontend/mobile/src/l4-features/onboarding/api.ts";
import { setupSchema } from "../../frontend/mobile/src/l4-features/onboarding/schema.ts";
import { breakable } from "../../frontend/mobile/src/lib/breakable.ts";
import { signInBody, signInSchema } from "../../frontend/mobile/src/lib/schemas.ts";

/** Runs `work` with a stub fetch that answers from `replies` in order and records each request. */
async function withFetch(replies, work) {
  const original = globalThis.fetch;
  const seen = [];
  globalThis.fetch = async (input, init) => {
    const request = input instanceof Request ? input : new Request(input, init);
    seen.push({
      method: request.method,
      path: new URL(request.url).pathname,
      query: Object.fromEntries(new URL(request.url).searchParams),
      authorization: request.headers.get("authorization"),
      body: request.method === "GET" ? null : await request.clone().text(),
    });
    const [status, body] = replies.shift();
    // openapi-fetch reads a reply without "content-length: 0" as JSON.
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

const root = fileURLToPath(new URL("../../", import.meta.url));
const authorize = async (send) => send("access-token");

test("forgot password and resend verification post the email without a token", async () => {
  await withFetch([[202], [202]], async (seen) => {
    const api = createAuthApi("http://api.test");
    await api.forgotPassword("aina@example.com");
    await api.resendVerification("aina@example.com");
    assert.deepEqual(
      seen.map(({ method, path, authorization, body }) => [method, path, authorization, JSON.parse(body)]),
      [
        ["POST", "/api/v1/auth/forgot-password", null, { email: "aina@example.com" }],
        ["POST", "/api/v1/auth/resend-verification", null, { email: "aina@example.com" }],
      ],
    );
  });
});

test("email requests map the status to the web's error keys", async () => {
  const cases = [
    [422, "errors:auth.emailInvalid"],
    [429, "errors:auth.tooManyEmails"],
    [500, "errors:auth.requestFailed"],
  ];
  for (const [status, key] of cases) {
    await withFetch([[status, { error: { code: "X", message: "x" } }]], async () => {
      await assert.rejects(createAuthApi("http://api.test").forgotPassword("a@b.co"), { name: "AppError", key });
    });
  }
});

const input = {
  username: "aina",
  interests: [{ category_id: "futsal" }],
};

test("onboarding saves the interests first and the username last, with the Bearer token", async () => {
  await withFetch([[200, []], [200, { username: "aina" }]], async (seen) => {
    const profile = await createOnboardingApi("http://api.test", authorize).save(input);
    assert.equal(profile.username, "aina");
    assert.deepEqual(
      seen.map(({ method, path, authorization, body }) => [method, path, authorization, JSON.parse(body)]),
      [
        ["PUT", "/api/v1/users/me/interests", "Bearer access-token", input.interests],
        ["PATCH", "/api/v1/users/me", "Bearer access-token", { username: "aina" }],
      ],
    );
  });
});

test("first setup asks a username and 1 to 5 interests, and no region", () => {
  const interests = (count) => Array.from({ length: count }, (_, index) => ({ category_id: `c${index}` }));
  assert.deepEqual(setupSchema.parse(input), input);
  for (const count of [1, 5]) assert.equal(setupSchema.safeParse({ username: "aina", interests: interests(count) }).success, true, String(count));
  for (const count of [0, 6]) assert.equal(setupSchema.safeParse({ username: "aina", interests: interests(count) }).success, false, String(count));
  assert.equal(setupSchema.safeParse({ username: "", interests: interests(1) }).success, false);
});

test("a failed interests save stops before the username, and a taken name is reported", async () => {
  await withFetch([[500, { error: { code: "X", message: "x" } }]], async (seen) => {
    await assert.rejects(createOnboardingApi("http://api.test", authorize).save(input), {
      name: "AppError",
      key: "errors:onboarding.saveFailed",
    });
    assert.equal(seen.length, 1);
  });
  await withFetch([[200, []], [409, { error: { code: "X", message: "x" } }]], async () => {
    await assert.rejects(createOnboardingApi("http://api.test", authorize).save(input), {
      name: "AppError",
      key: "errors:onboarding.usernameTaken",
    });
  });
});

test("regions and categories need no token and fail with their own keys", async () => {
  await withFetch([[200, { items: [{ id: "r" }] }], [200, { items: [{ id: "c" }] }]], async (seen) => {
    const api = createOnboardingApi("http://api.test", authorize);
    assert.deepEqual(await api.regions(), [{ id: "r" }]);
    assert.deepEqual(await api.categories(), [{ id: "c" }]);
    assert.deepEqual(seen.map(({ authorization }) => authorization), [null, null]);
  });
  await withFetch([[500, { error: { code: "X", message: "x" } }], [500, { error: { code: "X", message: "x" } }]], async () => {
    const api = createOnboardingApi("http://api.test", authorize);
    await assert.rejects(api.regions(), { key: "errors:onboarding.regionsFailed" });
    await assert.rejects(api.categories(), { key: "errors:categories.loadFailed" });
  });
});

test("the browse region asks for the states without areas too", async () => {
  await withFetch([[200, { items: [] }], [200, { items: [] }]], async (seen) => {
    const api = createOnboardingApi("http://api.test", authorize);
    await api.regions();
    await api.regions(undefined, true);
    assert.deepEqual(seen.map(({ path, query }) => [path, query]), [["/api/v1/regions", {}], ["/api/v1/regions", { include_empty: "true" }]]);
  });
});

test("every translation key the A1.02 screens use exists in en, zh-CN and ms", () => {
  const files = [
    "frontend/mobile/src/l4-features/auth/AuthScreen.tsx",
    "frontend/mobile/src/l4-features/auth/VerifyEmailBanner.tsx",
    "frontend/mobile/src/l4-features/auth/api.ts",
    "frontend/mobile/src/l4-features/onboarding/api.ts",
    "frontend/mobile/src/app/(auth)/forgot-password.tsx",
    "frontend/mobile/src/app/(app)/onboarding.tsx",
    "frontend/shared/schemas/src/messages.ts",
  ];
  const keys = new Set();
  for (const file of files) {
    for (const [, key] of readFileSync(root + file, "utf8").matchAll(/["'`]((?:[a-z]+):[A-Za-z0-9_.]+)["'`]/g)) keys.add(key);
  }
  // The activity screen's level line (ADR 0026 decision 6) is built from a key in Controls.tsx.
  keys.add("activity:bar.levelOnWeb");
  assert.ok(keys.size > 30);
  for (const locale of ["en", "zh-CN", "ms"]) {
    const missing = [...keys].filter((key) => {
      const [namespace, path] = key.split(":");
      let node;
      try {
        node = JSON.parse(readFileSync(`${root}frontend/shared/i18n/${locale}/${namespace}.json`, "utf8"));
      } catch {
        return false; // not a namespace: a path or other string that only looks like a key
      }
      for (const part of path.split(".")) node = node?.[part];
      return typeof node !== "string";
    });
    assert.deepEqual(missing, [], `${locale} is missing keys`);
  }
});

test("sign-in takes an email or a username through the shared schema", () => {
  assert.deepEqual(signInBody({ identifier: "aina@example.com", password: "pw" }), {
    email: "aina@example.com",
    password: "pw",
  });
  assert.deepEqual(signInBody({ identifier: "aina_zh", password: "pw" }), {
    username: "aina_zh",
    password: "pw",
  });
  assert.equal(signInSchema.safeParse({ identifier: "aina_zh", password: "pw" }).success, true);
  assert.equal(signInSchema.safeParse({ identifier: "", password: "" }).success, false);
});

test("the full stop after an address stays on the address's line, in every language", () => {
  const address = "nurul.aisyah.binti.abdullah@student.example";
  for (const locale of ["en", "ms", "zh-CN"]) {
    const file = fileURLToPath(new URL(`../../frontend/shared/i18n/${locale}/auth.json`, import.meta.url));
    const { banner } = JSON.parse(readFileSync(file, "utf8"));
    for (const sentence of [banner.text, banner.sent])
      // The last place to break (U+200B) is before the address's last part, not before the full stop.
      assert.match(sentence.replace("{{email}}", breakable(address)), /abdullah@student\u200B\.example[.。]$/, `${locale}: ${sentence}`);
  }
});
