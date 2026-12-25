// Sharing on the phone (D-39): a press copies the link at once and says "Link copied". No share menu,
// WhatsApp or QR code. When the phone refuses, a sheet shows the link so it can be selected by hand.
import { useState, type ReactNode } from "react";

import { AppText } from "../../l1-controls";
import { Sheet } from "../../l2-compositions";
import { copyText } from "../../lib/clipboard";
import { useAppTranslation } from "../../lib/i18n";
import { notify } from "../../lib/toast-store";

/**
 * After a failed copy the link shows, to be selected by hand: in `sheet`, which a screen renders, or as
 * `text` inside a sheet that is already open.
 */
export function useCopyLink(): { copy: (link: string) => Promise<void>; sheet: ReactNode; text: ReactNode } {
  const { t } = useAppTranslation();
  const [refused, setRefused] = useState({ link: "", open: false });
  const copy = async (link: string) => {
    if (await copyText(link)) notify("success", t("activity:invites.copied"));
    else setRefused({ link, open: true });
  };
  const text = refused.link !== "" && (
    <>
      <AppText variant="muted">{t("activity:share.copyFailed")}</AppText>
      <AppText selectable>{refused.link}</AppText>
    </>
  );
  const sheet = (
    <Sheet visible={refused.open} title={t("activity:share.link")} onClose={() => setRefused((state) => ({ ...state, open: false }))} closeLabel={t("common:close")}>
      {text}
    </Sheet>
  );
  return { copy, sheet, text };
}
