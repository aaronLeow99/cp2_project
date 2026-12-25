// The place's name is already saved in this area with another address (after the web's AddressConflict).
// The host sees that address and decides: use it, or give the new place another name. Until then
// nothing is sent.
import { View } from "react-native";

import { useTheme } from "../../l0-foundations";
import { AppText, Button } from "../../l1-controls";
import { useAppTranslation } from "../../lib/i18n";
import type { SavedVenue } from "./publish";

export function AddressConflict({ venue, onUse, onRename }: { venue: SavedVenue; onUse: () => void; onRename: () => void }) {
  const { t } = useAppTranslation();
  const { fonts, space } = useTheme();
  return (
    <View style={{ gap: space.sm }}>
      <View accessible accessibilityLiveRegion="assertive" style={{ gap: space.xs, paddingBottom: space.xs }}>
        <AppText>{t("activity:create.addressConflict", { name: venue.name })}</AppText>
        <AppText style={{ fontFamily: fonts.semibold }}>{venue.address}</AppText>
        <AppText>{t("activity:create.addressConflictChoice")}</AppText>
      </View>
      <Button variant="primary" label={t("activity:create.useSavedAddress")} onPress={onUse} />
      <Button variant="outline" label={t("activity:create.renamePlace")} onPress={onRename} />
    </View>
  );
}
