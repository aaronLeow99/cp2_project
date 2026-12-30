// The photo in the first step of Create (ADR 0031): chosen, replaced and removed on the phone only. Publish sends it
// (photo-step.ts), so nothing here needs the server.
import { useMutation } from "@tanstack/react-query";
import type { File } from "expo-file-system";
import { useEffect, useState } from "react";

import { Button } from "../../l1-controls";
import { errorKey } from "../../lib/errors";
import { useAppTranslation } from "../../lib/i18n";
import type { Activity } from "../../lib/models";
import { deletePicked, keepingOnlyThePicked } from "../../lib/picked-files";
import { ActivityPicture } from "../photo/ActivityPicture";
import { CutPicture, PhotoFrame } from "../photo/PhotoCard";
import { pickPart } from "../photo/use-photo-editor";
import type { LocalDraft, ServerDraft } from "./draft";

/**
 * The chosen part, for as long as the form is there: also while the host is on another page, because Create is a tab
 * that stays. Its file goes when another one takes its place, when it was sent or given up, and when the form closes.
 */
export function useDraftPhoto(initial: LocalDraft["photo"], server: ServerDraft | undefined, onChange: (photo: LocalDraft["photo"]) => void) {
  const [part, setPart] = useState<File | null>(null);
  const [photo, setPhoto] = useState(initial);
  useEffect(() => (part ? () => deletePicked(part) : undefined), [part]);
  /** `file` is there only for a photo that was just chosen. */
  const set = (next: LocalDraft["photo"], file: File | null = null) => {
    setPart(file);
    setPhoto(next);
  };
  const change = (next: LocalDraft["photo"], file: File | null = null) => {
    set(next, file);
    onChange(next);
  };
  const choose = useMutation({
    networkMode: "always",
    mutationFn: () => keepingOnlyThePicked(pickPart),
    onSuccess: (file) => {
      if (file) change("chosen", file);
    },
  });
  return {
    part,
    photo,
    /** The address of the photo that the server's draft has and the host still wants. */
    cover: photo === "removed" ? null : (server?.cover ?? null),
    /** A photo was chosen, but its file is gone since the app closed. */
    lost: photo === "chosen" && !part,
    choosing: choose.isPending,
    failure: choose.isError ? errorKey(choose.error, "activity:photo.unusable") : null,
    choose: () => choose.mutate(),
    remove: () => {
      choose.reset();
      change(server?.cover || server?.unsure ? "removed" : undefined);
    },
    /** After a step of publishing: a photo that arrived needs no file any more. */
    follow: (next: LocalDraft["photo"]) => {
      if (next !== "chosen") set(next);
    },
    clear: () => {
      choose.reset();
      set(undefined);
    },
  };
}
export type DraftPhoto = ReturnType<typeof useDraftPhoto>;

type PictureProps = { photo: DraftPhoto; level: Activity["level"]; icon: string | undefined };

/** What the card of the activity will show, also in the preview. */
export const DraftPicture = ({ photo: { part, cover }, level, icon }: PictureProps) =>
  part ? <CutPicture uri={part.uri} /> : <ActivityPicture activity={{ id: "preview", level, cover_url: cover }} icon={icon} />;

export function DraftPhotoCard({ photo, level, icon, disabled }: PictureProps & { disabled: boolean }) {
  const { t } = useAppTranslation();
  const has = Boolean(photo.part || photo.cover);
  return (
    <PhotoFrame
      level={level}
      picture={<DraftPicture photo={photo} level={level} icon={icon} />}
      hint="activity:create.photo.hint"
      failure={photo.failure ?? (photo.lost ? "activity:create.photo.chooseAgain" : null)}
    >
      <Button variant="outline" label={t(has ? "activity:photo.replace" : "activity:photo.add")} disabled={disabled} pending={photo.choosing} onPress={photo.choose} />
      {has && <Button variant="outline" label={t("activity:photo.remove")} disabled={disabled || photo.choosing} onPress={photo.remove} />}
    </PhotoFrame>
  );
}
