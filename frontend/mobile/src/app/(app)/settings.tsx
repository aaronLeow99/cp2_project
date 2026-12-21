// Settings (A1.01): push notifications and system status for now. Language, theme and the rest of
// the web's settings arrive with A1.06 and A1.07.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";

import { VerifyEmailBanner } from "../../l4-features/auth/VerifyEmailBanner";
import { useMe } from "../../l4-features/auth/use-me";
import { disablePush, enablePush, pushIsEnabled } from "../../l4-features/notifications/registration";
import { errorKey } from "../../lib/errors";
import { useAppTranslation } from "../../lib/i18n";
import { Button } from "../../l1-controls";
import { Notice, Screen } from "../../l2-compositions";

export default function SettingsScreen() {
  const { t } = useAppTranslation();
  const client = useQueryClient();
  const userId = useMe().data?.id;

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

  return (
    <Screen>
      <VerifyEmailBanner />
      <Button
        label={t(push.data ? "notifications:push.disable" : "notifications:push.enable")}
        disabled={togglePush.isPending || push.isPending}
        onPress={() => togglePush.mutate(!push.data)}
      />
      {togglePush.isError && (
        <Notice tone="error" message={t(errorKey(togglePush.error, "notifications:push.updateFailed"))} />
      )}
      <Button label={t("common:systemStatus")} accessibilityRole="link" onPress={() => router.push("/status")} />
    </Screen>
  );
}
