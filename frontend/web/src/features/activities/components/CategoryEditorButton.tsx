import { Plus } from "lucide-react";
import { lazy, Suspense, useRef, useState } from "react";
import { useOverlay } from "../../../lib/overlay-history";
import { Button } from "../../../components/ui/button";
import { useAppTranslation } from "../../../lib/i18n";
import { useSession } from "../../auth/api";
import { useCategories, useCategoryPrefs } from "../api";
import { useSaveCategories } from "../hooks/useCategorySelection";

const PinsDialog = lazy(async () => ({ default: (await import("./PinsDialog")).PinsDialog }));
const EDITOR = ["edit", "categories"] as const;

export function CategoryEditorButton({ className }: { className?: string }) {
  const { t } = useAppTranslation();
  const editor = useOverlay({ param: EDITOR });
  const [loaded, setLoaded] = useState(editor.open);
  if (editor.open && !loaded) setLoaded(true);
  const categories = useCategories();
  const prefs = useCategoryPrefs();
  const profile = useSession().data;
  const save = useSaveCategories();
  const opener = useRef<HTMLButtonElement>(null);
  const ready = categories.isSuccess && prefs.isSuccess && Boolean(profile);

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
        onClick={() => editor.show()}
        className={className}
      >
        <Plus aria-hidden="true" className="size-5" />
      </Button>
      {ready && loaded && profile && (
        <Suspense fallback={null}>
          <PinsDialog
            key={profile.id}
            overlay={editor}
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
