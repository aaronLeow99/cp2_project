// Signs out: revokes the push token and the session on the server, then clears the signed-in state
// (A1.01). A partly failed revoke still signs out here and says so.
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { useNotice } from "../../lib/notice-store";
import { disablePush } from "../notifications/registration";
import { clearSignedInState } from "./clear-signed-in";
import { mobileSession } from "./session";
import { useMe } from "./use-me";

export function useSignOut() {
  const client = useQueryClient();
  const userId = useMe().data?.id;
  const showNotice = useNotice((state) => state.show);
  return useMutation({
    mutationFn: async () => {
      const pushRevoked = userId ? await disablePush(userId).then(() => true, () => false) : true;
      const revoked = await mobileSession.signOut();
      return revoked && pushRevoked;
    },
    onSuccess: (complete) => {
      if (!complete) showNotice("auth:notice.signedOutPartial");
      clearSignedInState(client);
    },
  });
}
