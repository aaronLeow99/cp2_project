import { useAppTranslation } from "../lib/i18n";

/** / (signed in): For You. A placeholder until the recommendations feed (T-W2). */
export function ForYouRoute() {
  const { t } = useAppTranslation();
  return (
    <section className="flex flex-col gap-2">
      <h1 className="font-display text-2xl font-semibold">{t("nav:forYou")}</h1>
      <p className="text-text-muted">{t("common:comingSoon")}</p>
    </section>
  );
}
