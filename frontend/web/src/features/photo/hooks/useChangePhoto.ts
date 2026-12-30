import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { notify } from "../../../components/ui/toast";
import { errorKey } from "../../../lib/errors";
import { useAppTranslation } from "../../../lib/i18n";
import type { Activity } from "../../activities/api";
import { isCurrentAccount } from "../../auth/session-cache";
import { useManagement } from "../../manage/api";
import { isTooLate, removePhoto, savePhoto, type PhotoChange } from "../api";

/**
 * The activity shown, with the change of its photo. That change is one version. If the answer names
 * a later one, somebody else changed the activity too, and the version stays that of the details
 * shown. A removal is answered without a version, so the next one is taken. Either way the server
 * refuses to save the details when somebody else has changed the activity.
 */
function withPhoto(view: Activity, { cover_url, version }: PhotoChange): Activity {
  const next = view.version + 1;
  // It was read again before the answer came, so it has the change already.
  if (version === undefined ? !view.cover_url : version < next) return view;
  return { ...view, cover_url, version: (version ?? next) === next ? next : view.version };
}

/**
 * Saves an activity's photo, or removes it (`photo` is null), at once and apart from its other
 * details (ADR 0031). Both raise the activity's version, which the next save of the details has to
 * name. It is known from here on, so nothing waits until the activity was read again.
 */
export function useChangePhoto(account: string, activity: Activity) {
  const { t } = useAppTranslation();
  const client = useQueryClient();
  const { show, refresh } = useManagement(account, activity);
  const current = () => isCurrentAccount(client, account);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  return useMutation({
    // Without a connection it fails at once, so the host is told; it does not wait for one.
    networkMode: "always",
    mutationFn: ({
      photo,
      signal,
    }: {
      photo: Blob | null;
      signal?: AbortSignal;
    }): Promise<PhotoChange> =>
      photo
        ? savePhoto(activity.id, photo, current, () => signal)
        : removePhoto(activity.id, current),
    onSuccess: async (changed) => {
      await show((view) => withPhoto(view, changed));
      if (!current()) return;
      notify("success", t(changed.cover_url ? "activity:photo.saved" : "activity:photo.removed"));
      void refresh();
    },
    onError: (error, { photo }) => {
      // The answer can be lost after the change was made.
      void refresh();
      // Said where the photo is, as long as that is there: it goes with the Edit tab once the
      // activity has started, and when the host opens another tab or page meanwhile.
      if (current() && (!mounted.current || isTooLate(error)))
        notify(
          "error",
          t(errorKey(error, photo ? "activity:photo.failed" : "activity:photo.removeFailed")),
        );
    },
  });
}

export type ChangePhoto = ReturnType<typeof useChangePhoto>;
