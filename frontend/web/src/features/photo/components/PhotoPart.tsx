import { useRef } from "react";
import { errorKey } from "../../../lib/errors";
import type { Activity } from "../../activities/api";
import { isTooLate } from "../api";
import type { ChangePhoto } from "../hooks/useChangePhoto";
import { PhotoPicker } from "./PhotoPicker";

/**
 * The activity's photo in the Edit tab (ui-spec 7.2): add, replace or remove it. It is saved at once
 * and has nothing to do with the form's Save, so what the host has typed there stays.
 */
export function PhotoPart({
  activity,
  icon,
  change,
  locked,
}: {
  activity: Activity;
  /** The category's icon, for the pattern when there is no photo. */
  icon: string | undefined;
  change: ChangePhoto;
  /** While the other details are being saved. */
  locked: boolean;
}) {
  const sending = useRef<AbortController>(null);

  async function save(photo: Blob): Promise<boolean> {
    const { signal } = (sending.current = new AbortController());
    return change.mutateAsync({ photo, signal }).then(
      () => {
        if (signal.aborted) return false;
        sending.current = null;
        return true;
      },
      // The dialog stays open to try again, unless that does not help (useChangePhoto says so).
      isTooLate,
    );
  }

  const removal = change.variables?.photo === null;
  return (
    <PhotoPicker
      photo={activity.cover_url}
      seed={activity.id}
      level={activity.level}
      icon={icon}
      hint="activity:photo.hint"
      action="activity:photo.crop.save"
      locked={locked}
      busy={change.isPending}
      removing={change.isPending && removal}
      failure={
        change.isError && removal
          ? errorKey(change.error, "activity:photo.removeFailed")
          : undefined
      }
      cropFailure={change.isError ? errorKey(change.error, "activity:photo.failed") : undefined}
      onStart={change.reset}
      onSave={save}
      onCropClose={() => {
        sending.current?.abort();
        sending.current = null;
        change.reset();
      }}
      onRemove={() => change.mutate({ photo: null })}
    />
  );
}
