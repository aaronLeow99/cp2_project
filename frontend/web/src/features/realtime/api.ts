import type { QueryClient } from "@tanstack/react-query";
import { api, browserMutation, restoreSession } from "../../lib/api";
import { isCurrentAccount } from "../auth/session-cache";

export async function getSocketTicket(
  client: QueryClient,
  account: string,
): Promise<string | null> {
  const issue = () =>
    browserMutation(async (headers) =>
      isCurrentAccount(client, account) ? api.POST("/api/v1/ws-tickets", { headers }) : null,
    );
  const result = await issue();
  if (result?.data) return result.data.ticket;
  if (result?.response.status !== 401) return null;
  const session = await restoreSession();
  if (session?.id !== account) return null;
  return (await issue())?.data?.ticket ?? null;
}
