import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { SessionRequired } from "../../lib/errors";
import type { Activity } from "../../lib/models";
import { meKey } from "../../lib/query";
import { viewerOf } from "../../lib/viewer";
import { activityKeys } from "../discovery/mobile";
import type { Profile } from "../onboarding/api";
import { activitiesById, allBookings, hostedActivities } from "../personal/api";
import { mayReach } from "../personal/reach";
import { changeImage, profileKey, readHistory, readImage, readProfile, readStats, saveHomeArea, saveProfile, type ProfileView } from "./api";
import { retryPicture, type ProfileImage } from "./images";

const keys = {
  header: (username: string) => [...profileKey, username, "header"] as const,
  history: (username: string) => [...profileKey, username, "history"] as const,
  stats: (username: string) => [...profileKey, username, "stats"] as const,
  groups: (username: string) => [...profileKey, username, "groups"] as const,
};

/** Asked again each time: its owner may have closed the profile since. */
export function useProfile(username: string) {
  return useQuery({
    queryKey: keys.header(username),
    queryFn: ({ signal }) => readProfile(username, signal),
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
  });
}

export function useProfileHistory(username: string, enabled: boolean) {
  return useInfiniteQuery({
    queryKey: keys.history(username),
    enabled,
    queryFn: ({ pageParam, signal }) => readHistory(username, pageParam, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last?.next_cursor ?? undefined,
  });
}

export function useProfileStats(username: string, enabled: boolean) {
  return useQuery({ queryKey: keys.stats(username), enabled, queryFn: ({ signal }) => readStats(username, signal) });
}

/** A picture by its path. A new picture has a new path, so what was read stays right. */
export function useProfileImage(path: string | null | undefined) {
  return useQuery({
    queryKey: ["profile-image", path],
    enabled: Boolean(path),
    queryFn: ({ signal }) => readImage(path as string, signal),
    staleTime: Infinity,
    retry: (failures, cause) => !(cause instanceof SessionRequired) && retryPicture(failures),
  }).data;
}

const GROUPS = 3;

/** The next three activities the user hosts or has a place in. */
export function useMyGroups(username: string, enabled: boolean) {
  return useQuery({
    queryKey: keys.groups(username),
    enabled,
    queryFn: async ({ signal }) => {
      const now = Date.now();
      const open = (activity: Activity) => activity.status === "published" && Date.parse(activity.ends_at) > now;
      const enough = (found: Activity[]) => found.filter(open).length < GROUPS;
      const hosted = (await hostedActivities({ from_at: new Date(now).toISOString() }, signal, enough)).filter(open);
      const joined = (await allBookings(signal))
        .filter((rsvp) => rsvp.status === "confirmed" && mayReach(rsvp, now) && !hosted.some(({ id }) => id === rsvp.activity_id))
        .sort((a, b) => Date.parse(a.activity_starts_at) - Date.parse(b.activity_starts_at));
      const places = (await activitiesById(joined.map((rsvp) => rsvp.activity_id), signal, enough)).filter(
        (activity) => open(activity) && viewerOf(activity).rsvp?.status === "confirmed",
      );
      return [...hosted, ...places].sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at)).slice(0, GROUPS);
    },
  });
}

/** Whether the answer still belongs to the account that asked. */
function useStillSignedIn() {
  const client = useQueryClient();
  return (id: string) => client.getQueryData<Profile | null>(meKey)?.id === id;
}

export function useSaveProfile(username: string) {
  const client = useQueryClient();
  const still = useStillSignedIn();
  return useMutation({
    mutationFn: saveProfile,
    onSuccess: (saved) => {
      if (!still(saved.id)) return;
      client.setQueryData(meKey, saved);
      client.setQueryData<ProfileView | null>(keys.header(username), (view) => (view ? { ...view, display_name: saved.display_name, bio: saved.bio } : view));
    },
  });
}

export function useSaveHomeArea() {
  const client = useQueryClient();
  const still = useStillSignedIn();
  return useMutation({
    mutationFn: saveHomeArea,
    onSuccess: async (saved) => {
      if (!still(saved.id)) return;
      client.setQueryData(meKey, saved);
      await Promise.all([client.invalidateQueries({ queryKey: activityKeys.recommendations }), client.invalidateQueries({ queryKey: profileKey })]);
    },
  });
}

export function useChangeImage(kind: ProfileImage, username: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (file: Blob | null) => changeImage(kind, file),
    onSuccess: (url) => {
      client.setQueryData<ProfileView | null>(keys.header(username), (view) => (view ? { ...view, [`${kind}_url`]: url } : view));
      void client.invalidateQueries({ queryKey: keys.header(username) });
    },
  });
}
