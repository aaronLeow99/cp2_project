// Rules of an activity's photo (ADR 0031). No React Native APIs, so tests/mobile/photo.test.mjs can load it.
import { AppError, type TranslationKey } from "../../lib/errors";
import type { Activity } from "../../lib/models";
import { viewerOf } from "../../lib/viewer";

/** The top of an activity: the photo as text for <Image>, `null` for the star pattern, `undefined` while it is read. */
export type Photo = string | null | undefined;

/** `failures` counts the tries without a picture: the star pattern stands in until a later one brings it. */
export function shownPhoto(url: string | null | undefined, read: Photo, failures: number): Photo {
  if (!url) return null;
  return read === undefined && failures > 0 ? null : read;
}

/**
 * An invitation to an invite-only activity shows no photo until the viewer has a place (ADR 0031). The server refuses
 * it then too, but the phone of someone who has left can still hold it.
 */
export function invitedPreview(preview: Activity): Activity {
  return preview.visibility === "invite_only" && viewerOf(preview).role.kind === "visitor" ? { ...preview, cover_url: null } : preview;
}

/** What Android's own cropper makes (ADR 0031, 6). The server makes it 1600×900. */
export const CUT = { aspect: [16, 9], quality: 0.7 } as const;

/** The server's limits of an upload (ADR 0031, 2). */
const MOST = { bytes: 5 * 1024 ** 2, pixels: 24_000_000 };

/**
 * Why the server would refuse the part that was cut, or null. A PNG or WebP original is cut to a PNG, which is many
 * times larger than the same part of a JPEG.
 */
export function cutProblem({ size, width, height, png }: { size: number; width: number; height: number; png: boolean }): TranslationKey | null {
  if (size <= MOST.bytes && width * height <= MOST.pixels) return null;
  return png ? "app:photo.pngTooLarge" : "app:photo.partTooLarge";
}

/** What the host is told, by the status of the answer. Anything else can simply be tried again. */
const REFUSED: Partial<Record<number, TranslationKey>> = {
  409: "activity:photo.closed",
  413: "activity:photo.unusable",
  415: "activity:photo.unusable",
  422: "activity:photo.unusable",
  429: "activity:photo.tooOften",
};
export const refusal = (status: number): TranslationKey => REFUSED[status] ?? "activity:photo.failed";

/** The activity has started or was cancelled, so trying again does not help. */
export const isTooLate = (cause: unknown): boolean => cause instanceof AppError && cause.key === "activity:photo.closed";

/** Runs at most `most` tasks at a time; the others wait, first come first served. */
export function turns(most: number) {
  const waiting: (() => void)[] = [];
  let free = most;
  return async function inTurn<T>(task: () => Promise<T>): Promise<T> {
    if (free > 0) free--;
    else await new Promise<void>((start) => waiting.push(start));
    try {
      return await task();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else free++;
    }
  };
}

/** How long sending a photo may take, in ms: longer than a normal request on a slow network. */
export const UPLOAD_MS = 60_000;
