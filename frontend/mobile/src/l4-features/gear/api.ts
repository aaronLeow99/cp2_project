// The gear checklist of one activity, after the web's features/gear/api.ts. Only the host and people
// with a seat or an open offer get one; private items are the viewer's own (INV-28).
import type { components } from "@gatherx/api-client";
import { apiErrorCode } from "@gatherx/i18n/api-errors";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type { GearInput } from "../../lib/schemas";
import { AppError } from "../../lib/errors";
import { api, authorized, type Auth, type Result } from "../auth/authorized";

type Schemas = components["schemas"];
export type GearItem = Schemas["GearItemView"];
export type GearAction =
  | { action: "check" | "uncheck" | "claim" | "release"; itemId: string }
  | { action: "add"; body: GearInput }
  | { action: "rename"; itemId: string; label: string }
  | { action: "delete"; itemId: string }
  | { action: "seen"; itemId: string; version: number };

const gearKey = (activityId: string) => ["gear", activityId] as const;
const root = "/api/v1/activities/{activity_id}/gear";
const item = `${root}/{item_id}` as const;

/** The checklist, or null when the server does not show it to this viewer. */
export function useGear(activityId: string) {
  return useQuery({
    queryKey: gearKey(activityId),
    queryFn: async ({ signal }): Promise<Schemas["GearList"] | null> => {
      const { data, response } = await authorized(
        (auth) => api.GET("/api/v1/activities/{activity_id}/gear", { params: { path: { activity_id: activityId } }, ...auth }),
        signal,
      );
      if (response.status === 403 || response.status === 404) return null;
      if (!data) throw new AppError("activity:gear.failure");
      return data;
    },
  });
}

function send(activityId: string, input: GearAction, auth: Auth): Promise<Result<unknown>> {
  if (input.action === "add") return api.POST(root, { params: { path: { activity_id: activityId } }, body: input.body, ...auth });
  const options = { params: { path: { activity_id: activityId, item_id: input.itemId } }, ...auth };
  switch (input.action) {
    case "rename":
      return api.PATCH(item, { ...options, body: { label: input.label } });
    case "delete":
      return api.DELETE(item, options);
    case "check":
      return api.PUT(`${item}/check`, options);
    case "uncheck":
      return api.DELETE(`${item}/check`, options);
    case "claim":
      return api.PUT(`${item}/claim`, options);
    case "release":
      return api.DELETE(`${item}/claim`, options);
    case "seen":
      return api.PATCH(`${item}/claim`, { ...options, body: { label_version: input.version } });
  }
}

/** One change; the list is read again after it, also when it failed. A claim is never optimistic. */
export function useGearMutation(activityId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (input: GearAction) => {
      const { error, response } = await authorized((auth) => send(activityId, input, auth));
      if (!response.ok) throw new AppError(apiErrorCode(error) === "GEAR_ALREADY_CLAIMED" ? "activity:gear.conflict" : "activity:gear.failure");
    },
    onSettled: () => client.invalidateQueries({ queryKey: gearKey(activityId) }),
  });
}
