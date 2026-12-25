import { Copy } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "../../../components/ui/button";
import { Input } from "../../../components/ui/input";
import { notify } from "../../../components/ui/toast";
import { activitySharePath, copyActivityLink } from "../../../lib/activity-links";
import { useAppTranslation } from "../../../lib/i18n";

/** Copies the activity's link. Where the browser refuses, the link shows, selected, to copy by hand. */
export function CopyLinkButton({ slug }: { slug: string }) {
  const { t } = useAppTranslation();
  const [refused, setRefused] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (refused) field.current?.select();
  }, [refused]);
  return (
    <>
      <Button
        variant="outline"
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
