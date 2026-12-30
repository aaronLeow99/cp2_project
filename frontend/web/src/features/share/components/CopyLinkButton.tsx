import { Copy } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "../../../components/ui/button";
import { PHOTO_SHADE } from "../../../components/ui/glass";
import { Input } from "../../../components/ui/input";
import { notify } from "../../../components/ui/toast";
import { activitySharePath, copyActivityLink } from "../../../lib/activity-links";
import { useAppTranslation } from "../../../lib/i18n";

/**
 * Copies the activity's link. Where the browser refuses, the link shows, selected, to copy by hand.
 * On the activity's cover (`onPhoto`) the button is glass.
 */
export function CopyLinkButton({ slug, onPhoto = false }: { slug: string; onPhoto?: boolean }) {
  const { t } = useAppTranslation();
  const [refused, setRefused] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (refused) field.current?.select();
  }, [refused]);
  return (
    <>
      <span className={onPhoto ? PHOTO_SHADE : "contents"}>
        <Button
          variant={onPhoto ? "photo" : "outline"}
          onClick={() =>
            void copyActivityLink(slug).then((copied) => {
              setRefused(!copied);
              if (copied) notify("success", t("activity:share.copied"));
              else notify("error", t("activity:share.copyFailed"));
            })
          }
        >
          <Copy aria-hidden="true" />
          {t("activity:share.copy")}
        </Button>
      </span>
      {refused && (
        <Input
          ref={field}
          readOnly
          aria-label={t("activity:share.link")}
          className="order-last basis-full"
          value={window.location.origin + activitySharePath(slug)}
          onFocus={(event) => event.target.select()}
        />
      )}
    </>
  );
}
