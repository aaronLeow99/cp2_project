// Sharing on the phone (D-39): a press copies the link at once and says "Link copied". No share menu,
// WhatsApp or QR code. When the phone refuses, a sheet shows the link so it can be selected by hand.
import { useState, type ReactNode } from "react";

import { AppText } from "../../l1-controls";
import { Sheet } from "../../l2-compositions";
import { copyText } from "../../lib/clipboard";
import { useAppTranslation } from "../../lib/i18n";
import { notify } from "../../lib/toast-store";

/** `sheet` must be rendered by the screen; it shows only after a failed copy. */
export function useCopyLink(): { copy: (link: string) => Promise<void>; sheet: ReactNode } {
  const { t } = useAppTranslation();
  const [refused, setRefused] = useState({ link: "", open: false });
  const copy = async (link: string) => {
    if (await copyText(link)) notify("success", t("activity:invites.copied"));
    else setRefused({ link, open: true });
  };
  const sheet = (
    <Sheet visible={refused.open} title={t("activity:share.link")} onClose={() => setRefused((state) => ({ ...state, open: false }))} closeLabel={t("common:close")}>
      <AppText variant="muted">{t("activity:share.copyFailed")}</AppText>
      <AppText selectable>{refused.link}</AppText>
    </Sheet>
  );
  return { copy, sheet };
}
