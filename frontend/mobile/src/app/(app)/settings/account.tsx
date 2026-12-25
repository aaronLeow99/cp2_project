// Account (A1.07): the home area, which the profile shows. It does not decide what Home and Explore list:
// that is the browse region (ADR 0027). The state only narrows the areas. The pictures are on Edit profile.
import { useState } from "react";
import { View } from "react-native";

import { useTheme } from "../../../l0-foundations";
import { AppText, Button, Skeleton } from "../../../l1-controls";
import { ErrorState, Notice, Screen, Select } from "../../../l2-compositions";
import { useMe } from "../../../l4-features/auth/use-me";
import { byOrder } from "../../../l4-features/discovery/browse-region";
import { useRegions } from "../../../l4-features/onboarding/mobile";
import { useSaveHomeArea } from "../../../l4-features/profile/use-profile";
import { errorKey } from "../../../lib/errors";
import { useAppTranslation } from "../../../lib/i18n";

export default function AccountSettingsScreen() {
  const { t } = useAppTranslation();
  const { space } = useTheme();
  const home = useMe().data?.home_area_id ?? "";
  const regions = useRegions();
  const save = useSaveHomeArea();
  /** What the user has picked and not saved yet. */
  const [picked, setPicked] = useState<{ state: string; area: string } | null>(null);
  const all = regions.data ?? [];
  const state = picked?.state ?? all.find(({ id }) => id === home)?.parent_id ?? "";
  const area = picked?.area ?? home;
  const options = (level: string, parent?: string) =>
    all
      .filter((region) => region.level === level && (parent === undefined || region.parent_id === parent))
      .sort(byOrder)
      .map(({ id, name }) => ({ value: id, label: name }));
  const pick = (next: { state: string; area: string }) => {
    save.reset();
    setPicked(next);
  };
  return (
    <Screen edges={["left", "right", "bottom"]}>
      <AppText variant="muted">{t("settings:account.intro")}</AppText>
      <View style={{ gap: space.xs }}>
        <AppText variant="heading">{t("settings:account.homeArea")}</AppText>
        <AppText variant="muted">{t("app:settings.homeAreaHint")}</AppText>
      </View>
      {regions.isPending && <Skeleton style={{ height: 72 }} />}
      {regions.isError && !regions.data && (
        <ErrorState message={t("errors:onboarding.regionsFailed")} retryLabel={t("common:retry")} busy={regions.isFetching} onRetry={() => void regions.refetch()} />
      )}
      {regions.data && (
        <>
          <View style={{ flexDirection: "row", gap: space.md }}>
            <Select
              label={t("onboarding:area.state")}
              value={state}
              options={options("state")}
              placeholder={t("activity:create.choose")}
              closeLabel={t("common:close")}
              disabled={save.isPending}
              onChange={(next) => next !== state && pick({ state: next, area: "" })}
            />
            <Select
              label={t("activity:create.area")}
              value={area}
              options={options("area", state)}
              placeholder={t("activity:create.choose")}
              closeLabel={t("common:close")}
              disabled={save.isPending || state === ""}
              onChange={(next) => pick({ state, area: next })}
            />
          </View>
          <Notice tone="error" message={save.isError ? t(errorKey(save.error, "errors:settings.homeAreaFailed")) : ""} />
          <Notice message={save.isSuccess ? t("settings:account.saved") : ""} />
          <Button
            variant="primary"
            label={t("settings:account.save")}
            disabled={area === "" || area === home}
            pending={save.isPending}
            onPress={() => save.mutate(area, { onSuccess: () => setPicked(null) })}
          />
        </>
      )}
    </Screen>
  );
}
