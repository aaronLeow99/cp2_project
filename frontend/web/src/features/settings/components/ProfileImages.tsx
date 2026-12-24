import { ImageIcon } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { Waiting } from "../../../components/common/Waiting";
import { Button } from "../../../components/ui/button";
import { Skeleton } from "../../../components/ui/skeleton";
import { cn } from "../../../lib/cn";
import { errorKey } from "../../../lib/errors";
import { useAppTranslation } from "../../../lib/i18n";
import { useSession } from "../../auth/api";
import { useChangeProfileImage, useProfileImages, type ProfileImage } from "../api";

const MIB = 1024 * 1024;
const limits = { avatar: 1, banner: 2 } as const;

function ImageField({ kind, current }: { kind: ProfileImage; current: string | null }) {
  const { t } = useAppTranslation();
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const change = useChangeProfileImage(kind);
  const [file, setFile] = useState<{ value: File; url: string } | null>(null);
  const [oversized, setOversized] = useState(false);
  const preview = file?.url;
  useEffect(() => {
    if (preview) return () => URL.revokeObjectURL(preview);
  }, [preview]);

  const label = t(kind === "avatar" ? "settings:images.avatar" : "settings:images.banner");
  const src = preview ?? current;
  const limit = limits[kind];

  function save(value: File | null) {
    change.mutate(value, {
      onSuccess: () => {
        setFile(null);
        setOversized(false);
        if (input.current) input.current.value = "";
      },
    });
  }

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <label htmlFor={inputId} className="text-label font-semibold">
        {label}
      </label>
      <div
        className={cn(
          "grid shrink-0 place-items-center overflow-hidden border border-border bg-surface-muted",
          kind === "avatar" ? "size-24 rounded-full" : "aspect-[3/1] w-full rounded-md",
        )}
      >
        {src ? (
          <img alt={label} src={src} className="size-full object-cover" />
        ) : (
          <ImageIcon className="size-5 text-text-muted" aria-hidden="true" />
        )}
      </div>
      <input
        id={inputId}
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        disabled={change.isPending}
        hidden
        onChange={(event) => {
          change.reset();
          const selected = event.currentTarget.files?.[0];
          const tooLarge = Boolean(selected && selected.size > limit * MIB);
          setOversized(tooLarge);
          if (tooLarge) event.currentTarget.value = "";
          setFile(
            selected && !tooLarge ? { value: selected, url: URL.createObjectURL(selected) } : null,
          );
        }}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          aria-describedby={`${inputId}-hint`}
          disabled={change.isPending}
          onClick={() => input.current?.click()}
        >
          {t(kind === "avatar" ? "settings:images.chooseAvatar" : "settings:images.chooseBanner")}
        </Button>
        {file && (
          <span className="min-w-0 break-all text-body text-text-muted">{file.value.name}</span>
        )}
      </div>
      <p id={`${inputId}-hint`} className="text-body text-text-muted">
        {t("settings:images.hint", { limit })}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          loading={change.isPending && Boolean(change.variables)}
          disabled={!file || change.isPending}
          onClick={() => file && save(file.value)}
        >
          {t(kind === "avatar" ? "settings:images.uploadAvatar" : "settings:images.uploadBanner")}
        </Button>
        {current && (
          <Button
            type="button"
            variant="ghost"
            loading={change.isPending && change.variables === null}
            disabled={change.isPending}
            onClick={() => save(null)}
          >
            {t(kind === "avatar" ? "settings:images.removeAvatar" : "settings:images.removeBanner")}
          </Button>
        )}
      </div>
      {(oversized || change.isError) && (
        <p role="alert" className="text-body text-danger">
          {t(
            oversized
              ? "settings:images.tooLarge"
              : errorKey(change.error, "settings:images.saveFailed"),
          )}
        </p>
      )}
      <p role="status" className="text-body text-text-muted empty:sr-only">
        {change.isSuccess
          ? t(change.data ? "settings:images.saved" : "settings:images.removed")
          : ""}
      </p>
    </div>
  );
}

export function ProfileImages() {
  const { t } = useAppTranslation();
  const account = useSession().data?.id;
  const images = useProfileImages();
  return (
    <div className="flex flex-col gap-4 rounded-md border border-border p-4">
      <h3 className="text-label font-semibold">{t("settings:images.title")}</h3>
      {images.isPending && (
        <Waiting onRetry={() => void images.refetch()}>
          <Skeleton className="h-24" />
        </Waiting>
      )}
      {images.isError && (
        <div className="flex flex-col items-start gap-2">
          <p role="alert" className="text-body text-text-muted">
            {t("settings:images.loadFailed")}
          </p>
          <Button type="button" variant="outline" onClick={() => void images.refetch()}>
            {t("common:retry")}
          </Button>
        </div>
      )}
      {images.data && (
        <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]" key={account}>
          <ImageField kind="avatar" current={images.data.avatar} />
          <ImageField kind="banner" current={images.data.banner} />
        </div>
      )}
    </div>
  );
}
