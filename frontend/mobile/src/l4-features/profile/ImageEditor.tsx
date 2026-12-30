import { useMutation } from "@tanstack/react-query";
import { File } from "expo-file-system";
import { launchImageLibraryAsync } from "expo-image-picker";
import { Image, View } from "react-native";

import { useTheme } from "../../l0-foundations";
import { AppText, Avatar, Button, Card, Row } from "../../l1-controls";
import { Notice } from "../../l2-compositions";
import { AppError, errorKey } from "../../lib/errors";
import { useAppTranslation } from "../../lib/i18n";
import { IMAGE_RULES, imageProblem, type ProfileImage } from "./images";
import { useChangeImage, useProfileImage } from "./use-profile";

type Props = {
  kind: ProfileImage;
  name: string;
  username: string;
  current: string | null | undefined;
  /** The picture that is chosen and not uploaded yet; the page keeps it for its preview. */
  chosen: File | null;
  onChoose: (file: File | null) => void;
};

/**
 * Chooses, cuts and uploads one profile picture. Android's own picker and cropper do the first two,
 * so the app needs no permission for the photos. Nothing is sent until Upload is pressed.
 */
export function ImageEditor({ kind, name, username, current, chosen, onChoose }: Props) {
  const { t } = useAppTranslation();
  const { colors, radius } = useTheme();
  const saved = useProfileImage(current);
  const change = useChangeImage(kind, username);
  const avatar = kind === "avatar";
  const { aspect, limit, quality } = IMAGE_RULES[kind];

  const choose = useMutation({
    mutationFn: async () => {
      const result = await launchImageLibraryAsync({ mediaTypes: "images", allowsEditing: true, aspect: [...aspect], quality });
      if (result.canceled) return null;
      const file = new File(result.assets[0].uri);
      const problem = imageProblem(kind, await file.bytes());
      if (problem) throw new AppError(problem);
      return file;
    },
    onMutate: () => change.reset(),
    onSuccess: (file) => {
      if (file) onChoose(file);
    },
    onError: () => onChoose(null),
  });
  const busy = change.isPending;
  /** Forgets the choice and the cut copy the picker left in the app's cache. */
  const drop = () => {
    try {
      chosen?.delete();
    } catch {
      // Android clears the cache itself when it needs the room.
    }
    onChoose(null);
  };
  const send = (file: File | null) => change.mutate(file, { onSuccess: drop });
  const uri = chosen?.uri ?? saved;
  return (
    <Card>
      <AppText variant="card" accessibilityRole="header">{t(avatar ? "settings:images.avatar" : "settings:images.banner")}</AppText>
      {avatar ? (
        <Avatar name={name} uri={uri} size={96} />
      ) : (
        <View style={{ aspectRatio: 3, borderRadius: radius.md, overflow: "hidden", backgroundColor: colors.surfaceMuted }}>
          {uri && <Image accessible={false} source={{ uri }} resizeMode="cover" style={{ width: "100%", height: "100%" }} />}
        </View>
      )}
      <AppText variant="muted">{t("settings:images.hint", { limit })}</AppText>
      <Row>
        <Button variant="outline" label={t(avatar ? "settings:images.chooseAvatar" : "settings:images.chooseBanner")} disabled={busy} pending={choose.isPending} onPress={() => choose.mutate()} />
        {chosen && <Button variant="outline" label={t(avatar ? "settings:images.uploadAvatar" : "settings:images.uploadBanner")} pending={busy} onPress={() => send(chosen)} />}
        {chosen && (
          <Button
            variant="outline"
            label={t("profile:edit.discardImage")}
            disabled={busy}
            onPress={() => {
              change.reset();
              drop();
            }}
          />
        )}
        {current && !chosen && <Button variant="outline" label={t(avatar ? "settings:images.removeAvatar" : "settings:images.removeBanner")} pending={busy} onPress={() => send(null)} />}
      </Row>
      <Notice
        tone="error"
        message={choose.isError ? t(errorKey(choose.error, "settings:images.unsupported")) : change.isError ? t(errorKey(change.error, "settings:images.saveFailed")) : ""}
      />
      <Notice message={change.isSuccess ? t(change.data ? "settings:images.saved" : "settings:images.removed") : ""} />
    </Card>
  );
}
