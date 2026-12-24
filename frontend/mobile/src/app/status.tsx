// Service status: whether the API and its dependencies are ready.
import { fetchReadiness } from "@gatherx/api-client";
import { useEffect, useState } from "react";

import { apiUrl } from "../l4-features/auth/session";
import { useAppTranslation } from "../lib/i18n";
import { AppText, Button, Card } from "../l1-controls";
import { Notice, Screen } from "../l2-compositions";

export default function ReadinessScreen() {
  const { t } = useAppTranslation();
  const [attempt, setAttempt] = useState(0);
  // null while checking, "unavailable" when the API did not answer, else the API's own status text.
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetchReadiness(apiUrl, controller.signal)
      // fetchReadiness answers "db ok, redis ok" (diagnostic, not translated) or an English fallback.
      .then((text) => setStatus(text === "API unavailable" ? "unavailable" : text))
      .catch(() => {
        if (!controller.signal.aborted) setStatus("unavailable");
      });
    return () => controller.abort();
  }, [attempt]);

  return (
    <Screen>
      <Card>
        <AppText variant="title">{t("status:title")}</AppText>
        <Notice
          tone={status === "unavailable" ? "error" : "info"}
          message={status === null ? t("status:checking") : status === "unavailable" ? t("status:unavailable") : status}
        />
      </Card>
      <Button
        label={t("common:retry")}
        disabled={status === null}
        onPress={() => {
          setStatus(null);
          setAttempt((value) => value + 1);
        }}
      />
    </Screen>
  );
}
