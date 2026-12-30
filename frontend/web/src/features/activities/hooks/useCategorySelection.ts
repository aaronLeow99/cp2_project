import { useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { browserMutation } from "../../../lib/api";
import { AppError } from "../../../lib/errors";
import { sessionKeys, useSession } from "../../auth/api";
import { isCurrentAccount, privateKey } from "../../auth/session-cache";
import { recommendKeys } from "../../recommend/api";
import { activityKeys, saveCategories, type CategorySelection } from "../api";

const categoriesChanged = "gatherx.categories-changed";

async function refreshSelection(client: QueryClient, account: string) {
  if (!isCurrentAccount(client, account)) return;
  await Promise.all([
    client.invalidateQueries({ queryKey: sessionKeys.session }),
    client.invalidateQueries({ queryKey: privateKey(account, ...activityKeys.categoryPrefs) }),
    client.invalidateQueries({ queryKey: privateKey(account, ...recommendKeys.list) }),
  ]);
}

/** Other tabs fetch the saved values from the server; the signal carries no profile data. */
export function useCategorySelectionSync() {
  const client = useQueryClient();
  const account = useSession().data?.id;
  useEffect(() => {
    const onChange = (event: StorageEvent) => {
      if (account && event.key === categoriesChanged) void refreshSelection(client, account);
    };
    window.addEventListener("storage", onChange);
    return () => window.removeEventListener("storage", onChange);
  }, [account, client]);
}

export function useSaveCategories() {
  const account = useSession().data?.id;
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: CategorySelection) =>
      browserMutation(async (headers) => {
        if (!isCurrentAccount(client, account)) throw new AppError("errors:explore.pinsFailed");
        return saveCategories(body, headers);
      }),
    onSuccess: async () => {
      if (!account || !isCurrentAccount(client, account)) return;
      try {
        localStorage.setItem(categoriesChanged, crypto.randomUUID());
      } catch {
        // The originating tab can still refresh when storage is unavailable.
      }
      await refreshSelection(client, account);
    },
  });
}
