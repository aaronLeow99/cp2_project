import { beforeEach, describe, expect, it, vi } from "vitest";
import { createElement, Fragment } from "react";
import { renderWithProviders } from "../../test/render";
import { sessionKeys } from "../auth/session-cache";
import { sendChatMessage } from "./api";

const { post } = vi.hoisted(() => ({ post: vi.fn() }));

vi.mock("../../lib/api", () => ({
  api: { POST: post },
  browserMutation: (send: (headers: Record<string, string>) => unknown) =>
    send({ "X-CSRF-Token": "csrf" }),
}));

describe("sendChatMessage", () => {
  beforeEach(() => {
    post.mockReset();
  });

  const body = { client_message_id: "message-id", body: "<text>" };

  it("maps 429 to the localized retry message", async () => {
    const { client } = renderWithProviders(createElement(Fragment));
    client.setQueryData(sessionKeys.session, { id: "account" });
    post.mockResolvedValue({ response: new Response(null, { status: 429 }) });

    await expect(sendChatMessage(client, "account", "activity", body)).rejects.toMatchObject({
      key: "errors:chat.rateLimited",
    });
    expect(post).toHaveBeenCalledWith("/api/v1/activities/{activity_id}/messages", {
      body,
      headers: { "X-CSRF-Token": "csrf" },
      params: { path: { activity_id: "activity" } },
    });
  });

  it("keeps a pending send from being sent with another account's session", async () => {
    const { client } = renderWithProviders(createElement(Fragment));
    client.setQueryData(sessionKeys.session, { id: "other" });
    await expect(sendChatMessage(client, "account", "activity", body)).rejects.toMatchObject({
      key: "errors:chat.sendFailed",
    });
    expect(post).not.toHaveBeenCalled();
  });
});
