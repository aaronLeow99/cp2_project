import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, browserMutation, type Schemas } from "../../lib/api";
import { AppError } from "../../lib/errors";
import { isCurrentAccount, privateKey } from "../auth/session-cache";

export type GearItem = Schemas["GearItemView"];
type GearAction =
  | { action: "add"; body: Schemas["GearItemInput"] }
  | { action: "rename"; itemId: string; label: string }
  | { action: "delete"; itemId: string }
  | { action: "check" | "uncheck" | "claim" | "release"; itemId: string }
  | { action: "seen"; itemId: string; version: number };

const gearKey = (account: string, id: string) => privateKey(account, "gear", id);
const root = "/api/v1/activities/{activity_id}/gear";

export function useGear(account: string, activity_id: string) {
  return useQuery({
    queryKey: gearKey(account, activity_id),
    queryFn: async ({ signal }) => {
      const { data, response } = await api.GET(root, { signal, params: { path: { activity_id } } });
      if (response.status === 401 || response.status === 403 || response.status === 404)
        return null;
      if (!data) throw new AppError("activity:gear.failure");
      return data;
    },
  });
}

export function useGearMutation(account: string, activity_id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: GearAction) => {
      const { response, error } = await browserMutation<{
        response: Response;
        error?: Schemas["ErrorEnvelope"];
      }>((headers) => {
        if (!isCurrentAccount(queryClient, account)) throw new AppError("activity:gear.failure");
        if (input.action === "add")
          return api.POST(root, { headers, params: { path: { activity_id } }, body: input.body });
        const params = { path: { activity_id, item_id: input.itemId } };
        switch (input.action) {
          case "rename":
            return api.PATCH(`${root}/{item_id}`, {
              headers,
              params,
              body: { label: input.label },
            });
          case "delete":
            return api.DELETE(`${root}/{item_id}`, { headers, params });
          case "check":
            return api.PUT(`${root}/{item_id}/check`, { headers, params });
          case "uncheck":
            return api.DELETE(`${root}/{item_id}/check`, { headers, params });
          case "claim":
            return api.PUT(`${root}/{item_id}/claim`, { headers, params });
          case "release":
            return api.DELETE(`${root}/{item_id}/claim`, { headers, params });
          case "seen":
            return api.PATCH(`${root}/{item_id}/claim`, {
              headers,
              params,
              body: { label_version: input.version },
            });
        }
      });
      if (!response.ok)
        throw new AppError(
          error?.error.code === "GEAR_ALREADY_CLAIMED"
            ? "activity:gear.conflict"
            : "activity:gear.failure",
        );
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: gearKey(account, activity_id) }),
  });
}
