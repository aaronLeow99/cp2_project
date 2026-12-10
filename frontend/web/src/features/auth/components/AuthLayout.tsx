import { Download } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import type { ReactNode } from "react";
import { GlassSurface } from "../../../components/ui/glass";
import { BRAND_NAME } from "../../../lib/brand";
import { useAppTranslation, type TranslationKey } from "../../../lib/i18n";
import { isCategoryCode, useCategories, type Category } from "../../activities/api";

/** Underlined text link or link-styled button on the auth pages. */
export const TEXT_LINK =
  "rounded-sm font-semibold text-primary underline underline-offset-4 hover:decoration-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-50";
/** The one h1 of an auth page. */
export const AUTH_TITLE = "mb-2 font-display text-3xl font-bold tracking-tight";

/**
 * A field's validation message under the field (D-16). `message` is an i18n key from
 * @gatherx/schemas (web/src/lib/schemas.test.ts checks each exists); link it to the input with
 * aria-describedby={id}.
 */
export function FieldError({ id, message }: { id: string; message?: string }) {
  const { t } = useAppTranslation();
  if (!message) return null;
  return (
    <p id={id} className="text-sm text-danger">
      {/* The schema package cannot import the web key type; the test above keeps it in step. */}
      {t(message as TranslationKey)}
    </p>
  );
}

/** The Android download page, served by Nginx (T-W8.06). */
const DOWNLOAD_PATH = "/download/";
const MAX_CHIPS = 6;

/** Pilot categories first, then the catalogue order; at most six. */
function chipCategories(categories: Category[]): Category[] {
  return [...categories]
    .sort((a, b) => Number(b.is_pilot) - Number(a.is_pilot) || a.sort_order - b.sort_order)
    .slice(0, MAX_CHIPS);
}

/** Left on wide screens, below the form on phones: logo, headline, pitch, categories, place. */
function BrandPanel() {
  const { t } = useAppTranslation();
  const categories = useCategories();
  // Decoration only: while loading or after an error the chips are simply left out.
  const chips = chipCategories(categories.data ?? []);
  return (
    <section
      aria-labelledby="brand-headline"
      className="flex flex-col justify-between gap-12 border-brand-panel-edge bg-brand-panel px-6 py-12 text-brand-panel-fg md:px-16 lg:basis-130 lg:py-16 dark:border-b lg:dark:border-r lg:dark:border-b-0"
    >
      <p className="font-display text-2xl font-bold tracking-tight">{BRAND_NAME}</p>
      <div className="flex max-w-140 flex-col gap-5">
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
      <p className="text-xs text-brand-panel-muted">{t("auth:brand.location")}</p>
    </section>
  );
}

/** Floating "Get the app" card with a QR code to the Android download (wide screens only). */
function AppCard() {
  const { t } = useAppTranslation();
  const url = new URL(DOWNLOAD_PATH, window.location.origin).href;
  return (
    <GlassSurface asChild>
      <aside
        aria-labelledby="app-card-title"
        className="m-8 hidden items-center gap-4 self-end rounded-xl p-4 lg:flex"
      >
        <div
          role="img"
          aria-label={t("auth:app.qr")}
          className="rounded-md bg-qr-bg p-2 text-qr-fg"
        >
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
    </GlassSurface>
  );
}

/**
 * Layout of the sign-in, sign-up, verification and recovery pages (layout sample "Login"): the
 * form column first in the DOM and on phones; from 1024 px the brand panel sits on the left and
 * the "Get the app" card floats bottom right.
 */
export function AuthLayout({ children }: { children: ReactNode }) {
  const { t } = useAppTranslation();
  return (
    <div className="flex min-h-dvh flex-col bg-bg text-text lg:flex-row-reverse">
      <div className="flex flex-1 flex-col">
        <main className="flex flex-1 items-center justify-center px-6 py-12">
          <div className="flex w-full max-w-100 flex-col gap-4">
            {children}
            {/* Phones and tablets get a link; the QR card is for wide screens. */}
            <a
              href={DOWNLOAD_PATH}
              className="mt-4 inline-flex items-center gap-2 self-center rounded-sm text-sm font-semibold text-primary underline underline-offset-4 hover:decoration-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring lg:hidden [&_svg]:size-4"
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
