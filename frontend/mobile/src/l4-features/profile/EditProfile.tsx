import { zodResolver } from "@hookform/resolvers/zod";
import type { File } from "expo-file-system";
import { useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";

import { AppText, Button } from "../../l1-controls";
import { FormTextField, Notice, Screen, Sheet } from "../../l2-compositions";
import { errorKey } from "../../lib/errors";
import { useAppTranslation } from "../../lib/i18n";
import { regionName } from "../discovery/browse-region";
import type { Profile } from "../onboarding/api";
import { useAllRegions } from "../onboarding/mobile";
import type { ProfileView } from "./api";
import { editSchema, profilePatch, type EditValues } from "./edit";
import { ImageEditor } from "./ImageEditor";
import type { ProfileImage } from "./images";
import { LocationField } from "./LocationField";
import { ProfileHeader } from "./ProfileHeader";
import { useProfileImage, useSaveProfile } from "./use-profile";

const valuesOf = ({ display_name, bio, profile_location_id }: Profile): EditValues => ({
  display_name,
  bio: bio ?? "",
  profile_location_id: profile_location_id ?? null,
});

/**
 * Banner, avatar, name, bio and location, in the profile's order, with a preview (ui-spec 11); a full
 * screen here (LAYOUT). A picture is sent by its own button, the rest by Save.
 */
export function EditProfile({ me, view }: { me: Profile; view: ProfileView }) {
  const { t } = useAppTranslation();
  const save = useSaveProfile(view.username);
  const [previewing, setPreviewing] = useState(false);
  /** Pictures that are chosen and not uploaded yet. */
  const [chosen, setChosen] = useState<Partial<Record<ProfileImage, File | null>>>({});
  const saved = { avatar: useProfileImage(view.avatar_url), banner: useProfileImage(view.banner_url) };
  // Read here, not only when saving: the form keeps track of what a render has read.
  const { control, handleSubmit, reset, formState: { dirtyFields, isDirty } } = useForm<EditValues>({ resolver: zodResolver(editSchema), defaultValues: valuesOf(me) });
  const values = useWatch({ control });
  const regions = useAllRegions(true);
  const location = values.profile_location_id ?? null;
  const known = regions.data?.find(({ id }) => id === location);
  // The profile shows the region's own name; the field also names its state.
  const named = location === null ? null : regionName(location, regions.data ?? []);
  const fieldName = named?.kind === "region" ? named.full : (known?.name ?? null);
  const locationName = location === null ? null : (known?.name ?? (location === me.profile_location_id ? view.location_name : null) ?? null);

  const submit = handleSubmit((next) =>
    save.mutate({ patch: profilePatch(next, dirtyFields), locationName }, { onSuccess: (answer) => reset(valuesOf(answer)) }),
  );
  const picture = (kind: ProfileImage) => (
    <ImageEditor
      kind={kind}
      name={view.display_name}
      username={view.username}
      current={view[`${kind}_url`]}
      chosen={chosen[kind] ?? null}
      onChoose={(file) => setChosen((now) => ({ ...now, [kind]: file }))}
    />
  );
  return (
    <Screen edges={["left", "right", "bottom"]}>
      {picture("banner")}
      {picture("avatar")}
      <FormTextField control={control} name="display_name" label={t("profile:edit.name")} autoComplete="name" editable={!save.isPending} />
      <FormTextField control={control} name="bio" label={t("profile:edit.bio")} multiline editable={!save.isPending} />
      <Controller
        control={control}
        name="profile_location_id"
        render={({ field }) => <LocationField value={field.value} name={fieldName} disabled={save.isPending} onChange={field.onChange} />}
      />
      <Notice tone="error" message={save.isError ? t(errorKey(save.error, "profile:edit.failed")) : ""} />
      <Notice message={save.isSuccess && !isDirty ? t("profile:edit.saved") : ""} />
      <Button variant="outline" label={t("profile:edit.preview")} onPress={() => setPreviewing(true)} />
      <Button variant="primary" label={t("profile:edit.save")} disabled={!isDirty} pending={save.isPending} onPress={() => void submit()} />
      <Sheet visible={previewing} title={t("profile:edit.preview")} onClose={() => setPreviewing(false)} closeLabel={t("common:close")}>
        {(isDirty || chosen.avatar || chosen.banner) && <AppText variant="muted">{t("app:profile.previewNote")}</AppText>}
        <ProfileHeader
          view={{ ...view, display_name: values.display_name?.trim() || view.display_name, bio: values.bio?.trim() || null, location_name: locationName }}
          avatar={chosen.avatar?.uri ?? saved.avatar}
          banner={chosen.banner?.uri ?? saved.banner}
        />
      </Sheet>
    </Screen>
  );
}
