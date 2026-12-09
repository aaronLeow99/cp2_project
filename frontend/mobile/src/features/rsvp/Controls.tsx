import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Text, View } from "react-native";

import { Action, displayTime, styles } from "../discovery/view";
import { changeRsvp, joinActivity, listRsvps, type Rsvp } from "./api";

const labels: Record<Rsvp["status"], string> = {
  waitlisted: "On the waitlist", offered: "Seat offered", confirmed: "Confirmed",
  cancelled: "Cancelled", expired: "Offer expired", withdrawn: "Withdrawn",
};

export function RsvpControls({ rsvp, join }: { rsvp?: Rsvp; join?: () => Promise<Rsvp> }) {
  const cache = useQueryClient();
  const mutation = useMutation({
    mutationFn: (operation: () => Promise<Rsvp>) => operation(),
    onSettled: () => cache.invalidateQueries({ queryKey: ["my-rsvps"] }),
  });
  const active = rsvp && ["waitlisted", "offered", "confirmed"].includes(rsvp.status);

  function cancel(booking: Rsvp) {
    Alert.alert("Cancel RSVP?", "Your seat or waitlist place will be released.", [
      { text: "Keep RSVP", style: "cancel" },
      { text: "Cancel RSVP", style: "destructive", onPress: () => mutation.mutate(() => changeRsvp(booking, "cancel")) },
    ]);
  }

  return <>
    {rsvp && <Text style={styles.label}>{labels[rsvp.status]}</Text>}
    {rsvp?.status === "offered" && rsvp.offer_expires_at && <Text style={styles.text}>
      Accept by {displayTime(rsvp.offer_expires_at)}
    </Text>}
    <View style={styles.row}>
      {join && (!rsvp || rsvp.status === "cancelled") && <Action label="Join activity"
        disabled={mutation.isPending} onPress={() => mutation.mutate(join)} />}
      {rsvp?.status === "offered" && <Action label="Accept seat"
        disabled={mutation.isPending || !rsvp.offer_expires_at || Date.parse(rsvp.offer_expires_at) <= Date.now()}
        onPress={() => mutation.mutate(() => changeRsvp(rsvp, "accept"))} />}
      {active && <Action label="Cancel RSVP" disabled={mutation.isPending} onPress={() => cancel(rsvp)} />}
    </View>
    {mutation.isPending && <Text accessibilityLiveRegion="polite" style={styles.text}>Saving RSVP…</Text>}
    {mutation.isError && <Text accessibilityLiveRegion="polite" style={styles.error}>{mutation.error.message}</Text>}
  </>;
}

export function ActivityRsvp({ activityId, version, startsAt }: {
  activityId: string; version: number; startsAt: string;
}) {
  const query = useQuery({
    queryKey: ["my-rsvps", activityId],
    queryFn: ({ signal }) => listRsvps(undefined, activityId, signal),
    refetchInterval: (state) => state.state.data?.items.some(
      (item) => item.status === "offered" || item.status === "waitlisted",
    ) ? 15_000 : false,
  });
  const rsvp = query.data?.items[0];
  return <View style={styles.card}>
    <Text style={styles.title}>Your RSVP</Text>
    {query.isPending && <Text style={styles.text}>Loading RSVP…</Text>}
    {query.isError && <>
      <Text style={styles.error}>{query.error.message}</Text>
      <Action label="Retry" onPress={() => { void query.refetch(); }} />
    </>}
    {query.isSuccess && <RsvpControls rsvp={rsvp} join={Date.parse(startsAt) > Date.now()
      ? () => joinActivity(activityId, version, rsvp?.version ?? 0) : undefined} />}
  </View>;
}
