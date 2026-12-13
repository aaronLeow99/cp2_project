import { useQuery } from "@tanstack/react-query";
import { Link, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Linking, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { formatActivityFee } from "../../features/discovery/fee";
import { venueDirections } from "../../features/discovery/filters";
import { discoveryApi } from "../../features/discovery/mobile";
import { Action, displayTime, styles } from "../../features/discovery/view";
import { ActivityRsvp } from "../../features/rsvp/Controls";

export default function ActivityDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [mapError, setMapError] = useState("");
  const result = useQuery({
    queryKey: ["activity", id],
    queryFn: ({ signal }) => discoveryApi.detail(id, signal),
  });
  const activity = result.data;

  async function openDirections(url: string) {
    setMapError("");
    try {
      await Linking.openURL(url);
    } catch {
      setMapError("Could not open directions. Try the other provider.");
    }
  }

  return <SafeAreaView style={styles.shell} edges={["left", "right", "bottom"]}>
    <ScrollView contentContainerStyle={styles.content}>
      {result.isPending && <ActivityIndicator accessibilityLabel="Loading activity" />}
      {result.isError && <>
        <Text accessibilityLiveRegion="polite" style={styles.error}>{result.error.message}</Text>
        <Action label="Try again" disabled={result.isFetching} onPress={() => { void result.refetch(); }} />
      </>}
      {result.isSuccess && !activity && <>
        <Text style={styles.heading} accessibilityRole="header">Activity unavailable</Text>
        <Link href="/activities" dismissTo style={styles.account}>Back to activities</Link>
      </>}
      {result.isSuccess && activity && <>
        <Text accessibilityRole="header" style={styles.heading}>{activity.title}</Text>
        {activity.description !== "" && <Text style={styles.text}>{activity.description}</Text>}
        <View style={styles.card}>
          <Text style={styles.label}>Starts</Text>
          <Text style={styles.text}>{displayTime(activity.starts_at)}</Text>
          <Text style={styles.label}>Ends</Text>
          <Text style={styles.text}>{displayTime(activity.ends_at)}</Text>
          <Text style={styles.text}>Player limit: {activity.max_players}</Text>
          <Text style={styles.text}>{formatActivityFee(activity.fee_minor_units, activity.currency)}</Text>
        </View>
        <View style={styles.card}>
          <Text style={styles.title}>{activity.venue.name}</Text>
          <Text style={styles.text}>{activity.venue.address}</Text>
          <View style={styles.row}>{venueDirections(activity.venue).map(({ label, url }) =>
            <Action key={label} label={label} onPress={() => { void openDirections(url); }} />)}</View>
          {mapError !== "" && <Text accessibilityLiveRegion="polite" style={styles.error}>{mapError}</Text>}
        </View>
        <ActivityRsvp activityId={activity.id} version={activity.version} startsAt={activity.starts_at} />
      </>}
    </ScrollView>
  </SafeAreaView>;
}
