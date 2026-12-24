// RSVP state and actions (A1.01 moves them onto the kit and i18n; A1.03 rebuilds them with the
// web's join, waitlist, offer and leave states).
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert } from "react-native";
import { formatDateTime } from "@gatherx/i18n/time";

import { errorKey } from "../../lib/errors";
import { useAppTranslation, useLocale } from "../../lib/i18n";
import { useNow } from "../../lib/use-now";
import { AppText, Button, Card, Loading, Row } from "../../l1-controls";
import { Notice } from "../../l2-compositions";
import { changeRsvp, joinActivity, listRsvps, type Rsvp } from "./api";

const statusKeys = {
  waitlisted: "activity:rsvp.status.waitlisted",
  offered: "activity:rsvp.status.offered",
  confirmed: "activity:rsvp.status.confirmed",
  cancelled: "activity:rsvp.status.cancelled",
  expired: "activity:rsvp.status.expired",
  withdrawn: "activity:rsvp.status.withdrawn",
} as const satisfies Record<Rsvp["status"], string>;

export function RsvpControls({ rsvp, join }: { rsvp?: Rsvp; join?: () => Promise<Rsvp> }) {
  const { t } = useAppTranslation();
  const locale = useLocale();
  const now = useNow();
  const cache = useQueryClient();
  const mutation = useMutation({
    mutationFn: (operation: () => Promise<Rsvp>) => operation(),
    onSettled: () => cache.invalidateQueries({ queryKey: ["my-rsvps"] }),
  });
  const active = rsvp && ["waitlisted", "offered", "confirmed"].includes(rsvp.status);

  function cancel(booking: Rsvp) {
    Alert.alert(t("activity:rsvp.confirm.title"), t("activity:rsvp.confirm.body"), [
      { text: t("activity:rsvp.confirm.keep"), style: "cancel" },
      {
        text: t("activity:rsvp.cancel"),
        style: "destructive",
        onPress: () => mutation.mutate(() => changeRsvp(booking, "cancel")),
      },
    ]);
  }

  return (
    <>
      {rsvp && <AppText variant="label">{t(statusKeys[rsvp.status])}</AppText>}
      {rsvp?.status === "offered" && rsvp.offer_expires_at && (
        <AppText variant="muted">
          {t("activity:bar.reservedUntil", { time: formatDateTime(rsvp.offer_expires_at, locale) })}
        </AppText>
      )}
      <Row>
        {join && (!rsvp || rsvp.status === "cancelled") && (
          <Button variant="primary" label={t("activity:bar.join")} disabled={mutation.isPending} onPress={() => mutation.mutate(join)} />
        )}
        {rsvp?.status === "offered" && (
          <Button
            variant="primary"
            label={t("activity:bar.accept")}
            disabled={mutation.isPending || !rsvp.offer_expires_at || Date.parse(rsvp.offer_expires_at) <= now}
            onPress={() => mutation.mutate(() => changeRsvp(rsvp, "accept"))}
          />
        )}
        {active && <Button label={t("activity:rsvp.cancel")} disabled={mutation.isPending} onPress={() => cancel(rsvp)} />}
      </Row>
      {mutation.isPending && <Notice message={t("activity:rsvp.saving")} />}
      {mutation.isError && <Notice tone="error" message={t(errorKey(mutation.error, "errors:rsvp.failed"))} />}
    </>
  );
}

/**
 * `asksLevel`: the category asks a joiner for their level. The App cannot ask it before U4, so it
 * shows one line instead of Join (ADR 0026 decision 6); the server still requires the level.
 * An offer is still accepted here: accepting asks nothing.
 */
export function ActivityRsvp({
  activityId,
  version,
  startsAt,
  asksLevel,
}: {
  activityId: string;
  version: number;
  startsAt: string;
  asksLevel: boolean;
}) {
  const { t } = useAppTranslation();
  const now = useNow();
  const query = useQuery({
    queryKey: ["my-rsvps", activityId],
    queryFn: ({ signal }) => listRsvps(undefined, activityId, signal),
    refetchInterval: (state) =>
      state.state.data?.items.some((item) => item.status === "offered" || item.status === "waitlisted") ? 15_000 : false,
  });
  const rsvp = query.data?.items[0];
  const open = Date.parse(startsAt) > now;
  return (
    <Card>
      <AppText variant="heading">{t("activity:rsvp.title")}</AppText>
      {query.isPending && <Loading label={t("activity:rsvp.loading")} />}
      {query.isError && (
        <>
          <Notice tone="error" message={t(errorKey(query.error, "errors:rsvp.failed"))} />
          <Button label={t("common:retry")} onPress={() => void query.refetch()} />
        </>
      )}
      {query.isSuccess && (
        <RsvpControls
          rsvp={rsvp}
          join={open && !asksLevel ? () => joinActivity(activityId, version, rsvp?.version ?? 0) : undefined}
        />
      )}
      {query.isSuccess && open && asksLevel && (!rsvp || rsvp.status === "cancelled") && (
        <AppText variant="muted">{t("activity:bar.levelOnWeb")}</AppText>
      )}
    </Card>
  );
}
