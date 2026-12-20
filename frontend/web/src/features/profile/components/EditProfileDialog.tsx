import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useId, useRef, useState } from "react";
import Cropper, { type Area, type Point } from "react-easy-crop";
import "react-easy-crop/react-easy-crop.css";
import "./editor.css";
import { useForm } from "react-hook-form";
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
import { useAppTranslation, type TranslationKey } from "../../../lib/i18n";
import { profileEditSchema, type ProfileEditValues } from "../../../lib/schemas";
import { useChangeProfileImage, type ProfileImage } from "../../settings/api";
import { useSaveProfile, type ProfileView } from "../api";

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

function ImageEditor({ kind, current }: { kind: ProfileImage; current?: string | null }) {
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
    <fieldset className="grid min-w-0 gap-2 rounded-lg border border-border p-3" disabled={busy}>
      <legend className="px-1 text-sm font-semibold">{label}</legend>
      {avatar && selection ? (
        <>
          <div className="relative h-44 overflow-hidden rounded-lg bg-surface-muted sm:h-52">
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
          <label className="grid gap-1 text-sm">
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
              : "aspect-[3/1] max-h-24 w-full rounded-lg object-cover"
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
      <p id={`${id}-hint`} className="text-xs text-text-muted">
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
        <p role="alert" className="text-sm text-danger">
          {t(error ?? errorKey(change.error, "settings:images.saveFailed"))}
        </p>
      )}
      {change.isSuccess && (
        <p role="status" className="text-sm text-text-muted">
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
  const {
    register,
    handleSubmit,
    reset,
    formState: { isDirty, errors },
  } = useForm<ProfileEditValues>({
    resolver: zodResolver(profileEditSchema),
    defaultValues: { display_name: view.display_name, bio: view.bio ?? "" },
  });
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
      <form
        className="grid gap-3"
        onSubmit={handleSubmit((body) => {
          save.mutate(body, {
            onSuccess: (saved) => reset({ display_name: saved.display_name, bio: saved.bio ?? "" }),
          });
        })}
        noValidate
      >
        <fieldset className="grid min-w-0 gap-3" disabled={save.isPending}>
          <label className="grid gap-1 text-sm font-medium" htmlFor={`${id}-name`}>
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
          <label className="grid gap-1 text-sm font-medium" htmlFor={`${id}-bio`}>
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
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" size="sm" disabled={!isDirty} loading={save.isPending}>
              {t("profile:edit.save")}
            </Button>
            {save.isSuccess && !isDirty && (
              <p role="status" className="text-sm text-text-muted">
                {t("profile:edit.saved")}
              </p>
            )}
            {save.isError && (
              <p role="alert" className="text-sm text-danger">
                {t("profile:edit.failed")}
              </p>
            )}
          </div>
        </fieldset>
      </form>
      <ImageEditor kind="avatar" current={view.avatar_url} />
      <ImageEditor kind="banner" current={view.banner_url} />
    </DialogContent>
  );
}
