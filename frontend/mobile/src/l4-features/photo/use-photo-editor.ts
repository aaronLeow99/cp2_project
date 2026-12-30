import { useMutation } from "@tanstack/react-query";
import { File } from "expo-file-system";
import { launchImageLibraryAsync } from "expo-image-picker";
import { useEffect, useRef, useState } from "react";

import { AppError, errorKey, type TranslationKey } from "../../lib/errors";
import type { Activity } from "../../lib/models";
import { deletePicked, keepingOnlyThePicked } from "../../lib/picked-files";
import { CUT, cutProblem, isTooLate } from "./photo";
import { useChangePhoto } from "./use-change-photo";

/** Android's own picker and cropper, so the app needs no permission for the photos. Null when the host went back. */
export async function pickPart(): Promise<File | null> {
  const result = await launchImageLibraryAsync({ mediaTypes: "images", allowsEditing: true, aspect: [...CUT.aspect], quality: CUT.quality });
  if (result.canceled) return null;
  const [{ uri, width, height }] = result.assets;
  const part = new File(uri);
  const problem = cutProblem({ size: part.size, width, height, png: part.extension.toLowerCase() === ".png" });
  if (problem) throw new AppError(problem);
  return part;
}

/**
 * The state of the photo in the Edit form. The form keeps it, because its steps replace each other: a photo that is on
 * its way, or could not be sent, is still there after a step to and fro.
 */
export function usePhotoEditor(activity: Activity, inView: boolean) {
  const change = useChangePhoto(activity, inView);
  /** The part that was cut and is not saved yet. */
  const [part, setPart] = useState<File | null>(null);
  /** The part that is on its way: the request still reads its file, also when the host leaves the page. */
  const sending = useRef<File | null>(null);
  const left = useRef(false);
  useEffect(() => {
    if (!part) return;
    // It was saved or given up, or the page closes.
    return () => {
      if (sending.current === part) left.current = true;
      else deletePicked(part);
    };
  }, [part]);
  const send = async (photo: File) => {
    sending.current = photo;
    // Any failure but "too late" keeps the part, to send it again.
    const done = await change.mutateAsync(photo).then(() => true, isTooLate);
    sending.current = null;
    if (left.current) deletePicked(photo);
    else if (done) setPart(null);
  };
  const choose = useMutation({
    networkMode: "always",
    mutationFn: () => keepingOnlyThePicked(pickPart),
    onMutate: () => change.reset(),
    onSuccess: (photo) => {
      if (!photo) return;
      setPart(photo);
      void send(photo);
    },
  });
  const failure: TranslationKey | null = choose.isError
    ? errorKey(choose.error, "activity:photo.unusable")
    : change.isError && !isTooLate(change.error)
      ? errorKey(change.error, change.variables ? "activity:photo.failed" : "activity:photo.removeFailed")
      : null;
  return {
    part,
    failure,
    choosing: choose.isPending,
    saving: change.isPending && change.variables !== null,
    removing: change.isPending && change.variables === null,
    choose: () => choose.mutate(),
    again: () => part && void send(part),
    cancel: () => {
      change.reset();
      setPart(null);
    },
    remove: () => {
      choose.reset();
      change.mutate(null);
    },
  };
}
export type PhotoEditor = ReturnType<typeof usePhotoEditor>;
