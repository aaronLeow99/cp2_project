import { matchLocale } from "@gatherx/i18n/metadata";
import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { api, browserMutation, type Profile, type Schemas } from "../../lib/api";
import { applyDisplay } from "../../lib/display";
import { AppError } from "../../lib/errors";
import { sessionKeys, useSession } from "../auth/api";
import { isCurrentAccount, privateKey } from "../auth/session-cache";
import { profileKeys, profileViews } from "../profile/keys";
import { recommendKeys } from "../recommend/api";

export type Settings = Schemas["Settings"];
/** The API refuses null for a field it is sent: send only the fields that change. */
type SettingsPatch = {
  [K in keyof Schemas["SettingsPatch"]]?: NonNullable<Schemas["SettingsPatch"][K]>;
};

export const settingsKeys = { mine: ["settings"] as const };

/** The user's display settings; `locale` is null until one is saved (follow the browser). */
export async function getSettings(): Promise<Settings> {
  const { data } = await api.GET("/api/v1/users/me/settings");
  if (!data) throw new AppError("errors:settings.loadFailed");
  return data;
}

export function settingsOptions(account?: string) {
  return queryOptions({
    queryKey: privateKey(account, ...settingsKeys.mine),
    queryFn: getSettings,
    staleTime: 300_000,
  });
}

export function useSettings() {
  const account = useSession().data?.id;
  return useQuery({ ...settingsOptions(account), enabled: Boolean(account) });
}

/**
 * Applies the saved theme and language in the signed-in shell, and keeps the copy that the next
 * load starts from (lib/display.ts). The API is the source of truth (owner, T-W1.07).
 */
export function useApplySettings() {
  const account = useSession(false).data?.id;
  const { data, errorUpdateCount } = useSettings();
  const [readyAccount, setReadyAccount] = useState<string>();
  const [failedAccount, setFailedAccount] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!data || !account) return;
    let active = true;
    void applyDisplay({ theme: data.theme, locale: data.locale ?? null }).then(
      (applied) => {
        if (active && applied) setReadyAccount(account);
      },
      () => {
        if (active) setFailedAccount(account);
      },
    );
    return () => {
      active = false;
    };
  }, [account, attempt, data]);
  return {
    // A previous settings error already showed the shell with cached display preferences.
    // Keep it mounted while a later focus refetch tries to recover those settings.
    pending: Boolean(account && readyAccount !== account && errorUpdateCount === 0),
    failed: Boolean(account && failedAccount === account),
    retry: () => {
      setFailedAccount(undefined);
      setAttempt((value) => value + 1);
    },
  };
}

function saveSettings(patch: SettingsPatch, isCurrent: () => boolean): Promise<Settings> {
  return browserMutation(async (headers) => {
    if (!isCurrent()) throw new AppError("errors:settings.saveFailed");
    const { data } = await api.PATCH("/api/v1/users/me/settings", { body: patch, headers });
    if (!data) throw new AppError("errors:settings.saveFailed");
    return data;
  });
}

/**
 * Saves a choice at once and shows it at once; if the request fails the previous value comes
 * back (owner, T-W1.07 Q8). The first save also stores the language shown, so a user who only
 * changes the theme keeps their language (Q3).
 */
export function useSaveSettings() {
  const account = useSession().data?.id;
  const settingsKey = privateKey(account, ...settingsKeys.mine);
  const client = useQueryClient();
  const { i18n } = useTranslation();
  const mutation = useMutation({
    mutationFn: (patch: SettingsPatch) =>
      saveSettings(patch, () => isCurrentAccount(client, account)),
    onMutate: async (patch: SettingsPatch) => {
      await client.cancelQueries({ queryKey: settingsKey });
      const previous = client.getQueryData<Settings>(settingsKey);
      if (previous && isCurrentAccount(client, account)) {
        client.setQueryData<Settings>(settingsKey, { ...previous, ...patch });
      }
      return { previous };
    },
    onError: (_error, _patch, context) => {
      if (context?.previous && isCurrentAccount(client, account))
        client.setQueryData(settingsKey, context.previous);
    },
    onSuccess: (saved, patch) => {
      if (!isCurrentAccount(client, account)) return;
      client.setQueryData(settingsKey, saved);
      if (patch.profile_visibility)
        void client.invalidateQueries({ queryKey: profileViews(account) });
    },
  });
  const save = (patch: SettingsPatch) => {
    const current = client.getQueryData<Settings>(settingsKey);
    const first = !current?.locale && !patch.locale;
    mutation.mutate(first ? { locale: matchLocale([i18n.language]), ...patch } : patch);
  };
  return { ...mutation, save };
}

/** Changes the home area (an area, not a state); `INVALID_HOME_AREA` otherwise. */
export function saveHomeArea(areaId: string): Promise<Profile> {
  return browserMutation(async (headers) => {
    const { data } = await api.PATCH("/api/v1/users/me", {
      body: { home_area_id: areaId },
      headers,
    });
    if (!data) throw new AppError("errors:settings.homeAreaFailed");
    return data;
  });
}

/**
 * Saves the home area after the picker confirms it. For You, Explore and Search read the home
 * area from the session, so their lists follow; recommendations are fetched again (the API makes a
 * new snapshot for the new area).
 */
export function useSaveHomeArea() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: saveHomeArea,
    onSuccess: async (profile) => {
      if (client.getQueryData<Profile>(sessionKeys.session)?.id !== profile.id) return;
      client.setQueryData(sessionKeys.session, profile);
      await client.invalidateQueries({ queryKey: privateKey(profile.id, ...recommendKeys.list) });
    },
  });
}

export type ProfileImage = "avatar" | "banner";
const imagePaths = {
  avatar: "/api/v1/users/me/avatar",
  banner: "/api/v1/users/me/banner",
} as const;

function profileImagesKey(account: string | undefined) {
  return privateKey(account, "profile-images");
}

export function useProfileImages() {
  const session = useSession().data;
  const username = session?.username;
  return useQuery({
    queryKey: profileImagesKey(session?.id),
    enabled: Boolean(username),
    queryFn: async ({ signal }) => {
      if (!username) throw new AppError("settings:images.loadFailed");
      const { data } = await api.GET("/api/v1/users/{username}", {
        params: { path: { username } },
        signal,
      });
      if (!data) throw new AppError("settings:images.loadFailed");
      return { avatar: data.avatar_url ?? null, banner: data.banner_url ?? null };
    },
  });
}

export function useChangeProfileImage(kind: ProfileImage) {
  const account = useSession().data?.id;
  const client = useQueryClient();
  const queryKey = profileImagesKey(account);
  return useMutation({
    mutationFn: (file: Blob | null) =>
      browserMutation(async (headers) => {
        if (!isCurrentAccount(client, account)) throw new AppError("settings:images.saveFailed");
        const path = imagePaths[kind];
        if (!file) {
          const { response } = await api.DELETE(path, { headers });
          if (!response.ok) throw new AppError("settings:images.removeFailed");
          return null;
        }
        const { data, response } = await api.POST(path, {
          headers,
          body: { file: "upload" },
          bodySerializer: () => {
            const form = new FormData();
            form.set("file", file, "upload");
            return form;
          },
        });
        if (response.status === 413) throw new AppError("settings:images.tooLarge");
        if (response.status === 415) throw new AppError("settings:images.unsupported");
        if (!data) throw new AppError("settings:images.saveFailed");
        return data.url;
      }),
    onSuccess: async (url) => {
      await client.cancelQueries({ queryKey });
      if (!isCurrentAccount(client, account)) return;
      client.setQueryData<Record<ProfileImage, string | null>>(queryKey, (images) =>
        images ? { ...images, [kind]: url } : undefined,
      );
      const username = client.getQueryData<Profile>(sessionKeys.session)?.username;
      if (username) {
        const key = profileKeys(account, username).header;
        await client.cancelQueries({ queryKey: key });
        if (isCurrentAccount(client, account)) {
          client.setQueryData<Schemas["ProfileView"] | null>(key, (view) =>
            view ? { ...view, [kind === "avatar" ? "avatar_url" : "banner_url"]: url } : view,
          );
        }
      }
      void client.invalidateQueries({ queryKey });
    },
  });
}
