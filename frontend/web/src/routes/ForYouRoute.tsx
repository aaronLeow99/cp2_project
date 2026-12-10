import { ChevronDown, MapPin, Plus, Search, Sparkles } from "lucide-react";
import { useId, useState, type ComponentProps, type ReactNode } from "react";
import { Input } from "../components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../components/ui/tabs";
import { Tooltip, TooltipContent, TooltipTrigger } from "../components/ui/tooltip";
import { cn } from "../lib/cn";
import { useAppTranslation } from "../lib/i18n";

/**
 * / (signed in): For You, following the layout sample's For You screen. A skeleton until the
 * recommendations feed (T-W2): search and region are shown but not yet usable, only the For You
 * tab is live, and both columns show empty states. No sample data.
 */

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

/** A focusable control with no feature behind it yet: pressing it explains "Coming soon". */
function Soon({
  children,
  className,
  side = "bottom",
}: {
  children: ReactNode;
  className?: string;
  side?: ComponentProps<typeof TooltipContent>["side"];
}) {
  const { t } = useAppTranslation();
  const [hint, setHint] = useState(false);
  return (
    <Tooltip open={hint} onOpenChange={setHint}>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-disabled="true"
          onClick={() => setHint(true)}
          className={cn("cursor-not-allowed", FOCUS, className)}
        >
          {children} <span className="sr-only">{t("common:comingSoon")}</span>
        </button>
      </TooltipTrigger>
      <TooltipContent side={side}>{t("common:comingSoon")}</TooltipContent>
    </Tooltip>
  );
}

// relative: keeps each tab's sr-only text inside the scrolling tab list (it widened the page).
const TAB =
  "relative h-12 shrink-0 rounded-none px-5 text-base font-medium whitespace-nowrap data-[state=active]:bg-transparent data-[state=active]:font-semibold data-[state=active]:shadow-[inset_0_-3px_0_var(--primary)]";

export function ForYouRoute() {
  const { t } = useAppTranslation();
  const soonId = useId();
  return (
    <div className="flex flex-col gap-5">
      <h1 className="sr-only">{t("nav:forYou")}</h1>
      <span id={soonId} className="sr-only">
        {t("common:comingSoon")}
      </span>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-[1_1_320px]">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-text-muted"
          />
          <Input
            type="search"
            disabled
            aria-label={t("home:search.label")}
            aria-describedby={soonId}
            placeholder={t("home:search.placeholder")}
            className="pl-12"
          />
        </div>
        <Soon className="flex h-12 items-center gap-2 rounded-full border border-input bg-surface px-5 text-sm font-semibold text-text md:h-11 [&_svg]:size-4">
          <MapPin aria-hidden="true" />
          {t("home:region")}
          <ChevronDown aria-hidden="true" />
        </Soon>
      </div>

      <div className="flex flex-col gap-8 xl:grid xl:grid-cols-[minmax(0,1fr)_20rem] xl:items-start">
        {/* One live tab until the feed exists; the active tab moves into the URL with T-W2. */}
        <Tabs value="forYou">
          <TabsList
            aria-label={t("home:tabs.label")}
            className="flex w-full gap-1 overflow-x-auto rounded-none border-b border-border bg-transparent p-0"
          >
            <TabsTrigger value="forYou" className={TAB}>
              {t("nav:forYou")}
            </TabsTrigger>
            {(["nearby", "thisWeekend", "free"] as const).map((key) => (
              <TabsTrigger key={key} value={key} disabled className={TAB}>
                {t(`home:tabs.${key}`)} <span className="sr-only">{t("common:comingSoon")}</span>
              </TabsTrigger>
            ))}
          </TabsList>
          <TabsContent value="forYou" className="mt-8">
            <div className="flex flex-col items-center gap-3 rounded-xl border border-border bg-surface-muted px-6 py-16 text-center">
              <Sparkles aria-hidden="true" className="size-8 text-text-muted" />
              <p className="text-text-muted">{t("home:empty")}</p>
            </div>
          </TabsContent>
        </Tabs>

        {/* Right rail (web_architecture section 8): from 1280 px only. */}
        <aside className="hidden flex-col gap-4 xl:flex">
          <section className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-5">
            <h2 className="font-display text-lg font-semibold">{t("home:next.title")}</h2>
            <p className="text-sm text-text-muted">{t("home:next.empty")}</p>
          </section>
          <section className="flex flex-col gap-2 rounded-xl border-brand-panel-edge bg-brand-panel p-5 text-brand-panel-fg dark:border">
            <h2 className="font-display text-lg font-semibold">{t("home:short.title")}</h2>
            <p className="text-sm text-brand-panel-muted">{t("home:short.body")}</p>
            <Soon
              side="top"
              className="mt-1 flex h-10 items-center gap-2 self-start rounded-full bg-brand-panel-fg px-5 text-sm font-semibold text-brand-panel opacity-50 [&_svg]:size-4"
            >
              <Plus aria-hidden="true" />
              {t("home:short.action")}
            </Soon>
          </section>
        </aside>
      </div>
    </div>
  );
}
