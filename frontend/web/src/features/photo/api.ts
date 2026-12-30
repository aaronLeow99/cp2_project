import { apiErrorCode } from "@gatherx/i18n/api-errors";
import { api, browserMutation, type Schemas } from "../../lib/api";
import { AppError } from "../../lib/errors";
import type { TranslationKey } from "../../lib/i18n";

/** What the host is told, by the status of the answer. Anything else can simply be tried again. */
const REFUSED: Partial<Record<number, TranslationKey>> = {
  409: "activity:photo.closed",
  413: "activity:photo.unusable",
  415: "activity:photo.unusable",
  422: "activity:photo.unusable",
  429: "activity:photo.tooOften",
};

/** The activity has started or was cancelled, so trying again does not help. */
export const isTooLate = (error: unknown) =>
  error instanceof AppError && error.key === "activity:photo.closed";

/**
 * A photo that was not saved. `uncertain` means no clear answer came back, as after a broken
 * connection: the server can still have saved it, or do so in a moment. `stale` means the activity
 * has another version than the one the photo was sent for, and nothing was saved.
 */
export class PhotoFailure extends AppError {
  constructor(
    key: TranslationKey,
    readonly uncertain = false,
    readonly stale = false,
  ) {
    super(key);
    this.name = "PhotoFailure";
  }
}

/** What is known once the photo was changed. Removing it is answered without the new version. */
export type PhotoChange = { cover_url: string | null; version?: number };

/**
 * Saves the activity's one photo, in the place of an earlier one. `signal` is asked for when the
 * photo is sent: other requests of this browser can come first, and that time does not count. With
 * `version` the server saves it only while the activity still has that one, so a photo that is late
 * does not take the place of anything newer.
 */
export function savePhoto(
  activity_id: string,
  photo: Blob,
  canSend: () => boolean,
  signal?: () => AbortSignal | undefined,
  version?: number,
): Promise<Schemas["ActivityCoverUpload"]> {
  return browserMutation(async (headers) => {
    if (!canSend()) throw new PhotoFailure("activity:photo.failed");
    const { data, error, response } = await api
      .POST("/api/v1/activities/{activity_id}/cover", {
        headers,
        signal: signal?.(),
        params: { path: { activity_id }, query: { version } },
        body: { file: "photo" },
        bodySerializer: () => {
          const form = new FormData();
          form.set("file", photo, "photo");
          return form;
        },
      })
      .catch(() => {
        throw new PhotoFailure("activity:photo.failed", true);
      });
    if (data) return data;
    if (apiErrorCode(error) === "STALE_ACTIVITY_VERSION")
      throw new PhotoFailure("activity:photo.failed", false, true);
    // A 503 of the API itself says that it was too busy and did nothing. One without a code comes
    // from the way there.
    const busy = response.status === 503 && typeof error === "object" && "error" in error;
    throw new PhotoFailure(
      REFUSED[response.status] ?? "activity:photo.failed",
      response.status >= 500 && !busy,
    );
  });
}

/** Removes the activity's photo. Nothing happens when it has none. */
export function removePhoto(
  activity_id: string,
  canSend: () => boolean,
  signal?: () => AbortSignal | undefined,
): Promise<PhotoChange> {
  return browserMutation(async (headers) => {
    if (!canSend()) throw new AppError("activity:photo.removeFailed");
    const { response } = await api.DELETE("/api/v1/activities/{activity_id}/cover", {
      headers,
      signal: signal?.(),
      params: { path: { activity_id } },
    });
    if (!response.ok) throw new AppError("activity:photo.removeFailed");
    return { cover_url: null };
  });
}
