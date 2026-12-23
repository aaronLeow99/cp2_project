// Activity detail (A1.01 moves it onto the kit and i18n; A1.03 rebuilds it).
import { useQuery } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Linking } from "react-native";
import { formatPrice } from "@gatherx/i18n/format";
import { formatDateTime } from "@gatherx/i18n/time";

import { venueDirections } from "../../../features/discovery/filters";
import { discoveryApi } from "../../../features/discovery/mobile";
import { useCategories } from "../../../features/onboarding/mobile";
import { ActivityRsvp } from "../../../features/rsvp/Controls";
import { errorKey } from "../../../lib/errors";
import { useAppTranslation, useLocale } from "../../../lib/i18n";
import { AppText, Button, Card, Loading, Notice, Row, Screen } from "../../../ui";

export default function ActivityDetail() {
  const { t } = useAppTranslation();
  const locale = useLocale();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [mapFailed, setMapFailed] = useState(false);
  const result = useQuery({
    queryKey: ["activity", id],
    queryFn: ({ signal }) => discoveryApi.detail(id, signal),
  });
  const activity = result.data;
  const categories = useCategories();

  async function openDirections(url: string) {
    setMapFailed(false);
    try {
      await Linking.openURL(url);
    } catch {
      setMapFailed(true);
    }
  }

  if (result.isPending) return <Loading fill label={t("activity:loading")} />;
  if (result.isError) {
    return (
      <Screen>
        <Notice tone="error" message={t(errorKey(result.error, "errors:activity.loadFailed"))} />
        <Button label={t("common:retry")} disabled={result.isFetching} onPress={() => void result.refetch()} />
      </Screen>
    );
  }
  if (!activity) {
    return (
      <Screen>
        <AppText variant="title">{t("activity:notFound.title")}</AppText>
        <AppText variant="muted">{t("activity:notFound.body")}</AppText>
        <Button label={t("activity:bar.explore")} accessibilityRole="link" onPress={() => router.dismissTo("/explore")} />
      </Screen>
    );
  }
  const fee = formatPrice(activity.fee_minor_units, activity.currency);
  return (
    <Screen>
      <AppText variant="display">{activity.title}</AppText>
      {activity.description !== "" && <AppText>{activity.description}</AppText>}
      <Card>
        <AppText variant="label">{t("activity:facts.starts")}</AppText>
        <AppText variant="muted">{formatDateTime(activity.starts_at, locale)}</AppText>
        <AppText variant="label">{t("activity:facts.ends")}</AppText>
        <AppText variant="muted">{formatDateTime(activity.ends_at, locale)}</AppText>
        <AppText variant="muted">{t("activity:facts.playerLimit", { count: activity.max_players })}</AppText>
        <AppText variant="muted">{fee ?? t("activity:side.free")}</AppText>
      </Card>
      <Card>
        <AppText variant="heading">{activity.venue.name}</AppText>
        {activity.venue.address ? (
          <>
            <AppText variant="muted">{activity.venue.address}</AppText>
            <Row>
              {venueDirections(activity.venue).map(({ label, url }) => (
                <Button key={label} label={label} accessibilityRole="link" onPress={() => void openDirections(url)} />
              ))}
            </Row>
          </>
        ) : (
          // Non-members get the area's centre and no address (INV-20), so no directions either.
          <>
            {activity.venue.location_precision === "area" && (
              <AppText variant="muted">{t("activity:facts.approximate")}</AppText>
            )}
            <AppText variant="muted">{t("activity:facts.addressHidden")}</AppText>
          </>
        )}
        {mapFailed && <Notice tone="error" message={t("activity:facts.mapsFailed")} />}
      </Card>
      <ActivityRsvp
        activityId={activity.id}
        version={activity.version}
        startsAt={activity.starts_at}
        asksLevel={categories.data?.find(({ id: category }) => category === activity.category_id)?.asks_level ?? false}
      />
    </Screen>
  );
}
