import { matchLocale } from "@gatherx/i18n";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { api, browserMutation, type Profile, type Schemas } from "../../lib/api";
import { applyDisplay } from "../../lib/display";
import { AppError } from "../../lib/errors";
import { sessionKeys } from "../auth/api";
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

export function useSettings() {
  return useQuery({ queryKey: settingsKeys.mine, queryFn: getSettings, staleTime: 300_000 });
}

/**
 * Applies the saved theme and language in the signed-in shell, and keeps the copy that the next
 * load starts from (lib/display.ts). The API is the source of truth (owner, T-W1.07).
 */
export function useApplySettings() {
  const { data } = useSettings();
  useEffect(() => {
    if (data) applyDisplay({ theme: data.theme, locale: data.locale ?? null });
  }, [data]);
}

export function saveSettings(patch: SettingsPatch): Promise<Settings> {
  return browserMutation(async (headers) => {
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
  const client = useQueryClient();
  const { i18n } = useTranslation();
  const mutation = useMutation({
    mutationFn: saveSettings,
    onMutate: async (patch: SettingsPatch) => {
      await client.cancelQueries({ queryKey: settingsKeys.mine });
      const previous = client.getQueryData<Settings>(settingsKeys.mine);
      if (previous) client.setQueryData<Settings>(settingsKeys.mine, { ...previous, ...patch });
      return { previous };
    },
    onError: (_error, _patch, context) => {
      if (context?.previous) client.setQueryData(settingsKeys.mine, context.previous);
    },
    onSuccess: (saved) => client.setQueryData(settingsKeys.mine, saved),
  });
  const save = (patch: SettingsPatch) => {
    const current = client.getQueryData<Settings>(settingsKeys.mine);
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
      client.setQueryData(sessionKeys.session, profile);
      await client.invalidateQueries({ queryKey: recommendKeys.list });
    },
  });
}
