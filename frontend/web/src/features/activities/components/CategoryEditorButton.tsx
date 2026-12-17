import { Plus } from "lucide-react";
import { lazy, Suspense, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { Button } from "../../../components/ui/button";
import { useAppTranslation } from "../../../lib/i18n";
import { useSession } from "../../auth/api";
import { useCategories, useCategoryPrefs } from "../api";
import { useSaveCategories } from "../hooks/useCategorySelection";

const PinsDialog = lazy(async () => ({ default: (await import("./PinsDialog")).PinsDialog }));

export function CategoryEditorButton({ className }: { className?: string }) {
  const { t } = useAppTranslation();
  const [params, setParams] = useSearchParams();
  const open = params.get("edit") === "categories";
  const [loaded, setLoaded] = useState(open);
  if (open && !loaded) setLoaded(true);
  const categories = useCategories();
  const prefs = useCategoryPrefs();
  const profile = useSession().data;
  const save = useSaveCategories();
  const opener = useRef<HTMLButtonElement>(null);
  const ready = categories.isSuccess && prefs.isSuccess && Boolean(profile);
  const setOpen = (next: boolean) =>
    setParams(
      (current) => {
        const updated = new URLSearchParams(current);
        if (next) updated.set("edit", "categories");
        else updated.delete("edit");
        return updated;
      },
      { replace: true, preventScrollReset: true },
    );

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={t("explore:pins.edit")}
        aria-haspopup="dialog"
        disabled={!ready}
        ref={opener}
        onClick={() => setOpen(true)}
        className={className}
      >
        <Plus aria-hidden="true" className="size-5" />
      </Button>
      {ready && loaded && profile && (
        <Suspense fallback={null}>
          <PinsDialog
            key={profile.id}
            open={open}
            onOpenChange={setOpen}
            returnFocus={() => opener.current?.focus()}
            categories={categories.data}
            pinned={prefs.data.category_ids}
            interests={profile.interests}
            onSave={save.mutateAsync}
          />
        </Suspense>
      )}
    </>
  );
}
