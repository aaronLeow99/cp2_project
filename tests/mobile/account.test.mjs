// Settings, Account (A1.10, A1.15): the username, password and deletion requests, what each refusal says, and the forms' rules.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { createAccountApi, HostingNotEnded, refusedDeletion } from "../../frontend/mobile/src/l4-features/settings/account-api.ts";
import { NetworkError } from "../../frontend/mobile/src/lib/errors.ts";
import { nextUsernameChange, passwordChangeSchema, sameUsername, usernameSchema } from "../../frontend/mobile/src/l4-features/settings/account-schema.ts";

/** Answers the next request with `status` and `body`, and gives back what was sent. */
async function answering(status, body, work) {
  const original = globalThis.fetch;
  let sent;
  globalThis.fetch = async (input, init) => {
    const request = input instanceof Request ? input : new Request(input, init);
    sent = { method: request.method, path: new URL(request.url).pathname, authorization: request.headers.get("authorization"), body: JSON.parse(await request.text()) };
    return body === undefined
      ? new Response(null, { status, headers: { "content-length": "0" } })
      : new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  };
  try {
    // The client keeps the fetch it is created with.
    await work(createAccountApi("http://api.test", async (send) => send("access-token"), async (send) => send("deletion-token")));
    return sent;
  } finally {
    globalThis.fetch = original;
  }
}
const refusal = (code) => ({ error: { code, message: "x" } });
const passwords = { current_password: "the old password", new_password: "a new long password" };

test("a new username is sent with the user's token", async () => {
  const sent = await answering(200, { id: "me", username: "aina_2" }, async (api) => {
    assert.equal((await api.changeUsername("aina_2")).username, "aina_2");
  });
  assert.deepEqual(sent, { method: "PUT", path: "/api/v1/users/me/username", authorization: "Bearer access-token", body: { username: "aina_2" } });
});

test("each refused username says why", async () => {
  for (const [status, code, key] of [
    [409, "USERNAME_TAKEN", "errors:onboarding.usernameTaken"],
    [409, "USERNAME_CHANGE_TOO_SOON", "app:account.usernameTooSoon"],
    [429, "RATE_LIMITED", "errors:auth.tooManyAttempts"],
    [503, "UNAVAILABLE", "app:account.usernameFailed"],
  ]) {
    await answering(status, refusal(code), (api) => assert.rejects(api.changeUsername("aina"), { name: "AppError", key }));
  }
});

test("a new password is sent with the current one, and this phone's push registration", async () => {
  const body = { ...passwords, device_id: "0b8f6f0e-1f7a-4c1c-9d56-0d8f5f8a2a11" };
  const sent = await answering(204, undefined, (api) => api.changePassword(body));
  assert.deepEqual(sent, { method: "POST", path: "/api/v1/auth/change-password", authorization: "Bearer access-token", body });
});

test("each refused password change says why", async () => {
  for (const [status, code, key] of [
    [422, "WRONG_PASSWORD", "app:account.wrongPassword"],
    [422, "VALIDATION_FAILED", "app:account.passwordFailed"],
    [429, "RATE_LIMITED", "app:account.passwordTooMany"],
    [503, "UNAVAILABLE", "app:account.passwordFailed"],
  ]) {
    await answering(status, refusal(code), (api) => assert.rejects(api.changePassword(passwords), { name: "AppError", key }));
  }
});

test("too many attempts is said even when the answer is not from the API", async () => {
  await answering(429, "Too Many Requests", (api) => assert.rejects(api.changePassword(passwords), { key: "app:account.passwordTooMany" }));
});

test("the account is deleted with the password and nothing else", async () => {
  const sent = await answering(204, undefined, (api) => api.deleteAccount("the old password"));
  assert.deepEqual(sent, { method: "DELETE", path: "/api/v1/users/me", authorization: "Bearer deletion-token", body: { password: "the old password" } });
});

test("each refused deletion says why, and whether the account is surely still there", async () => {
  for (const [status, code, key, sure] of [
    [422, "WRONG_PASSWORD", "settings:password.wrong", true],
    [429, "RATE_LIMITED", "settings:password.tooMany", true],
    [422, "VALIDATION_FAILED", "settings:delete.failed", false],
    [503, "UNAVAILABLE", "settings:delete.failed", false],
  ]) {
    await answering(status, refusal(code), (api) =>
      assert.rejects(api.deleteAccount("x"), (cause) => {
        assert.deepEqual([cause.key, refusedDeletion(cause)], [key, sure]);
        return true;
      }),
    );
  }
  assert.equal(refusedDeletion(new NetworkError()), false);
});

test("a host is told which activities have not ended", async () => {
  const activities = [{ id: "a1", public_slug: "Futsal0001", title: "Friday futsal", starts_at: "2099-12-19T12:00:00Z", ends_at: "2099-12-19T14:00:00Z" }];
  await answering(409, { ...refusal("HOSTING_NOT_ENDED"), activities }, (api) =>
    assert.rejects(api.deleteAccount("x"), (cause) => {
      assert.ok(cause instanceof HostingNotEnded && refusedDeletion(cause));
      assert.deepEqual([cause.key, cause.activities], ["settings:delete.hosting.title", activities]);
      return true;
    }),
  );
});

test("a username is stored in small letters, and the same name is no change", () => {
  assert.equal(usernameSchema.parse({ username: " Aina_2 " }).username, "aina_2");
  assert.ok(!usernameSchema.safeParse({ username: "ai" }).success);
  assert.ok(sameUsername(" Aina ", "aina"));
  assert.ok(!sameUsername("aina2", "aina"));
  assert.ok(!sameUsername("", null));
});

test("the username waits until the server's date, then may change again", () => {
  const at = "2027-01-24T06:15:00Z";
  assert.equal(nextUsernameChange(at, Date.parse("2027-01-24T06:14:59Z")), at);
  assert.equal(nextUsernameChange(at, Date.parse(at)), null);
  assert.equal(nextUsernameChange(null, 0), null);
});

test("the new password has 12 characters and is typed twice alike; the current one may be shorter", () => {
  const messages = (values) => passwordChangeSchema.safeParse(values).error?.issues.map(({ path, message }) => [path[0], message]) ?? [];
  assert.deepEqual(messages({ current: "short", password: "a new long password", confirm: "a new long password" }), []);
  assert.deepEqual(messages({ current: "", password: "a new long password", confirm: "a new long password" }), [["current", "errors:validation.required"]]);
  assert.deepEqual(messages({ current: "short", password: "too short", confirm: "too short" }), [["password", "errors:validation.newPassword"]]);
  assert.deepEqual(messages({ current: "short", password: "a new long password", confirm: "another password" }), [["confirm", "auth:reset.mismatch"]]);
});

test("the account and location texts exist in en, zh-CN and ms", () => {
  const read = (locale) => JSON.parse(readFileSync(new URL(`../../frontend/shared/i18n/${locale}/app.json`, import.meta.url), "utf8"));
  const names = (texts) => [Object.keys(texts.account), Object.keys(texts.profile)];
  const english = names(read("en"));
  for (const locale of ["en", "zh-CN", "ms"]) {
    const texts = read(locale);
    assert.deepEqual(names(texts), english, locale);
    assert.match(texts.account.usernameNext, /\{\{date\}\}/, locale);
    for (const text of [...Object.values(texts.account), ...Object.values(texts.profile)]) assert.ok(text.trim(), locale);
    // The server's own numbers: 30 days, 90 days and 15 minutes.
    assert.match(texts.account.usernameNote, /30.*90/s, locale);
    assert.match(texts.account.passwordTooMany, /15/, locale);
  }
});
