// "Host again": fills the one Create draft from a past activity. An unfinished draft is never
// replaced without asking, and one that may already be published is never replaced at all.
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState, type ReactNode } from "react";

import { AppText, Button } from "../../l1-controls";
import { Notice, Sheet } from "../../l2-compositions";
import { readDraftFile, writeDraftFile } from "../../lib/draft-file";
import { AppError, errorKey } from "../../lib/errors";
import { useAppTranslation } from "../../lib/i18n";
import type { Activity } from "../../lib/models";
import type { WebFormValues } from "../../lib/schemas";
import { newId } from "../../lib/uuid";
import { viewerOf } from "../../lib/viewer";
import { listVenues } from "../create/api";
import { parseDraft, serializeDraft } from "../create/draft";
import { templateValues } from "../create/template";
import { discoveryApi } from "../discovery/mobile";
import { onboardingApi } from "../onboarding/mobile";

/** `sheet` must be rendered by the screen. `preparing` is the id of the activity being read. */
export function useHostAgain(userId: string): { start: (activity: Activity) => void; preparing: string | null; sheet: ReactNode } {
  const { t } = useAppTranslation();
  const client = useQueryClient();
  const [blocked, setBlocked] = useState<{ open: boolean; locked: boolean; values: WebFormValues | null }>({ open: false, locked: false, values: null });
  const close = () => setBlocked((state) => ({ ...state, open: false }));

  /** `again` is new for each new draft, so the Create tab starts from it instead of what it showed. */
  const openCreate = (values?: WebFormValues) => {
    if (values) writeDraftFile(serializeDraft(userId, { values }));
    close();
    router.navigate(values ? { pathname: "/create", params: { again: newId() } } : "/create");
  };

  const prepare = useMutation({
    mutationFn: async ({ id }: Activity) => {
      const activity = await discoveryApi.detail(id);
      if (!activity || viewerOf(activity).role.kind !== "host") throw new AppError("activity:create.templateUnavailable");
      const [categories, venues] = await Promise.all([
        client.fetchQuery({ queryKey: ["categories"], queryFn: () => onboardingApi.categories(), staleTime: 3_600_000 }),
        // Without the saved places the host only types the place again.
        activity.venue.id ? listVenues({ area_id: activity.venue.area_id }).catch(() => []) : [],
      ]);
      return templateValues(activity, categories.some((category) => category.id === activity.category_id), venues.find((venue) => venue.id === activity.venue.id));
    },
    onSuccess: (values) => {
      const existing = parseDraft(readDraftFile(), userId);
      if (!existing) openCreate(values);
      else setBlocked({ open: true, locked: Boolean(existing.server || existing.request), values });
    },
    onError: () => setBlocked({ open: true, locked: false, values: null }),
  });

  const { open, locked, values } = blocked;
  const sheet = (
    <Sheet
      visible={open}
      title={t("history:hostAgain")}
      onClose={close}
      closeLabel={t("common:close")}
      footer={
        values && (
          <>
            {!locked && <Button variant="primary" label={t("activity:create.replaceDraft")} onPress={() => openCreate(values)} />}
            <Button variant="outline" label={t("activity:create.continueDraft")} onPress={() => openCreate()} />
          </>
        )
      }
    >
      {values ? (
        <AppText>{t(locked ? "activity:create.templateLocked" : "activity:create.templateConflict")}</AppText>
      ) : (
        <Notice tone="error" message={t(errorKey(prepare.error, "activity:create.templateUnavailable"))} />
      )}
    </Sheet>
  );
  return { start: (activity) => prepare.mutate(activity), preparing: prepare.isPending ? prepare.variables.id : null, sheet };
}
