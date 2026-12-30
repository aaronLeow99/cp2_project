import { beforeEach, describe, expect, it, vi } from "vitest";
import { createElement, Fragment } from "react";
import { renderWithProviders } from "../../test/render";
import { sessionKeys } from "../auth/session-cache";
import { createChatPoll, sendChatMessage, setPollVote } from "./api";

const { post, put, del } = vi.hoisted(() => ({ post: vi.fn(), put: vi.fn(), del: vi.fn() }));

vi.mock("../../lib/api", () => ({
  api: { POST: post, PUT: put, DELETE: del },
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

describe("polls", () => {
  const request = {
    client_message_id: "id",
    question: "Tea?",
    options: ["Tea", "Kopi"],
    closes_at: null,
  };
  const refuse = (status: number, code: string) => ({
    response: new Response(null, { status }),
    error: { error: { code, message: "x" } },
  });

  beforeEach(() => {
    post.mockReset();
    put.mockReset();
    del.mockReset();
  });

  it.each([
    [409, "POLL_LIMIT_REACHED", "errors:chat.pollLimit"],
    [409, "CHAT_READ_ONLY", "chat:room.readOnly"],
    [403, "CHAT_NOT_ALLOWED", "errors:chat.pollFailed"],
    [422, "VALIDATION_ERROR", "errors:chat.pollFailed"],
  ])("starting a poll: %s %s reads as %s", async (status, code, key) => {
    const { client } = renderWithProviders(createElement(Fragment));
    client.setQueryData(sessionKeys.session, { id: "account" });
    post.mockResolvedValue(refuse(status, code));
    await expect(createChatPoll(client, "account", "activity", request)).rejects.toMatchObject({
      key,
    });
    expect(post).toHaveBeenCalledWith("/api/v1/activities/{activity_id}/polls", {
      body: request,
      headers: { "X-CSRF-Token": "csrf" },
      params: { path: { activity_id: "activity" } },
    });
  });

  it("maps 429 on a poll to the same retry message as a text message", async () => {
    const { client } = renderWithProviders(createElement(Fragment));
    client.setQueryData(sessionKeys.session, { id: "account" });
    post.mockResolvedValue({ response: new Response(null, { status: 429 }) });
    await expect(createChatPoll(client, "account", "activity", request)).rejects.toMatchObject({
      key: "errors:chat.rateLimited",
    });
  });

  it("votes with PUT and withdraws with DELETE, and says when the poll has closed", async () => {
    const { client } = renderWithProviders(createElement(Fragment));
    client.setQueryData(sessionKeys.session, { id: "account" });
    const poll = { revision: 1 };
    put.mockResolvedValue({ data: poll, response: new Response(null, { status: 200 }) });
    await expect(setPollVote(client, "account", "activity", "message", "option")).resolves.toBe(
      poll,
    );
    expect(put).toHaveBeenCalledWith(
      "/api/v1/activities/{activity_id}/polls/{message_id}/vote",
      expect.objectContaining({ body: { option_id: "option" } }),
    );
    del.mockResolvedValue(refuse(409, "POLL_CLOSED"));
    await expect(setPollVote(client, "account", "activity", "message", null)).rejects.toMatchObject(
      { key: "errors:chat.pollClosed" },
    );
    expect(del).toHaveBeenCalledTimes(1);
  });

  it("does not vote with another account's session", async () => {
    const { client } = renderWithProviders(createElement(Fragment));
    client.setQueryData(sessionKeys.session, { id: "other" });
    await expect(
      setPollVote(client, "account", "activity", "message", "option"),
    ).rejects.toMatchObject({ key: "errors:chat.voteFailed" });
    expect(put).not.toHaveBeenCalled();
  });
});
