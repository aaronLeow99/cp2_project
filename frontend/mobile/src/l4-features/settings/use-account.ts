import { useMutation, useQueryClient } from "@tanstack/react-query";

import { AppError } from "../../lib/errors";
import { useNotice } from "../../lib/notice-store";
import { meKey } from "../../lib/query";
import { clearSignedInState } from "../auth/clear-signed-in";
import { apiUrl, mobileSession } from "../auth/session";
import { registeredDevice } from "../notifications/registration";
import type { Profile } from "../onboarding/api";
import { profileKey } from "../profile/api";
import { createAccountApi, refusedDeletion, USERNAME_TOO_SOON } from "./account-api";

const accountApi = createAccountApi(apiUrl, mobileSession.withAccessToken, mobileSession.deleteAccount);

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

/**
 * Deletes the account for good (ADR 0028). After it the phone keeps nothing of the account: the login, the push
 * registration, cached answers, drafts, an invitation, the language and the theme. The gate then opens the
 * sign-in screen, which says that the account is deleted.
 */
export function useDeleteAccount() {
  const client = useQueryClient();
  const showNotice = useNotice((state) => state.show);
  const account = () => client.getQueryData<Profile | null>(meKey)?.id;
  return useMutation({
    mutationFn: accountApi.deleteAccount,
    onMutate: account,
    onSuccess: (_, _password, deleted) => {
      // The login can end before the answer comes. Whoever signed in meanwhile keeps their own.
      const now = account();
      if (now !== undefined && now !== deleted) return;
      showNotice("auth:notice.accountDeleted");
      clearSignedInState(client);
    },
    onError: async (cause) => {
      if (refusedDeletion(cause)) return;
      // No answer, or one that says nothing: is there still a login? Without one the gate opens the sign-in
      // screen, which claims nothing. Without a connection it is not known, and the page stays.
      const profile = await mobileSession.restore().catch(() => undefined);
      if (profile === null) clearSignedInState(client, "login lost");
    },
  });
}
