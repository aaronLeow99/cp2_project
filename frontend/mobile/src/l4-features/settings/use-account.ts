import { useMutation, useQueryClient } from "@tanstack/react-query";

import { AppError } from "../../lib/errors";
import { meKey } from "../../lib/query";
import { apiUrl, mobileSession } from "../auth/session";
import { registeredDevice } from "../notifications/registration";
import type { Profile } from "../onboarding/api";
import { profileKey } from "../profile/api";
import { createAccountApi, USERNAME_TOO_SOON } from "./account-api";

const accountApi = createAccountApi(apiUrl, mobileSession.withAccessToken);

export function useChangeUsername() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: accountApi.changeUsername,
    onSuccess: async (saved) => {
      // An answer that arrives after signing out, or for another account, changes nothing.
      if (client.getQueryData<Profile | null>(meKey)?.id !== saved.id) return;
      client.setQueryData(meKey, saved);
      await client.invalidateQueries({ queryKey: profileKey });
    },
    // It was changed on another device: ask again when it may change next.
    onError: (cause) => {
      if (cause instanceof AppError && cause.key === USERNAME_TOO_SOON) void client.invalidateQueries({ queryKey: meKey });
    },
  });
}

export function useChangePassword() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ current, password }: { current: string; password: string }) => {
      const id = client.getQueryData<Profile | null>(meKey)?.id;
      // Push stays on for this phone only.
      const device_id = id ? await registeredDevice(id) : undefined;
      await accountApi.changePassword({ current_password: current, new_password: password, device_id });
    },
  });
}
