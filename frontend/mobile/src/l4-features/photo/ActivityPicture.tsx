// The picture at the top of an activity (ui-spec 7.2), after the web's ActivityPhoto.tsx: on a card, in its sheet and
// on its page.
import { Image, StyleSheet, View } from "react-native";
import { useReducedMotion } from "react-native-reanimated";

import { motion, useTheme } from "../../l0-foundations";
import { ActivityPlaceholder, StarDust } from "../../l3-components/ActivityStars";
import type { Activity } from "../../lib/models";
import { usePhoto } from "./use-photo";

type Props = {
  activity: Pick<Activity, "id" | "level" | "cover_url">;
  /** The category's, in the middle of the star pattern; `null` for none. */
  icon: string | null | undefined;
};

/**
 * The host's photo, or the star pattern drawn from the activity's id when there is none or it cannot be shown. A 16:9
 * box. The photo fades in over star dust. Decoration: the text beside it says what the activity is.
 */
export function ActivityPicture({ activity, icon }: Props) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const { photo, onBroken } = usePhoto(activity.cover_url);
  if (photo === null) return <ActivityPlaceholder seed={activity.id} level={activity.level} icon={icon} />;
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ width: "100%", aspectRatio: 16 / 9, backgroundColor: colors.sky, overflow: "hidden" }}
    >
      <StarDust seed={activity.id} level={activity.level} />
      {photo !== undefined && (
        <Image
          source={{ uri: photo }}
          // Decoded no larger than it is drawn: a list can have many.
          resizeMethod="resize"
          fadeDuration={reduced ? motion.reduced : motion.photo}
          onError={onBroken}
          style={StyleSheet.absoluteFill}
        />
      )}
    </View>
  );
}
