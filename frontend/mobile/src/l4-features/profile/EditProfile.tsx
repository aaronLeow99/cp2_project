import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";

import { AppText, Button } from "../../l1-controls";
import { FormTextField, Notice, Screen } from "../../l2-compositions";
import { errorKey } from "../../lib/errors";
import { useAppTranslation } from "../../lib/i18n";
import { profileEditSchema, type ProfileEditValues } from "../../lib/schemas";
import type { ProfileView } from "./api";
import { ImageEditor } from "./ImageEditor";
import { useSaveProfile } from "./use-profile";

/** Name, bio and the two pictures, after the web's EditProfileDialog; a full screen here (LAYOUT). */
export function EditProfile({ view }: { view: ProfileView }) {
  const { t } = useAppTranslation();
  const save = useSaveProfile(view.username);
  const { control, handleSubmit, reset, formState } = useForm<ProfileEditValues>({
    resolver: zodResolver(profileEditSchema),
    defaultValues: { display_name: view.display_name, bio: view.bio ?? "" },
  });
  const submit = handleSubmit((values) =>
    save.mutate(values, { onSuccess: (saved) => reset({ display_name: saved.display_name, bio: saved.bio ?? "" }) }),
  );
  return (
    <Screen edges={["left", "right", "bottom"]}>
      <AppText variant="muted">{t("profile:edit.intro")}</AppText>
      <FormTextField control={control} name="display_name" label={t("profile:edit.name")} autoComplete="name" editable={!save.isPending} />
      <FormTextField control={control} name="bio" label={t("profile:edit.bio")} multiline editable={!save.isPending} />
      <Notice tone="error" message={save.isError ? t(errorKey(save.error, "profile:edit.failed")) : ""} />
      <Notice message={save.isSuccess && !formState.isDirty ? t("profile:edit.saved") : ""} />
      <Button variant="primary" label={t("profile:edit.save")} disabled={!formState.isDirty} pending={save.isPending} onPress={() => void submit()} />
      <ImageEditor kind="avatar" name={view.display_name} username={view.username} current={view.avatar_url} />
      <ImageEditor kind="banner" name={view.display_name} username={view.username} current={view.banner_url} />
    </Screen>
  );
}
