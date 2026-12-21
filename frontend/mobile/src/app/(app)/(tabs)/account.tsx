// The Account tab (A1.01): who is signed in, My RSVPs, push, system status and sign out.
// Profile, settings, language and theme screens arrive with A1.06 and A1.07.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";

import { VerifyEmailBanner } from "../../../l4-features/auth/VerifyEmailBanner";
import { mobileSession } from "../../../l4-features/auth/session";
import { useMe } from "../../../l4-features/auth/use-me";
import { disablePush, enablePush, pushIsEnabled } from "../../../l4-features/notifications/registration";
import { errorKey } from "../../../lib/errors";
import { useAppTranslation } from "../../../lib/i18n";
import { useNotice } from "../../../lib/notice-store";
import { clearSignedInState } from "../../../lib/query";
import { AppText, Button, Card } from "../../../l1-controls";
import { Notice, Screen } from "../../../l2-compositions";

export default function AccountScreen() {
  const { t } = useAppTranslation();
  const client = useQueryClient();
  const profile = useMe().data;
  const userId = profile?.id;
  const showNotice = useNotice((state) => state.show);

  const push = useQuery({
    queryKey: ["push", userId],
    queryFn: () => pushIsEnabled(userId as string),
    enabled: userId !== undefined,
  });
  const togglePush = useMutation({
    mutationFn: async (enable: boolean) => {
      if (!userId) return;
      if (enable) await enablePush(userId);
      else await disablePush(userId);
    },
    onSettled: () => client.invalidateQueries({ queryKey: ["push", userId] }),
  });
  const signOut = useMutation({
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

  if (!profile) return null;
  const busy = togglePush.isPending || signOut.isPending;
  return (
    <Screen>
      <VerifyEmailBanner />
      <Card>
        <AppText variant="title">{t("auth:title.welcome", { name: profile.display_name })}</AppText>
        <AppText variant="muted">{profile.email}</AppText>
      </Card>
      <Button label={t("activity:rsvp.mine")} accessibilityRole="link" onPress={() => router.push("/my-rsvps")} />
      <Button
        label={t(push.data ? "notifications:push.disable" : "notifications:push.enable")}
        disabled={busy || push.isPending}
        onPress={() => togglePush.mutate(!push.data)}
      />
      {togglePush.isError && (
        <Notice tone="error" message={t(errorKey(togglePush.error, "notifications:push.updateFailed"))} />
      )}
      <Button label={t("common:systemStatus")} accessibilityRole="link" onPress={() => router.push("/status")} />
      <Button
        variant="danger"
        label={t(signOut.isPending ? "common:pleaseWait" : "auth:action.signOut")}
        disabled={busy}
        onPress={() => signOut.mutate()}
      />
      {signOut.isError && <Notice tone="error" message={t("errors:auth.localSignOutFailed")} />}
    </Screen>
  );
}
