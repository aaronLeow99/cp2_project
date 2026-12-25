// The price as the card and the check before publishing say it.
import { formatPrice } from "@gatherx/i18n/format";

import { useAppTranslation } from "../../lib/i18n";
import { feeMinorUnits, type ActivityFormValues } from "../../lib/schemas";

export function usePrice(values: ActivityFormValues): string {
  const { t } = useAppTranslation();
  const sen = feeMinorUnits(values);
  return (sen ? formatPrice(sen, "MYR") : null) ?? t("home:card.free");
}
