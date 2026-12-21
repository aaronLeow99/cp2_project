// The Explore tab (A1.01 moves the first app's list onto the kit and i18n; A1.03 rebuilds it
// with the web's filters, which replace the coordinate filter and its explore:legacy keys).
import { useInfiniteQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { FlatList, View } from "react-native";
import { formatDateTime } from "@gatherx/i18n/time";

import { VerifyEmailBanner } from "../../../features/auth/VerifyEmailBanner";
import { discoveryFilters, type FilterForm } from "../../../features/discovery/filters";
import { discoveryApi } from "../../../features/discovery/mobile";
import { errorKey, type TranslationKey } from "../../../lib/errors";
import { useAppTranslation, useLocale } from "../../../lib/i18n";
import { useTheme } from "../../../theme";
import { AppText, Button, Card, Loading, Notice, Row, TextField } from "../../../ui";

const initialForm: FilterForm = { hours: null, radiusKm: null, latitude: "", longitude: "" };
const times = [
  [null, "explore:when.any"],
  [24, "explore:legacy.next24"],
  [168, "explore:when.week"],
] as const;
const radii = [null, 5, 10, 25] as const;

export default function ExploreScreen() {
  const { t } = useAppTranslation();
  const locale = useLocale();
  const { colors, space } = useTheme();
  const [form, setForm] = useState(initialForm);
  const [filters, setFilters] = useState(() => discoveryFilters(initialForm));
  const [formError, setFormError] = useState<TranslationKey | null>(null);
  const [showFilters, setShowFilters] = useState(false);
  const results = useInfiniteQuery({
    queryKey: ["activities", filters],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam, signal }) => discoveryApi.search(filters, pageParam, signal),
    getNextPageParam: (page) => page.next_cursor ?? undefined,
  });

  function applyFilters() {
    try {
      setFilters(discoveryFilters(form));
      setFormError(null);
      setShowFilters(false);
    } catch (error) {
      setFormError(errorKey(error, "explore:legacy.invalid"));
    }
  }

  function clearFilters() {
    setForm(initialForm);
    setFilters(discoveryFilters(initialForm));
    setFormError(null);
    setShowFilters(false);
  }

  return (
    <FlatList
      style={{ backgroundColor: colors.bg }}
      contentContainerStyle={{ padding: space.xl, gap: space.md }}
      keyboardShouldPersistTaps="handled"
      data={results.data?.pages.flatMap((page) => page.items) ?? []}
      keyExtractor={(item) => item.id}
      refreshing={results.isRefetching}
      onRefresh={() => void results.refetch()}
      ListHeaderComponent={
        <View style={{ gap: space.md }}>
          <VerifyEmailBanner />
          <AppText variant="display">{t("explore:upcoming")}</AppText>
          <Row>
            <Button
              label={t(showFilters ? "explore:legacy.hideFilters" : "explore:filters.open")}
              selected={showFilters}
              onPress={() => setShowFilters(!showFilters)}
            />
            {Object.keys(filters).length > 0 && <Button label={t("explore:clear")} onPress={clearFilters} />}
          </Row>
          {showFilters && (
            <Card>
              <AppText variant="label">{t("explore:when.label")}</AppText>
              <Row>
                {times.map(([hours, key]) => (
                  <Button key={key} label={t(key)} selected={form.hours === hours} onPress={() => setForm({ ...form, hours })} />
                ))}
              </Row>
              <AppText variant="label">{t("explore:legacy.distance")}</AppText>
              <Row>
                {radii.map((radiusKm) => (
                  <Button
                    key={String(radiusKm)}
                    label={radiusKm === null ? t("explore:legacy.anyDistance") : t("explore:legacy.km", { count: radiusKm })}
                    selected={form.radiusKm === radiusKm}
                    onPress={() => setForm({ ...form, radiusKm })}
                  />
                ))}
              </Row>
              {form.radiusKm !== null && (
                <>
                  <AppText variant="muted">{t("explore:legacy.hint")}</AppText>
                  <Row>
                    <TextField
                      label={t("explore:legacy.latitude")}
                      keyboardType="numbers-and-punctuation"
                      maxLength={16}
                      value={form.latitude}
                      onChangeText={(latitude) => setForm({ ...form, latitude })}
                    />
                    <TextField
                      label={t("explore:legacy.longitude")}
                      keyboardType="numbers-and-punctuation"
                      maxLength={16}
                      value={form.longitude}
                      onChangeText={(longitude) => setForm({ ...form, longitude })}
                    />
                  </Row>
                </>
              )}
              {formError && <Notice tone="error" message={t(formError)} />}
              <Button variant="primary" label={t("explore:filters.apply")} onPress={applyFilters} />
            </Card>
          )}
        </View>
      }
      ListEmptyComponent={
        results.isPending ? (
          <Loading label={t("explore:loading")} />
        ) : !results.isError ? (
          <AppText variant="muted">{t("explore:empty")}</AppText>
        ) : null
      }
      renderItem={({ item }) => (
        <Card onPress={() => router.push({ pathname: "/activities/[id]", params: { id: item.id } })}>
          <AppText variant="heading">{item.title}</AppText>
          <AppText variant="muted">{formatDateTime(item.starts_at, locale)}</AppText>
          <AppText variant="muted">{item.venue.name}</AppText>
        </Card>
      )}
      ListFooterComponent={
        <View style={{ gap: space.md }}>
          {results.isError && <Notice tone="error" message={t(errorKey(results.error, "errors:home.listFailed"))} />}
          {results.hasNextPage && (
            <Button
              label={t(results.isFetchingNextPage ? "common:loadingMore" : "common:loadMore")}
              disabled={results.isFetching}
              onPress={() => void results.fetchNextPage()}
            />
          )}
          {results.isError && !results.isFetchNextPageError && (
            <Button label={t("common:retry")} disabled={results.isFetching} onPress={() => void results.refetch()} />
          )}
        </View>
      }
    />
  );
}
