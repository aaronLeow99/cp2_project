// Invitations: redeeming one, and the host's list, after the web's features/invites/api.ts.
import type { components } from "@gatherx/api-client";
import { apiErrorCode } from "@gatherx/i18n/api-errors";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";

import { AppError, type TranslationKey } from "../../lib/errors";
import { api, authorized, type Auth, type Result } from "../auth/authorized";
import { invitedPreview } from "../photo/photo";
import type { PendingInvite } from "./pending";

const ERRORS: Record<string, TranslationKey> = {
  INVITE_EXPIRED: "activity:invites.expired",
  INVITE_EXHAUSTED: "activity:invites.exhausted",
  INVITE_REVOKED: "activity:invites.revoked",
  INVITE_INVALID: "activity:invites.invalid",
  ACTIVITY_NOT_FOUND: "activity:notFound.title",
};

async function run<T>(operation: (auth: Auth) => Promise<Result<T>>, signal?: AbortSignal): Promise<Result<T>> {
  const answer = await authorized(operation, signal);
  if (answer.response.ok) return answer;
  const code = apiErrorCode(answer.error);
  throw new AppError((code && ERRORS[code]) || "activity:invites.failed");
}

async function read<T>(operation: (auth: Auth) => Promise<Result<T>>, signal?: AbortSignal): Promise<T> {
  const { data } = await run(operation, signal);
  if (data === undefined) throw new AppError("activity:invites.failed");
  return data;
}

/** The activity an invitation opens, as the server shows it to this viewer. */
export function useInvitePreview(entry: PendingInvite | undefined) {
  return useQuery({
    queryKey: ["invite-preview", entry?.slug, entry?.nonce],
    enabled: entry !== undefined,
    retry: false,
    staleTime: Infinity,
    queryFn: async () => {
      if (!entry || entry.deadline <= Date.now()) throw new AppError("activity:invites.expired");
      const preview = await read((auth) =>
        api.POST("/api/v1/activities/{activity_id}/invites/redeem", { params: { path: { activity_id: entry.slug } }, body: { token: entry.token }, ...auth }),
      );
      return invitedPreview(preview);
    },
  });
}

export const inviteListKey = (activityId: string) => ["host-invites", activityId] as const;

export function useInviteList(activity_id: string) {
  return useInfiniteQuery({
    queryKey: inviteListKey(activity_id),
    queryFn: ({ pageParam, signal }) =>
      read((auth) => api.GET("/api/v1/activities/{activity_id}/invites", { params: { path: { activity_id }, query: { cursor: pageParam } }, ...auth }), signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.next_cursor ?? undefined,
  });
}

export const createInvite = (activity_id: string, body: components["schemas"]["InviteCreate"]) =>
  read((auth) => api.POST("/api/v1/activities/{activity_id}/invites", { params: { path: { activity_id } }, body, ...auth }));

export async function revokeInvite(activity_id: string, invite_id: string): Promise<void> {
  await run<unknown>((auth) => api.DELETE("/api/v1/activities/{activity_id}/invites/{invite_id}", { params: { path: { activity_id, invite_id } }, ...auth }));
}
