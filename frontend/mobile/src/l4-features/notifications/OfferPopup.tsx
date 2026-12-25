import { formatDateTime } from "@gatherx/i18n/time";
import { useQueryClient } from "@tanstack/react-query";
import { usePathname } from "expo-router";
import { useState } from "react";
import { View } from "react-native";

import { useTheme } from "../../l0-foundations";
import { AppText, Button, Row } from "../../l1-controls";
import { Notice, Sheet } from "../../l2-compositions";
import type { TranslationKey } from "../../lib/errors";
import { useAppTranslation, useLocale } from "../../lib/i18n";
import { notify } from "../../lib/toast-store";
import { useNow } from "../../lib/use-now";
import { useActivitySheet } from "../discovery/activity-sheet";
import { useActivity, useUpcomingRsvps } from "../discovery/mobile";
import { openActivity } from "../discovery/open-activity";
import { useRealtime } from "../realtime/mobile";
import type { PersonalRsvp } from "../rsvp/api";
import { openedFrom } from "../rsvp/attribution";
import { AcceptOffer } from "./AcceptOffer";
import { activityOnScreen, offerKey, openOffers } from "./inbox";

/**
 * The sheet for an open waitlist offer, over any screen but the activity's own, whose bar already has
 * the offer. "Not now" closes it until the app restarts or a new offer comes; the server is not told.
 */
export function OfferPopup() {
  const { t } = useAppTranslation();
  const locale = useLocale();
  const { colors, radius, space } = useTheme();
  const client = useQueryClient();
  const now = useNow();
  const rsvps = useUpcomingRsvps(100);
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  /** A failed accept, kept in the sheet: a message over the app would be hidden behind it. */
  const [failure, setFailure] = useState<TranslationKey | null>(null);
  useRealtime(({ type }) => {
    if (type === "notification.created" || type === "resumed") void client.invalidateQueries({ queryKey: ["rsvps"] });
  });

  const live = openOffers(rsvps.data ?? [], now, closed);
  // The activity's screen may have been opened by its public slug, so its id is looked up (the same
  // query as the screen's own). Until that answers, nothing shows.
  const reference = activityOnScreen(usePathname());
  const activity = useActivity(reference ?? "", live.length > 0 && reference !== null);
  const current = activity.data?.id ?? reference;
  // One sheet at a time: the offer waits until the activity's sheet is closed.
  const covered = useActivitySheet((state) => state.open);
  const offers = covered || (reference !== null && activity.isPending) ? [] : live.filter((rsvp) => rsvp.activity_id !== current);
  const visible = offers.length > 0 || failure !== null;

  // What was last shown stays drawn while the sheet leaves.
  const [last, setLast] = useState<PersonalRsvp[]>([]);
  if (visible && offers.map(offerKey).join() !== last.map(offerKey).join()) setLast(offers);
  const shown = visible ? offers : last;

  function close() {
    setClosed(new Set([...closed, ...offers.map(offerKey)]));
    setFailure(null);
  }

  return (
    <Sheet
      visible={visible}
      title={t(shown.length > 1 ? "notifications:popup.titleMany" : shown.length === 1 ? "notifications:popup.title" : "notifications:title")}
      closeLabel={t(shown.length > 0 ? "notifications:popup.close" : "common:close")}
      onClose={close}
    >
      {shown.length > 0 && <AppText variant="muted">{t("notifications:popup.body")}</AppText>}
      <Notice tone="error" message={failure ? t(failure) : ""} />
      {shown.map((rsvp) => (
        <View key={offerKey(rsvp)} style={{ gap: space.sm, padding: space.md, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border }}>
          <AppText variant="card">{rsvp.activity_title}</AppText>
          <AppText variant="muted">{t("notifications:when", { time: formatDateTime(rsvp.activity_starts_at, locale) })}</AppText>
          {rsvp.offer_expires_at && (
            <AppText variant="muted">{t("notifications:offer.until", { time: formatDateTime(rsvp.offer_expires_at, locale) })}</AppText>
          )}
          <Row>
            <AcceptOffer
              activityId={rsvp.activity_id}
              rsvpId={rsvp.id}
              version={rsvp.version}
              onAnswer={(result) => {
                setFailure(result);
                if (result === null) notify("success", t("notifications:offer.accepted"));
              }}
            />
            <Button
              variant="outline"
              accessibilityRole="link"
              label={t("notifications:offer.view")}
              onPress={() => {
                close();
                openActivity(rsvp.activity_id, openedFrom("other"));
              }}
            />
          </Row>
        </View>
      ))}
    </Sheet>
  );
}
