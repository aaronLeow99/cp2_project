// The activity's photo in the Edit form (ui-spec 7.2), after the web's PhotoPart.tsx: add, replace or remove it. It is
// saved at once and has nothing to do with the form's Save, so what the host has typed there stays.
import type { ReactNode } from "react";
import { Image, View } from "react-native";

import { useTheme } from "../../l0-foundations";
import { LEVELS } from "../../l0-foundations/level-visual";
import { AppText, Button, Card, Row } from "../../l1-controls";
import { Notice } from "../../l2-compositions";
import type { TranslationKey } from "../../lib/errors";
import { useAppTranslation } from "../../lib/i18n";
import type { Activity } from "../../lib/models";
import { ActivityPicture } from "./ActivityPicture";
import type { PhotoEditor } from "./use-photo-editor";

/** Of the original, in MB, as on the web. */
const LIMIT = 20;

/** A part that was cut and is still on the phone, as it will show. */
export const CutPicture = ({ uri }: { uri: string }) => (
  <Image accessible={false} source={{ uri }} resizeMethod="resize" style={{ width: "100%", aspectRatio: 16 / 9 }} />
);

type FrameProps = {
  level: Activity["level"];
  picture: ReactNode;
  hint: "activity:photo.hint" | "activity:create.photo.hint";
  failure: TranslationKey | null;
  /** The buttons. */
  children: ReactNode;
};

/** The card in the first step of Create and Edit: the picture as it will show, what it is for, and what went wrong. */
export function PhotoFrame({ level, picture, hint, failure, children }: FrameProps) {
  const { t } = useAppTranslation();
  const { colors, radius } = useTheme();
  return (
    <Card>
      <AppText variant="card" accessibilityRole="header">{t("activity:photo.title")}</AppText>
      <View style={{ borderRadius: radius.xs, overflow: "hidden", borderBottomWidth: 2, borderBottomColor: colors[LEVELS[level].gold] }}>{picture}</View>
      <AppText variant="muted">{t(hint, { limit: LIMIT })}</AppText>
      <Notice tone="error" message={failure ? t(failure) : ""} />
      <Row>{children}</Row>
    </Card>
  );
}

type Props = {
  activity: Activity;
  icon: string | undefined;
  photo: PhotoEditor;
  /** While the other details are being saved. */
  locked: boolean;
};

export function PhotoCard({ activity, icon, photo, locked }: Props) {
  const { t } = useAppTranslation();
  const { part, failure, choosing, saving, removing } = photo;
  const changing = saving || removing;
  return (
    <PhotoFrame
      level={activity.level}
      picture={part ? <CutPicture uri={part.uri} /> : <ActivityPicture activity={activity} icon={icon} />}
      hint="activity:photo.hint"
      failure={failure}
    >
      {part ? (
        <>
          <Button variant="outline" label={t("activity:photo.crop.save")} disabled={locked} pending={saving} onPress={photo.again} />
          {!saving && <Button variant="outline" label={t("activity:photo.crop.cancel")} onPress={photo.cancel} />}
        </>
      ) : (
        <>
          <Button
            variant="outline"
            label={t(activity.cover_url ? "activity:photo.replace" : "activity:photo.add")}
            disabled={locked || changing}
            pending={choosing}
            onPress={photo.choose}
          />
          {(activity.cover_url || removing) && (
            <Button variant="outline" label={t("activity:photo.remove")} disabled={locked || choosing} pending={removing} onPress={photo.remove} />
          )}
        </>
      )}
    </PhotoFrame>
  );
}
