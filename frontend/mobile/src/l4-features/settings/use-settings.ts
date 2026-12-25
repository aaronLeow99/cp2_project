import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { useLocale } from "../../lib/i18n";
import { meKey, settingsKey } from "../../lib/query";
import { showNewRegion } from "../discovery/keys";
import { profileKey } from "../profile/api";
import { fetchSettings, saveSettings } from "./api";
import { withLocale, type Settings, type SettingsPatch } from "./patch";

export function useSettings(enabled = true) {
  return useQuery({ queryKey: settingsKey, queryFn: ({ signal }) => fetchSettings(signal), enabled });
}

/** Shows a choice at once and saves it; the previous one comes back when the save fails. */
export function useSaveSettings() {
  const client = useQueryClient();
  const locale = useLocale();
  const account = () => client.getQueryData<{ id: string } | null>(meKey)?.id;
  const mutation = useMutation({
    mutationFn: saveSettings,
    onMutate: async (patch) => {
      const owner = account();
      await client.cancelQueries({ queryKey: settingsKey });
      const previous = client.getQueryData<Settings>(settingsKey);
      if (previous) client.setQueryData<Settings>(settingsKey, { ...previous, ...patch });
      return { owner, previous };
    },
    // An answer that arrives after signing out, or for another account, changes nothing.
    onError: (_error, _patch, context) => {
      if (context?.previous && context.owner === account()) client.setQueryData(settingsKey, context.previous);
    },
    onSuccess: (saved, patch, context) => {
      if (context.owner !== account()) return;
      client.setQueryData(settingsKey, saved);
      if (patch.profile_visibility) void client.invalidateQueries({ queryKey: profileKey });
      if (Object.hasOwn(patch, "browse_region_id")) showNewRegion(client);
    },
  });
  const save = (patch: SettingsPatch, options?: { onSuccess?: () => void }) =>
    mutation.mutate(withLocale(patch, client.getQueryData<Settings>(settingsKey), locale), options);
  return { save, reset: mutation.reset, isPending: mutation.isPending, isError: mutation.isError, error: mutation.error };
}
