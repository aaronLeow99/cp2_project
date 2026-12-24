import { StarField } from "../../components/common/StarField";
import { TranslationGate } from "../../components/common/TranslationGate";
import { Download } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { Outlet } from "react-router";
import { BRAND_NAME } from "../../lib/brand";
import { useAppTranslation } from "../../lib/i18n";
import type { Sky } from "../../lib/star-field";
import { isCategoryCode, useCategories, type Category } from "../../features/activities/api";

/** The Android download page, served by Nginx (T-W8.06). */
const DOWNLOAD_PATH = "/download/";
const MAX_CHIPS = 6;

/** Pilot categories first, then the catalogue order; at most six. */
function chipCategories(categories: Category[]): Category[] {
  return [...categories]
    .sort((a, b) => Number(b.is_pilot) - Number(a.is_pilot) || a.sort_order - b.sort_order)
    .slice(0, MAX_CHIPS);
}

/** White stars in both themes, never the negative (ui-spec 3.10, D-43). */
const SKY: Sky = {
  seed: "sign-in",
  slope: -0.36,
  middle: 0.16,
  half: 0.12,
  spikes: [
    [0.55, 0.17],
    [0.28, 0.76],
  ],
};

/** Left on wide screens, below the form on phones: logo, headline, pitch, categories, place. */
function BrandPanel() {
  const { t } = useAppTranslation();
  const categories = useCategories();
  // Decoration only: while loading or after an error the chips are simply left out.
  const chips = chipCategories(categories.data ?? []);
  return (
    <section
      aria-labelledby="brand-headline"
      className="relative isolate flex flex-col justify-between gap-12 border-brand-panel-edge bg-brand-panel px-6 py-12 text-brand-panel-fg md:px-16 lg:basis-130 lg:py-16 dark:border-b lg:dark:border-r lg:dark:border-b-0"
    >
      <StarField sky={SKY} className="inset-0" />
      <p className="sky-clear w-fit rounded-xs font-display text-2xl font-bold tracking-tight">
        {BRAND_NAME}
      </p>
      <div className="sky-clear flex max-w-140 flex-col gap-5 rounded-xs">
        <h2
          id="brand-headline"
          className="font-display text-4xl leading-tight font-bold tracking-tight"
        >
          <span className="block">{t("auth:brand.headlineTop")}</span>{" "}
          <span className="block">{t("auth:brand.headlineBottom")}</span>
        </h2>
        <p className="text-lg text-brand-panel-muted">{t("auth:brand.pitch")}</p>
        {chips.length > 0 && (
          <ul aria-label={t("auth:brand.categories")} className="flex flex-wrap gap-2">
            {chips.map((category) => (
              <li
                key={category.id}
                className="rounded-full border border-brand-panel-edge px-4 py-2 text-sm"
              >
                {isCategoryCode(category.code) ? t(`categories:${category.code}`) : category.name}
              </li>
            ))}
          </ul>
        )}
      </div>
      <p className="sky-clear w-fit rounded-xs text-xs text-brand-panel-muted">
        {t("auth:brand.location")}
      </p>
    </section>
  );
}

/** "Get the app" card with a QR code to the Android download (wide screens only). */
function AppCard() {
  const { t } = useAppTranslation();
  const url = new URL(DOWNLOAD_PATH, window.location.origin).href;
  return (
    <aside
      aria-labelledby="app-card-title"
      className="m-8 hidden items-center gap-4 self-end rounded-lg border border-border bg-surface p-4 lg:flex"
    >
      <div role="img" aria-label={t("auth:app.qr")} className="rounded-sm bg-qr-bg p-2 text-qr-fg">
        <QRCodeSVG
          value={url}
          size={104}
          marginSize={0}
          bgColor="transparent"
          fgColor="currentColor"
          aria-hidden="true"
        />
      </div>
      <div className="flex max-w-38 flex-col gap-1">
        <strong id="app-card-title" className="text-sm">
          {t("auth:app.title")}
        </strong>
        <span className="text-xs text-text-muted">{t("auth:app.scan")}</span>
      </div>
    </aside>
  );
}

/**
 * Layout of the sign-in, sign-up, verification and recovery pages (layout sample "Login"): the
 * form column first in the DOM and on phones; from 1024 px the brand panel sits on the left and
 * the "Get the app" card floats bottom right.
 */
const authLayoutTranslations = ["categories"] as const;

export function AuthLayout() {
  return (
    <TranslationGate required={authLayoutTranslations}>
      <AuthLayoutContent />
    </TranslationGate>
  );
}

function AuthLayoutContent() {
  const { t } = useAppTranslation();
  return (
    <div className="flex min-h-dvh flex-col bg-bg text-text lg:flex-row-reverse">
      <div className="flex flex-1 flex-col">
        <main className="flex flex-1 items-center justify-center px-6 py-12">
          <div className="flex w-full max-w-100 flex-col gap-4">
            <Outlet />
            {/* Phones and tablets get a link; the QR card is for wide screens. */}
            <a
              href={DOWNLOAD_PATH}
              className="mt-4 inline-flex items-center gap-2 self-center rounded-xs text-sm font-semibold text-teal underline underline-offset-4 hover:decoration-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring lg:hidden [&_svg]:size-4"
            >
              <Download aria-hidden="true" />
              {t("auth:app.download")}
            </a>
          </div>
        </main>
        <AppCard />
      </div>
      <BrandPanel />
    </div>
  );
}
