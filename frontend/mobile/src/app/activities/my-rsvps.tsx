import { useInfiniteQuery } from "@tanstack/react-query";
import { Link } from "expo-router";
import { ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { Action, displayTime, styles } from "../../features/discovery/view";
import { listRsvps } from "../../features/rsvp/api";
import { RsvpControls } from "../../features/rsvp/Controls";

export default function MyRsvps() {
  const result = useInfiniteQuery({
    queryKey: ["my-rsvps"],
    queryFn: ({ pageParam, signal }) => listRsvps(pageParam, undefined, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    refetchInterval: 15_000,
  });
  const items = result.data?.pages.flatMap((page) => page.items) ?? [];
  return <SafeAreaView style={styles.shell} edges={["left", "right", "bottom"]}>
    <ScrollView contentContainerStyle={styles.content}>
      {result.isPending && <Text style={styles.text}>Loading RSVPs…</Text>}
      {result.isError && <>
        <Text accessibilityLiveRegion="polite" style={styles.error}>{result.error.message}</Text>
        <Action label="Retry" onPress={() => { void result.refetch(); }} />
      </>}
      {result.isSuccess && items.length === 0 && <Text style={styles.text}>You have no RSVPs yet.</Text>}
      {items.map((item) => <View key={item.id} style={styles.card}>
        <Link href={{ pathname: "/activities/[id]", params: { id: item.activity_id } }} style={styles.title}>
          {item.activity_title}
        </Link>
        <Text style={styles.text}>{displayTime(item.activity_starts_at)}</Text>
        <RsvpControls rsvp={item} />
      </View>)}
      {result.hasNextPage && <Action label="Load more" disabled={result.isFetching}
        onPress={() => { void result.fetchNextPage(); }} />}
    </ScrollView>
  </SafeAreaView>;
}
