import { matchLocale } from "@gatherx/i18n/metadata";
import { CalendarClock, MapPin, Users, Wallet } from "lucide-react";
import { createElement } from "react";
import { Link } from "react-router";
import { useCaptureInvite } from "../../invites/useCaptureInvite";
import { categoryIcon, coverClasses } from "../../../components/common/category-visual";
import { Button } from "../../../components/ui/button";
import { GlassSurface } from "../../../components/ui/glass";
import { BRAND_NAME } from "../../../lib/brand";
import { formatPrice } from "../../../lib/format";
import { useAppTranslation } from "../../../lib/i18n";
import { formatTimeRange } from "../../../lib/time";
import { isCategoryCode } from "../../activities/api";
import { useSession } from "../../auth/api";
import { loginPath } from "../../auth/next";
import { currentInvite } from "../../invites/storage";
import { useSharePreview, type SharePreview } from "../api";
import { shareJoinPath } from "../links";

function PreviewFields({ data }: { data: SharePreview }) {
  const { t, i18n } = useAppTranslation();
  const locale = matchLocale([i18n.language]);
  const category = isCategoryCode(data.category_code)
    ? t(`categories:${data.category_code}`)
    : data.category_name;
  return (
    <>
      <div
        className={`flex flex-col items-start gap-4 p-6 sm:p-8 ${coverClasses(data.cover_color_key)}`}
      >
        <span className="flex items-center gap-2 text-sm font-semibold">
          {createElement(categoryIcon(data.category_icon), {
            "aria-hidden": true,
            className: "size-5",
          })}{" "}
          {category}
        </span>
        <h1 className="font-display text-3xl leading-tight font-bold tracking-tight wrap-anywhere sm:text-4xl">
          {data.title}
        </h1>
      </div>
      <ul className="grid gap-x-4 gap-y-4 px-6 pt-6 text-sm sm:grid-cols-2 sm:px-8 sm:text-base">
        <li className="flex items-center gap-3">
          <CalendarClock aria-hidden="true" className="size-5 shrink-0 text-text-muted" />
          <time dateTime={data.starts_at}>
            {formatTimeRange(data.starts_at, data.ends_at, locale)}
          </time>
        </li>
        {data.area_name && (
          <li className="flex items-center gap-3">
            <MapPin aria-hidden="true" className="size-5 shrink-0 text-text-muted" />{" "}
            {data.area_name}
          </li>
        )}
        <li className="flex items-center gap-3">
          <Users aria-hidden="true" className="size-5 shrink-0 text-text-muted" />
          {t("activity:side.going", { confirmed: data.occupied, max: data.max_players })}
        </li>
        <li className="flex items-center gap-3">
          <Wallet aria-hidden="true" className="size-5 shrink-0 text-text-muted" />
          {formatPrice(data.fee_minor_units, data.currency) ?? t("activity:side.free")}
        </li>
      </ul>
    </>
  );
}

export function SharePreviewPage({ slug }: { slug: string }) {
  const { t } = useAppTranslation();
  const capturing = useCaptureInvite();
  const session = useSession();
  const preview = useSharePreview(slug);
  const data = preview.data;
  const pendingInvite = currentInvite(slug, session.data?.id);
  const next = shareJoinPath(slug);

  return (
    <div className="mx-auto flex min-h-dvh max-w-2xl flex-col gap-8 p-4 sm:gap-12 sm:px-8 sm:py-8">
      <header>
        <Link to="/" className="font-display text-2xl font-bold tracking-tight">
          {BRAND_NAME}
        </Link>
      </header>
      <main aria-label={t("activity:share.preview")}>
        {(!data || data.unlisted) && <meta name="robots" content="noindex" />}
        {capturing || preview.isPending || session.isPending ? (
          <p role="status">{t("common:loading")}</p>
        ) : preview.isError ? (
          <div className="flex flex-col items-start gap-3">
            <p role="alert">{t("activity:share.failed")}</p>
            <Button variant="outline" onClick={() => void preview.refetch()}>
              {t("common:retry")}
            </Button>
          </div>
        ) : (
          <GlassSurface className="overflow-hidden rounded-2xl">
            {data ? (
              <PreviewFields data={data} />
            ) : (
              <div className="flex flex-col gap-3 px-6 pt-6 sm:px-8 sm:pt-8">
                <h1 className="font-display text-2xl font-bold tracking-tight">
                  {t("activity:share.unavailable")}
                </h1>
                <p className="text-text-muted">
                  {t(pendingInvite ? "activity:share.pending" : "activity:share.unavailableHint")}
                </p>
              </div>
            )}
            {(data || pendingInvite) && (
              <div className="flex flex-wrap gap-3 px-6 py-6 sm:px-8 sm:py-8">
                {session.data ? (
                  <Button asChild>
                    <Link to={next}>{t("activity:share.continue")}</Link>
                  </Button>
                ) : (
                  <>
                    <Button asChild>
                      <Link to={loginPath(next)}>{t("activity:share.signIn")}</Link>
                    </Button>
                    <Button asChild variant="outline">
                      <Link to={`/signup?next=${encodeURIComponent(next)}`}>
                        {t("activity:share.create")}
                      </Link>
                    </Button>
                  </>
                )}
              </div>
            )}
            {!data && !pendingInvite && <div className="pb-6 sm:pb-8" />}
          </GlassSurface>
        )}
      </main>
    </div>
  );
}
