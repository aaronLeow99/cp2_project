import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, browserMutation, type Schemas } from "../../lib/api";
import { AppError } from "../../lib/errors";
import { isCurrentAccount, privateKey } from "../auth/session-cache";
import type { PendingInvite } from "./storage";

const inviteErrors = {
  INVITE_EXPIRED: "activity:invites.expired",
  INVITE_EXHAUSTED: "activity:invites.exhausted",
  INVITE_REVOKED: "activity:invites.revoked",
  INVITE_INVALID: "activity:invites.invalid",
  ACTIVITY_NOT_FOUND: "activity:notFound.title",
} as const;

export function inviteError(code: string | undefined) {
  return inviteErrors[code as keyof typeof inviteErrors] ?? "activity:invites.failed";
}

function requireData<T>({ data, error }: { data?: T; error?: Schemas["ErrorEnvelope"] }): T {
  if (data !== undefined) return data;
  throw new AppError(inviteError(error?.error.code));
}

export const invitePreviewKey = (account: string | undefined, slug: string | undefined) =>
  privateKey(account, "invite-preview", slug);

export function useInvitePreview(account: string | undefined, entry: PendingInvite | undefined) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: [...invitePreviewKey(account, entry?.slug), entry?.nonce],
    enabled: Boolean(account && entry),
    retry: false,
    staleTime: Infinity,
    queryFn: async () => {
      if (!entry || entry.deadline <= Date.now()) throw new AppError("activity:invites.expired");
      const preview = requireData(
        await browserMutation((headers) => {
          if (!isCurrentAccount(queryClient, account))
            throw new AppError("errors:session.profileFailed");
          return api.POST("/api/v1/activities/{activity_id}/invites/redeem", {
            headers,
            params: { path: { activity_id: entry.slug } },
            body: { token: entry.token },
          });
        }),
      );
      // No photo until the viewer has a place (ADR 0031). The server refuses it then, but the
      // browser of someone who left can still have it and would show it without asking.
      return preview.visibility === "invite_only" && preview.viewer?.role === "visitor"
        ? { ...preview, cover_url: null }
        : preview;
    },
  });
}

export const inviteListKey = (account: string, id: string) =>
  privateKey(account, "host-invites", id);
export function useInviteList(account: string, activity_id: string) {
  return useInfiniteQuery({
    queryKey: inviteListKey(account, activity_id),
    queryFn: async ({ pageParam }) =>
      requireData(
        await api.GET("/api/v1/activities/{activity_id}/invites", {
          params: { path: { activity_id }, query: { cursor: pageParam } },
        }),
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.next_cursor ?? undefined,
  });
}

export async function createInvite(
  activity_id: string,
  body: Schemas["InviteCreate"],
  checkSession: () => boolean,
) {
  return requireData(
    await browserMutation((headers) => {
      if (!checkSession()) throw new AppError("errors:session.profileFailed");
      return api.POST("/api/v1/activities/{activity_id}/invites", {
        headers,
        params: { path: { activity_id } },
        body,
      });
    }),
  );
}

export async function revokeInvite(
  activity_id: string,
  invite_id: string,
  checkSession: () => boolean,
) {
  const { response, error } = await browserMutation((headers) => {
    if (!checkSession()) throw new AppError("errors:session.profileFailed");
    return api.DELETE("/api/v1/activities/{activity_id}/invites/{invite_id}", {
      headers,
      params: { path: { activity_id, invite_id } },
    });
  });
  if (!response.ok) throw new AppError(inviteError(error?.error.code));
}
