import { useQueryClient } from "@tanstack/react-query";

import { Button } from "../../l1-controls";
import { errorKey, type TranslationKey } from "../../lib/errors";
import { useAppTranslation } from "../../lib/i18n";
import { useRsvpAction } from "../rsvp/use-rsvp-action";
import { notificationKeys } from "./api";
import { offPage } from "./inbox";

type Props = {
  activityId: string;
  rsvpId: string;
  version: number;
  /** Told once per press, after the lists have been read again: null when the place is theirs. */
  onAnswer: (failure: TranslationKey | null) => void;
};

/**
 * Accepts the offer an RSVP holds, through the activity screen's own rules. Never optimistic. The
 * answer goes to the caller, because this button may be gone by the time it arrives.
 */
export function AcceptOffer({ activityId, rsvpId, version, onAnswer }: Props) {
  const { t } = useAppTranslation();
  const client = useQueryClient();
  // The activity's version is only for joining; accepting sends the RSVP's own.
  const { mutation } = useRsvpAction({ id: activityId, version: 0 }, { id: rsvpId, version }, { source: "other" });
  async function accept() {
    let failure: TranslationKey | null = null;
    try {
      await mutation.mutateAsync({ action: "accept" });
    } catch (cause) {
      failure = offPage(errorKey(cause, "errors:rsvp.failed"));
    }
    void client.invalidateQueries({ queryKey: notificationKeys.all });
    onAnswer(failure);
  }
  return (
    <Button
      variant="primary"
      label={t(mutation.isPending ? "notifications:offer.accepting" : "notifications:offer.accept")}
      pending={mutation.isPending}
      onPress={() => void accept()}
    />
  );
}
