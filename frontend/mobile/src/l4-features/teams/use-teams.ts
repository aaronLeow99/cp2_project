import { useQuery } from "@tanstack/react-query";

import { api, authorized } from "../auth/authorized";
import { createTeamsApi } from "./teams-api";
import { teamsKey } from "./teams-requests";

export const teamsApi = createTeamsApi(api, authorized);

/** The teams of an activity as the viewer may see them, or null when they may not. */
export function useTeams(activityId: string, enabled = true) {
  return useQuery({ queryKey: teamsKey(activityId), queryFn: ({ signal }) => teamsApi.read(activityId, signal), enabled });
}

/** Everybody's level, for the host. Under the roster's key, so it follows joins and leaves as the roster does. */
export function useLevels(activityId: string, enabled: boolean) {
  return useQuery({ queryKey: ["roster", activityId, "levels"], queryFn: ({ signal }) => teamsApi.levels(activityId, signal), enabled });
}
