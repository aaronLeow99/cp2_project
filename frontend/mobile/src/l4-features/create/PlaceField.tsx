// One search for the place, after the web's PlaceField: the places this person can already use, in every
// area, and the areas; anything else typed is the name of a new place. It opens a sheet, so the results
// are never behind the keyboard.
import MapPin from "lucide-react-native/icons/map-pin";
import Plus from "lucide-react-native/icons/plus";
import { createElement, useState } from "react";
import { useWatch, type UseFormReturn } from "react-hook-form";
import { Pressable, View } from "react-native";

import { useTheme } from "../../l0-foundations";
import { AppText } from "../../l1-controls";
import { Notice, PickerField, SearchField, Sheet } from "../../l2-compositions";
import { errorKey, type TranslationKey } from "../../lib/errors";
import { useAppTranslation } from "../../lib/i18n";
import { CREATE_LIMITS, type ActivityFormValues } from "../../lib/schemas";
import { useDebounced } from "../../lib/use-debounced";
import type { Region } from "../onboarding/api";
import { useVenueSearch } from "./api";
import { nameNewPlace, pickArea, pickVenue, placeSuggestions, type Suggestion } from "./places";
import { placeLine } from "./publish";

type Props = {
  form: UseFormReturn<ActivityFormValues>;
  regions: Region[];
  /** Its places are offered first while no area is chosen. */
  homeArea?: string | null;
  locked: boolean;
};

export function PlaceField({ form, regions, homeArea, locked }: Props) {
  const { t } = useAppTranslation();
  const { colors, space } = useTheme();
  const [name, venueId, areaId, address] = useWatch({ control: form.control, name: ["venue", "venue_id", "area_id", "address"] });
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const venues = useVenueSearch(useDebounced(text.trim()), open);
  const suggestions = placeSuggestions(text, venues.data ?? [], regions, areaId, homeArea ?? "");
  const areaName = (id: string) => regions.find((region) => region.id === id)?.name ?? "";
  const message = form.formState.errors.venue?.message;

  function choose(item: Suggestion) {
    if (item.kind === "area") {
      // The box is free again for the place itself; the list now starts with this area's places.
      pickArea(form, item.area.id);
      setText("");
      return;
    }
    if (item.kind === "venue") pickVenue(form, item.venue);
    else nameNewPlace(form, item.name);
    setOpen(false);
  }

  return (
    <>
      <PickerField
        label={t("activity:create.place")}
        text={name.trim() || null}
        placeholder={t("activity:create.placeSearch")}
        open={open}
        disabled={locked}
        hint={venueId ? placeLine("", address, areaName(areaId)) : t("activity:create.placeHint")}
        error={message ? t(message as TranslationKey) : undefined}
        onPress={() => {
          setText(venueId ? "" : name);
          setOpen(true);
        }}
      />
      <Sheet
        visible={open}
        title={t("activity:create.place")}
        onClose={() => setOpen(false)}
        closeLabel={t("common:close")}
        header={
          <>
            <View style={{ flexDirection: "row" }}>
              <SearchField
                label={t("activity:create.placeSearch")}
                placeholder={t("activity:create.placeSearch")}
                clearLabel={t("app:search.clear")}
                value={text}
                onChange={setText}
                onClear={() => setText("")}
                maxLength={CREATE_LIMITS.venue}
                autoCapitalize="words"
                autoFocus
              />
            </View>
            {!venueId && areaId !== "" && (
              <AppText variant="muted" accessibilityLiveRegion="polite" style={{ color: colors.text }}>
                {`${t("activity:create.area")}: ${areaName(areaId)}`}
              </AppText>
            )}
          </>
        }
      >
        {/* As tall with one result as with five, so the box does not move while someone types. */}
        <View accessibilityLabel={t("activity:create.places")} style={{ minHeight: 280 }}>
          {venues.isError && <Notice tone="error" message={t(errorKey(venues.error, "activity:create.venuesFailed"))} />}
          {suggestions.length === 0 && !venues.isPending && <AppText variant="muted" style={{ paddingVertical: space.sm }}>{t("activity:create.placeHint")}</AppText>}
          {suggestions.map((item) => {
            if (item.kind === "venue")
              return <Result key={item.venue.id} title={item.venue.name} detail={placeLine("", item.venue.address, areaName(item.venue.area_id))} onPress={() => choose(item)} />;
            if (item.kind === "area") return <Result key={item.area.id} title={item.area.name} detail={t("activity:create.area")} onPress={() => choose(item)} />;
            return <Result key="new" isNew title={t("activity:create.newPlace", { name: item.name })} onPress={() => choose(item)} />;
          })}
        </View>
      </Sheet>
    </>
  );
}

function Result({ title, detail, isNew = false, onPress }: { title: string; detail?: string; isNew?: boolean; onPress: () => void }) {
  const { colors, radius, space } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 56,
        flexDirection: "row",
        alignItems: "center",
        gap: space.md,
        paddingHorizontal: space.sm,
        paddingVertical: space.sm,
        borderRadius: radius.sm,
        backgroundColor: pressed ? colors.surfaceMuted : "transparent",
      })}
    >
      {createElement(isNew ? Plus : MapPin, { size: 20, strokeWidth: 1.75, color: colors.textMuted })}
      <View style={{ flex: 1 }}>
        <AppText>{title}</AppText>
        {detail !== undefined && <AppText variant="muted">{detail}</AppText>}
      </View>
    </Pressable>
  );
}
