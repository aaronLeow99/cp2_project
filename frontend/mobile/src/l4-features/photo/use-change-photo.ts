import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { File } from "expo-file-system";
import { useEffect, useRef } from "react";

import { AppError, errorKey } from "../../lib/errors";
import { useAppTranslation } from "../../lib/i18n";
import type { Activity } from "../../lib/models";
import { meKey } from "../../lib/query";
import { notify } from "../../lib/toast-store";
import { api, authorized } from "../auth/authorized";
import { activityKeys } from "../discovery/keys";
import type { Profile } from "../onboarding/api";
import { isTooLate, refusal, UPLOAD_MS } from "./photo";

/**
 * Sends the activity's one photo, in the place of an earlier one. The answer has its address and the new version. With
 * `version` the server refuses it when the activity has another one by the time it is saved.
 */
export const sendPhoto = (activity_id: string, photo: File, version?: number) =>
  authorized(
    (auth) =>
      api.POST("/api/v1/activities/{activity_id}/cover", {
        params: { path: { activity_id }, query: { version } },
        body: { file: "photo" },
        bodySerializer: () => {
          const form = new FormData();
          form.append("file", photo as never);
          return form;
        },
        ...auth,
      }),
    undefined,
    UPLOAD_MS,
  );

/** Nothing happens when the activity has no photo. */
export const deletePhoto = (activity_id: string) =>
  authorized((auth) => api.DELETE("/api/v1/activities/{activity_id}/cover", { params: { path: { activity_id } }, ...auth }));

async function savePhoto(activity_id: string, photo: File): Promise<string> {
  const { data, response } = await sendPhoto(activity_id, photo);
  if (!data) throw new AppError(refusal(response.status));
  return data.cover_url;
}

async function removePhoto(activity_id: string): Promise<null> {
  const { response } = await deletePhoto(activity_id);
  if (!response.ok) throw new AppError("activity:photo.removeFailed");
  return null;
}

/**
 * Saves an activity's photo, or removes it (null), at once and apart from its other details (ADR 0031). Both raise the
 * activity's version; `baseOf` and `sendEdit` keep that from stopping an edit. `inView` is whether the host can see
 * where a failure is told: otherwise a message over the app tells it.
 */
export function useChangePhoto(activity: Activity, inView: boolean) {
  const { t } = useAppTranslation();
  const client = useQueryClient();
  const seen = useRef(inView);
  useEffect(() => {
    seen.current = inView;
    return () => {
      seen.current = false;
    };
  }, [inView]);
  /** The answer can come after a sign-out, or for another account. */
  const stillHost = () => client.getQueryData<Profile | null>(meKey)?.id === activity.organiser_id;
  const refresh = () => {
    for (const queryKey of [["activity"], ["activities"], ["recommendations"], ["rsvps"]]) void client.invalidateQueries({ queryKey });
  };
  return useMutation({
    // Without a connection it fails at once, so the host is told; it does not wait for one.
    networkMode: "always",
    mutationFn: (photo: File | null) => (photo ? savePhoto(activity.id, photo) : removePhoto(activity.id)),
    onSuccess: async (cover_url) => {
      const details = [activity.id, activity.public_slug].map(activityKeys.detail);
      // One that is on its way can be from before the change.
      await Promise.all(details.map((queryKey) => client.cancelQueries({ queryKey })));
      if (!stillHost()) return;
      // Shown from the answer, also when the activity cannot be read again right now.
      for (const key of details) client.setQueryData<Activity | null>(key, (view) => view && { ...view, cover_url });
      notify("success", t(cover_url ? "activity:photo.saved" : "activity:photo.removed"));
      refresh();
    },
    onError: (cause, photo) => {
      if (!stillHost()) return;
      // The answer can be lost after the change was made.
      refresh();
      if (!seen.current || isTooLate(cause)) notify("error", t(errorKey(cause, photo ? "activity:photo.failed" : "activity:photo.removeFailed")));
    },
  });
}
