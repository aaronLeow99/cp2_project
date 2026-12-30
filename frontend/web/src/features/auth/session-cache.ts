import { clearInvites, resumeInviteExpiry } from "../invites/storage";
import { type QueryClient, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { discardSessionRead, type Profile } from "../../lib/api";

export const sessionKeys = { session: ["auth", "session"] as const };
const privatePrefix = ["private"] as const;
const changeSignal = "gatherx.session-change";

export function privateKey(account: string | undefined, ...key: readonly unknown[]) {
  return [...privatePrefix, account, ...key] as const;
}

export function isCurrentAccount(client: QueryClient, account: string | undefined) {
  return Boolean(
    account && client.getQueryData<Profile | null>(sessionKeys.session)?.id === account,
  );
}

export function clearPrivateQueries(client: QueryClient) {
  void client.cancelQueries({ queryKey: privatePrefix });
  client.removeQueries({ queryKey: privatePrefix });
}

export function setBrowserSession(client: QueryClient, profile: Profile | null) {
  const previous = client.getQueryData<Profile | null>(sessionKeys.session);
  if (profile === null || (previous && profile.id !== previous.id)) clearInvites();
  discardSessionRead();
  void client.cancelQueries({ queryKey: sessionKeys.session });
  clearPrivateQueries(client);
  client.setQueryData(sessionKeys.session, profile);
  // Storage events notify other tabs. The value carries no profile or credentials.
  try {
    localStorage.setItem(changeSignal, (profile ? "in:" : "out:") + crypto.randomUUID());
  } catch {
    // If browser storage is unavailable, the normal session refetch still checks identity.
  }
}

export function useSessionSync() {
  const client = useQueryClient();
  useEffect(() => {
    resumeInviteExpiry();
    const onChange = (event: StorageEvent) => {
      if (event.key !== changeSignal) return;
      if (
        event.newValue?.startsWith("out:") ||
        client.getQueryData<Profile | null>(sessionKeys.session)
      )
        clearInvites();
      discardSessionRead();
      void client.resetQueries({ queryKey: sessionKeys.session, exact: true });
      clearPrivateQueries(client);
    };
    window.addEventListener("storage", onChange);
    return () => window.removeEventListener("storage", onChange);
  }, [client]);
}
