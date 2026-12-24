import { formatTimeRange } from "@gatherx/i18n/time";
import { useMutation } from "@tanstack/react-query";
import { openURL } from "expo-linking";

import { AppText, Button } from "../../l1-controls";
import { Notice, Sheet } from "../../l2-compositions";
import { useAppTranslation, useLocale } from "../../lib/i18n";
import { apiUrl } from "../auth/session";
import { openActivity } from "../discovery/open-activity";
import { openedFrom } from "../rsvp/attribution";
import { activityLink } from "../share/links";
import { shareCalendarFile } from "./api";
import { googleCalendarLink, type CalendarEvent } from "./events";

/** One calendar entry: open the activity, or put a one-time copy in another calendar. */
export function EventSheet({ event, visible, onClose }: { event: CalendarEvent; visible: boolean; onClose: () => void }) {
  const { t } = useAppTranslation();
  const locale = useLocale();
  const file = useMutation({ mutationFn: () => shareCalendarFile(event.slug) });
  const google = useMutation({ mutationFn: () => openURL(googleCalendarLink(event, activityLink(apiUrl, event.slug))) });
  return (
    <Sheet visible={visible} title={event.title} onClose={onClose} closeLabel={t("common:close")}>
      <AppText>{formatTimeRange(event.start, event.end, locale)}</AppText>
      <AppText variant="muted">{t(`calendar:status.${event.status}`)}</AppText>
      <Button
        variant="primary"
        accessibilityRole="link"
        label={t("calendar:openActivity")}
        onPress={() => {
          onClose();
          openActivity(event.slug, openedFrom("other"));
        }}
      />
      <Button variant="outline" label={t("calendar:download")} pending={file.isPending} onPress={() => file.mutate()} />
      <Button variant="outline" accessibilityRole="link" label={t("calendar:google")} onPress={() => google.mutate()} />
      <Notice tone="error" message={file.isError ? t("calendar:downloadFailed") : google.isError ? t("errors:rsvp.failed") : ""} />
      <AppText variant="muted">{t("calendar:exportOnly")}</AppText>
    </Sheet>
  );
}
