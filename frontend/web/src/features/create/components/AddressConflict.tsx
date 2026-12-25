import { useEffect, useRef } from "react";
import { Button } from "../../../components/ui/button";
import { useAppTranslation } from "../../../lib/i18n";
import type { SavedVenue } from "../api";

/**
 * The place's name is already saved in this area with another address. The host sees that address
 * and decides: use it, or give the new place another name. Until then nothing is sent.
 */
export function AddressConflict({
  venue,
  onUse,
  onRename,
}: {
  venue: SavedVenue;
  onUse: () => void;
  onRename: () => void;
}) {
  const { t } = useAppTranslation();
  const box = useRef<HTMLDivElement>(null);
  // It is taller than the buttons it replaces: on a phone its end would be below the sheet's edge.
  useEffect(() => {
    // Nothing is returned: newer browsers answer with a promise, which is no clean-up function.
    void box.current?.scrollIntoView?.({ block: "nearest" });
  }, []);
  return (
    <div ref={box} className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4">
      <div role="alert" className="flex flex-col gap-1 text-body">
        <p>{t("activity:create.addressConflict", { name: venue.name })}</p>
        <p className="font-semibold wrap-anywhere">{venue.address}</p>
        <p>{t("activity:create.addressConflictChoice")}</p>
      </div>
      <div className="flex flex-wrap justify-end gap-3">
        <Button type="button" variant="outline" onClick={onRename}>
          {t("activity:create.renamePlace")}
        </Button>
        <Button type="button" onClick={onUse}>
          {t("activity:create.useSavedAddress")}
        </Button>
      </div>
    </div>
  );
}
