import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useId, useRef, useState } from "react";
import Cropper, { type Area, type Point } from "react-easy-crop";
import "react-easy-crop/react-easy-crop.css";
import "./editor.css";
import { useController, useForm, useWatch } from "react-hook-form";
import { Avatar } from "../../../components/ui/avatar";
import { Button } from "../../../components/ui/button";
import {
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../../../components/ui/dialog";
import { FieldError } from "../../../components/ui/field-error";
import { Input, Textarea } from "../../../components/ui/input";
import { errorKey } from "../../../lib/errors";
import { hanLang } from "../../../lib/han";
import { useAppTranslation, type TranslationKey } from "../../../lib/i18n";
import { profileDetailsSchema, type ProfileDetailsValues } from "../../../lib/schemas";
import { useSession } from "../../auth/api";
import { useAllRegions } from "../../onboarding/api";
import { useChangeProfileImage, type ProfileImage } from "../../settings/api";
import { useSaveProfile, type ProfileView } from "../api";
import { LocationField } from "./LocationField";

async function isSupportedImage(file: File) {
  const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const png = [137, 80, 78, 71, 13, 10, 26, 10].every((byte, index) => bytes[index] === byte);
  const webp =
    String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" &&
    String.fromCharCode(...bytes.slice(8, 12)) === "WEBP";
  return jpeg || png || webp;
}

async function cropImage(src: string, area: Area) {
  const image = new Image();
  image.src = src;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = 400;
  canvas.height = 400;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas unavailable");
  context.drawImage(image, area.x, area.y, area.width, area.height, 0, 0, 400, 400);
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("Could not encode the crop"))),
      "image/webp",
      0.9,
    ),
  );
}

function ImageEditor({
  kind,
  current,
  onPreviewChange,
}: {
  kind: ProfileImage;
  current?: string | null;
  onPreviewChange?: (url: string | undefined) => void;
}) {
  const { t } = useAppTranslation();
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const change = useChangeProfileImage(kind);
  const avatar = kind === "avatar";
  const [selection, setSelection] = useState<{ file: File; url: string }>();
  const [crop, setCrop] = useState<Point>({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [area, setArea] = useState<Area>();
  const [encoding, setEncoding] = useState(false);
  const [error, setError] = useState<TranslationKey>();
  const busy = change.isPending || encoding;
  const preview = selection?.url;
  const label = t(avatar ? "settings:images.avatar" : "settings:images.banner");
  const limit = avatar ? 1 : 2;
  useEffect(() => {
    onPreviewChange?.(preview);
  }, [preview, onPreviewChange]);
  useEffect(() => {
    if (preview) return () => URL.revokeObjectURL(preview);
  }, [preview]);

  function clear() {
    setSelection(undefined);
    setArea(undefined);
    setError(undefined);
    if (input.current) input.current.value = "";
  }

  async function choose(file: File) {
    clearSelection();
    const invalid =
      file.size > limit * 1024 ** 2
        ? "settings:images.tooLarge"
        : (await isSupportedImage(file).catch(() => false))
          ? undefined
          : "settings:images.unsupported";
    if (input.current?.files?.[0] !== file) return;
    input.current.value = "";
    if (invalid) setError(invalid);
    else setSelection({ file, url: URL.createObjectURL(file) });
  }

  function clearSelection() {
    change.reset();
    setSelection(undefined);
    setCrop({ x: 0, y: 0 });
    setZoom(1);
    setArea(undefined);
    setError(undefined);
  }

  async function save() {
    if (!selection || (avatar && !area)) return;
    setError(undefined);
    setEncoding(true);
    try {
      const file = avatar && area ? await cropImage(selection.url, area) : selection.file;
      change.mutate(file, { onSuccess: clear });
    } catch {
      setError("profile:edit.cropFailed");
    } finally {
      setEncoding(false);
    }
  }

  return (
    <fieldset className="grid min-w-0 gap-2 rounded-md border border-border p-3" disabled={busy}>
      <legend className="px-1 text-label font-semibold">{label}</legend>
      {avatar && selection ? (
        <>
          <div className="relative h-44 overflow-hidden rounded-md bg-surface-muted sm:h-52">
            <Cropper
              key={selection.url}
              image={selection.url}
              crop={crop}
              zoom={zoom}
              aspect={1}
              objectFit="cover"
              cropShape="round"
              minZoom={1}
              maxZoom={3}
              zoomWithScroll={false}
              disableAutomaticStylesInjection
              cropperProps={{ role: "group", "aria-label": t("profile:edit.crop") }}
              onCropChange={setCrop}
              onZoomChange={setZoom}
              onCropComplete={(_, pixels) => setArea(pixels)}
              mediaProps={{
                onError: () => {
                  clear();
                  setError("settings:images.unsupported");
                },
              }}
            />
          </div>
          <label className="grid gap-1 text-body">
            {t("profile:edit.zoom")}
            <input
              type="range"
              min={1}
              max={3}
              step={0.05}
              value={zoom}
              onChange={(event) => setZoom(event.currentTarget.valueAsNumber)}
              className="w-full accent-text"
            />
          </label>
        </>
      ) : (preview ?? current) ? (
        <img
          src={preview ?? current ?? undefined}
          alt={label}
          className={
            avatar
              ? "size-14 rounded-full object-cover"
              : "aspect-[3/1] max-h-24 w-full rounded-md object-cover"
          }
        />
      ) : null}
      <input
        id={id}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        ref={input}
        hidden
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          if (file) void choose(file);
        }}
      />
      <p id={`${id}-hint`} className="text-small text-text-muted">
        {t("settings:images.hint", { limit })}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          aria-describedby={`${id}-hint`}
          onClick={() => input.current?.click()}
        >
          {t(avatar ? "settings:images.chooseAvatar" : "settings:images.chooseBanner")}
        </Button>
        {selection && (
          <Button
            type="button"
            size="sm"
            onClick={() => void save()}
            disabled={avatar && !area}
            loading={busy}
          >
            {t(avatar ? "settings:images.uploadAvatar" : "settings:images.uploadBanner")}
          </Button>
        )}
        {current && !selection && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => change.mutate(null, { onSuccess: clear })}
          >
            {t(avatar ? "settings:images.removeAvatar" : "settings:images.removeBanner")}
          </Button>
        )}
        {selection && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => {
              change.reset();
              clear();
            }}
          >
            {t("profile:edit.discardImage")}
          </Button>
        )}
      </div>
      {(error || change.isError) && (
        <p role="alert" className="text-body text-danger">
          {t(error ?? errorKey(change.error, "settings:images.saveFailed"))}
        </p>
      )}
      {change.isSuccess && (
        <p role="status" className="text-body text-text-muted">
          {t(change.data ? "settings:images.saved" : "settings:images.removed")}
        </p>
      )}
    </fieldset>
  );
}

export default function EditProfileDialog({
  view,
  account,
}: {
  view: ProfileView;
  account: string;
}) {
  const { t } = useAppTranslation();
  const id = useId();
  const save = useSaveProfile(account, view.username);
  // The public view has the name of the location; the own profile has its id.
  const savedLocation = useSession(false).data?.profile_location_id ?? "";
  const regions = useAllRegions();
  const [bannerPreview, setBannerPreview] = useState<string>();
  const [avatarPreview, setAvatarPreview] = useState<string>();
  const {
    register,
    handleSubmit,
    control,
    reset,
    formState: { isDirty, dirtyFields, errors },
  } = useForm<ProfileDetailsValues>({
    resolver: zodResolver(profileDetailsSchema),
    defaultValues: {
      display_name: view.display_name,
      bio: view.bio ?? "",
      profile_location_id: savedLocation,
    },
  });
  const location = useController({ control, name: "profile_location_id" }).field;
  const watchedName = useWatch({ control, name: "display_name" });
  const watchedBio = useWatch({ control, name: "bio" });
  const previewName = watchedName?.trim() || view.display_name;
  const previewBio = watchedBio?.trim() ?? "";
  const previewLocation = dirtyFields.profile_location_id
    ? regions.data?.find((region) => region.id === location.value)?.name
    : view.location_name;
  const previewBanner = bannerPreview ?? view.banner_url;
  const previewAvatar = avatarPreview ?? view.avatar_url;

  return (
    <DialogContent
      closeLabel={t("common:close")}
      cssScrollLock
      className="max-h-[calc(100dvh-2rem)] max-w-2xl overflow-y-auto data-[state=closed]:animate-fade-out data-[state=open]:animate-fade-in"
    >
      <DialogHeader>
        <DialogTitle>{t("profile:edit.title")}</DialogTitle>
        <DialogDescription>{t("profile:edit.intro")}</DialogDescription>
      </DialogHeader>
      {/* D-39 / LAYOUT.md order: banner, avatar, display name, bio, location, then preview. */}
      <ImageEditor kind="banner" current={view.banner_url} onPreviewChange={setBannerPreview} />
      <ImageEditor kind="avatar" current={view.avatar_url} onPreviewChange={setAvatarPreview} />
      <form
        className="grid gap-3"
        onSubmit={handleSubmit(({ profile_location_id, ...body }) => {
          save.mutate(
            // Only a location that was changed here, so an older one never comes back.
            dirtyFields.profile_location_id
              ? { ...body, profile_location_id: profile_location_id || null }
              : body,
            {
              onSuccess: (saved) =>
                reset({
                  display_name: saved.display_name,
                  bio: saved.bio ?? "",
                  profile_location_id: saved.profile_location_id ?? "",
                }),
            },
          );
        })}
        noValidate
      >
        <fieldset className="grid min-w-0 gap-3" disabled={save.isPending}>
          <label className="grid gap-1 text-label" htmlFor={`${id}-name`}>
            {t("profile:edit.name")}
            <Input
              id={`${id}-name`}
              autoComplete="name"
              aria-invalid={Boolean(errors.display_name)}
              aria-describedby={errors.display_name ? `${id}-name-error` : undefined}
              {...register("display_name")}
            />
            <FieldError id={`${id}-name-error`} message={errors.display_name?.message} />
          </label>
          <label className="grid gap-1 text-label" htmlFor={`${id}-bio`}>
            {t("profile:edit.bio")}
            <Textarea
              id={`${id}-bio`}
              rows={2}
              aria-invalid={Boolean(errors.bio)}
              aria-describedby={errors.bio ? `${id}-bio-error` : undefined}
              {...register("bio")}
            />
            <FieldError id={`${id}-bio-error`} message={errors.bio?.message} />
          </label>
          <LocationField id={`${id}-location`} savedName={view.location_name} {...location} />
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" size="sm" disabled={!isDirty} loading={save.isPending}>
              {t("profile:edit.save")}
            </Button>
            {save.isSuccess && !isDirty && (
              <p role="status" className="text-body text-text-muted">
                {t("profile:edit.saved")}
              </p>
            )}
            {save.isError && (
              <p role="alert" className="text-body text-danger">
                {t("profile:edit.failed")}
              </p>
            )}
          </div>
        </fieldset>
      </form>
      <section aria-labelledby={`${id}-preview`} className="grid min-w-0 gap-2">
        <h3 id={`${id}-preview`} className="text-label font-semibold">
          {t("profile:edit.preview")}
        </h3>
        <div className="min-w-0 overflow-hidden rounded-xl border border-border bg-surface">
          <div className="relative aspect-[3/1] max-h-32 w-full bg-linear-to-br from-surface-muted to-primary-soft">
            {previewBanner && (
              <img src={previewBanner} alt="" className="absolute inset-0 size-full object-cover" />
            )}
          </div>
          <div className="px-4 pb-4">
            <div className="relative mb-2 -mt-8 size-16 shrink-0 rounded-full bg-surface p-1">
              {previewAvatar ? (
                <img src={previewAvatar} alt="" className="size-full rounded-full object-cover" />
              ) : (
                <Avatar name={previewName} className="size-full text-h2" />
              )}
            </div>
            <p lang={hanLang(previewName)} className="line-clamp-2 text-h2 font-semibold">
              {previewName}
            </p>
            <p className="mt-0.5 break-words text-body text-text-muted">@{view.username}</p>
            {previewBio && (
              <p className="mt-2 max-w-prose break-words whitespace-pre-wrap text-body">
                {previewBio}
              </p>
            )}
            {previewLocation && (
              <p className="mt-2 break-words text-body text-text-muted">{previewLocation}</p>
            )}
          </div>
        </div>
      </section>
    </DialogContent>
  );
}
