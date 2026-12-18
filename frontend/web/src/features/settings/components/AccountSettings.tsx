import { MapPin } from "lucide-react";
import { useState } from "react";
import { Skeleton } from "../../../components/ui/skeleton";
import { errorKey } from "../../../lib/errors";
import { useAppTranslation } from "../../../lib/i18n";
import { HomeAreaPicker, useAreaFilter } from "../../activities/components/AreaPicker";
import { useSaveHomeArea } from "../api";
import { SettingsSection } from "./SettingsSection";

/**
 * Account, for now only the home area (owner, T-W1.07): For You, Explore and Search start from it.
 * Name, username and email arrive with their tasks (W6, W7).
 */
export function AccountSettings() {
  const { t } = useAppTranslation();
  // No `area` parameter: the home area.
  const home = useAreaFilter(null);
  const save = useSaveHomeArea();
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState(false);
  return (
    <SettingsSection title={t("settings:sections.account")} intro={t("settings:account.intro")}>
      <div className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-4 rounded-lg border border-border p-4 md:grid-cols-[auto_minmax(0,1fr)_auto] md:items-center">
        <MapPin aria-hidden="true" className="size-5 shrink-0" />
        <div className="flex min-w-0 flex-1 flex-col">
          <h3 className="text-sm font-semibold">{t("settings:account.homeArea")}</h3>
          {home.label ? (
            <p className="text-base break-words">
              {home.areaId ? home.label.full : t("settings:account.none")}
            </p>
          ) : (
            <Skeleton className="mt-1 h-5 w-40" />
          )}
          <p className="text-sm text-text-muted">{t("settings:account.homeAreaHint")}</p>
        </div>
        <div className="col-span-2 md:col-span-1 md:justify-self-end">
          <HomeAreaPicker
            homeId={home.areaId}
            open={open}
            onOpenChange={(next) => {
              setOpen(next);
              if (next) {
                save.reset();
                setSaved(false);
              }
            }}
            saving={save.isPending}
            error={save.isError ? t(errorKey(save.error, "errors:settings.homeAreaFailed")) : null}
            onConfirm={(areaId) =>
              save.mutate(areaId, {
                onSuccess: () => {
                  setOpen(false);
                  setSaved(true);
                },
              })
            }
          />
        </div>
      </div>
      <p role="status" className="text-sm text-text-muted empty:sr-only">
        {saved ? t("settings:account.saved") : ""}
      </p>
    </SettingsSection>
  );
}
