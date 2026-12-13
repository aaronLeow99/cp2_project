import { useInfiniteQuery } from "@tanstack/react-query";
import { Link } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, FlatList, Pressable, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { discoveryFilters, type FilterForm } from "../../features/discovery/filters";
import { discoveryApi } from "../../features/discovery/mobile";
import { Action, displayTime, styles } from "../../features/discovery/view";

const initialForm: FilterForm = { hours: null, radiusKm: null, latitude: "", longitude: "" };
const times = [[null, "Any time"], [24, "Next 24 hours"], [168, "Next 7 days"]] as const;
const radii = [[null, "Any distance"], [5, "5 km"], [10, "10 km"], [25, "25 km"]] as const;

export default function DiscoverActivities() {
  const [form, setForm] = useState(initialForm);
  const [filters, setFilters] = useState(() => discoveryFilters(initialForm));
  const [formError, setFormError] = useState("");
  const [showFilters, setShowFilters] = useState(false);
  const results = useInfiniteQuery({
    queryKey: ["activities", filters],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam, signal }) => discoveryApi.search(filters, pageParam, signal),
    getNextPageParam: (page) => page.next_cursor ?? undefined,
  });

  function applyFilters() {
    try {
      const next = discoveryFilters(form);
      setFilters(next);
      setFormError("");
      setShowFilters(false);
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "Check your filters.");
    }
  }

  function clearFilters() {
    setForm(initialForm);
    setFilters(discoveryFilters(initialForm));
    setFormError("");
    setShowFilters(false);
  }

  return <SafeAreaView style={styles.shell} edges={["left", "right", "bottom"]}>
    <FlatList contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled"
      data={results.data?.pages.flatMap((page) => page.items) ?? []}
      keyExtractor={(item) => item.id}
      refreshing={results.isRefetching}
      onRefresh={() => { void results.refetch(); }}
      ListHeaderComponent={<View style={styles.contentHeader}>
        <Text style={styles.heading} accessibilityRole="header">Upcoming activities</Text>
        <View style={styles.row}>
          <Action label={showFilters ? "Hide filters" : "Filters"} onPress={() => setShowFilters(!showFilters)} />
          {Object.keys(filters).length > 0 && <Action label="Clear filters" onPress={clearFilters} />}
          <Link href="/" dismissTo style={styles.account}>Account</Link>
          <Link href="/activities/my-rsvps" style={styles.account}>My RSVPs</Link>
        </View>
        {showFilters && <View style={styles.card}>
          <Text style={styles.label}>When</Text>
          <View style={styles.row}>{times.map(([hours, label]) => <Action key={label} label={label}
            selected={form.hours === hours} onPress={() => setForm({ ...form, hours })} />)}</View>
          <Text style={styles.label}>Distance from a reference point</Text>
          <View style={styles.row}>{radii.map(([radiusKm, label]) => <Action key={label} label={label}
            selected={form.radiusKm === radiusKm} onPress={() => setForm({ ...form, radiusKm })} />)}</View>
          {form.radiusKm !== null && <>
            <Text style={styles.text}>Enter coordinates for a public landmark.</Text>
            <View style={styles.row}>
              <TextInput accessibilityLabel="Latitude" placeholder="Latitude" style={styles.input} maxLength={16}
                value={form.latitude} onChangeText={(latitude) => setForm({ ...form, latitude })} />
              <TextInput accessibilityLabel="Longitude" placeholder="Longitude" style={styles.input} maxLength={16}
                value={form.longitude} onChangeText={(longitude) => setForm({ ...form, longitude })} />
            </View>
          </>}
          {formError !== "" && <Text accessibilityLiveRegion="polite" style={styles.error}>{formError}</Text>}
          <Action label="Apply filters" onPress={applyFilters} />
        </View>}
      </View>}
      ListEmptyComponent={results.isPending ? <ActivityIndicator accessibilityLabel="Loading activities" />
        : !results.isError ? <Text style={styles.text}>No upcoming activities match these filters.</Text> : null}
      renderItem={({ item }) => <Link href={{ pathname: "/activities/[id]", params: { id: item.id } }} asChild>
        <Pressable accessibilityRole="link" style={styles.card}>
          <Text style={styles.title}>{item.title}</Text>
          <Text style={styles.text}>{displayTime(item.starts_at)}</Text>
          <Text style={styles.text}>{item.venue.name}</Text>
        </Pressable>
      </Link>}
      ListFooterComponent={<View style={styles.contentHeader}>
        {results.isError && <Text accessibilityLiveRegion="polite" style={styles.error}>{results.error.message}</Text>}
        {results.hasNextPage && <Action label={results.isFetchingNextPage ? "Loading more…" : "Load more"}
          disabled={results.isFetching} onPress={() => { void results.fetchNextPage(); }} />}
        {results.isError && !results.isFetchNextPageError && <Action label="Try again" disabled={results.isFetching}
          onPress={() => { void results.refetch(); }} />}
      </View>}
    />
  </SafeAreaView>;
}
