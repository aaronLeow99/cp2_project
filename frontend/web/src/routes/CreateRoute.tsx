import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { SkeletonRows, Waiting } from "../components/common/Waiting";
import { Button } from "../components/ui/button";
import { getActivity, useCategories } from "../features/activities/api";
import { useSession } from "../features/auth/api";
import { isCurrentAccount, privateKey } from "../features/auth/session-cache";
import { useVenues, type Venue } from "../features/create/api";
import { CreatePage } from "../features/create/components/CreatePage";
import {
  EMPTY_VALUES,
  readDraft,
  withDraftLock,
  writeDraft,
  type LocalDraft,
} from "../features/create/draft";
import type { Profile } from "../lib/api";
import { useAppTranslation } from "../lib/i18n";

/**
 * /create (T-W3.01): a verified account creates and publishes an activity. The page keeps one
 * draft per account on the device, so it waits for the signed-in profile; `key` starts afresh
 * if the account changes.
 */
export function CreateRoute() {
  const session = useSession();
  const [params] = useSearchParams();
  if (!session.data) return null;
  const source = params.get("from");
  if (source)
    return (
      <HostAgain key={`${session.data.id}:${source}`} profile={session.data} source={source} />
    );
  return <CreatePage key={session.data.id} profile={session.data} />;
}

function HostAgain({ profile, source }: { profile: Profile; source: string }) {
  const { t } = useAppTranslation();
  const navigate = useNavigate();
  const client = useQueryClient();
  const template = useQuery({
    queryKey: privateKey(profile.id, "host-again", source),
    queryFn: ({ signal }) => getActivity(source, signal),
    refetchOnMount: "always",
  });
  const categories = useCategories();
  const activity = template.data;
  const [existing, setExisting] = useState(() => readDraft(profile.id));
  const [fallback, setFallback] = useState<LocalDraft>();
  const [failed, setFailed] = useState(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const allowed =
    !template.isFetching &&
    !template.isError &&
    activity?.organiser_id === profile.id &&
    activity.viewer?.role === "host" &&
    activity.status !== "draft";
  const activeCategory = categories.data?.some(({ id }) => id === activity?.category_id);
  const sourceVenue = allowed ? activity.venue : undefined;
  const sourceArea = sourceVenue?.id ? sourceVenue.area_id : "";
  const venues = useVenues(profile.id, sourceArea, true);
  const checkingVenue = Boolean(sourceArea && (venues.isPending || venues.isFetching));
  const ownedVenue = venues.isSuccess
    ? venues.data.find(({ id }) => id === sourceVenue?.id)
    : undefined;

  const startFresh = useCallback(
    (
      expected: LocalDraft | null,
      item: NonNullable<typeof activity>,
      keepCategory: boolean,
      venue: Venue | undefined,
    ) => {
      return withDraftLock(profile.id, async () => {
        if (!mounted.current || !isCurrentAccount(client, profile.id)) return;
        const current = readDraft(profile.id);
        if (
          JSON.stringify(current) !== JSON.stringify(expected) ||
          current?.request ||
          current?.server ||
          current?.pending
        ) {
          setExisting(current);
          return;
        }
        const draft: LocalDraft = {
          draftId: crypto.randomUUID(),
          values: {
            ...EMPTY_VALUES,
            title: item.title,
            description: item.description ?? "",
            category_id: keepCategory ? item.category_id : "",
            visibility: item.visibility,
            area_id: venue?.area_id ?? "",
            venue_id: venue?.id ?? "",
            venue: venue?.name ?? "",
            address: venue?.address ?? "",
          },
        };
        writeDraft(profile.id, draft);
        if (readDraft(profile.id)?.draftId === draft.draftId)
          void navigate("/create", { replace: true });
        else setFallback(draft);
      }).catch(() => {
        if (mounted.current) setFailed(true);
      });
    },
    [client, navigate, profile.id],
  );

  useEffect(() => {
    if (
      !allowed ||
      !activity ||
      categories.isPending ||
      checkingVenue ||
      existing ||
      fallback ||
      failed
    )
      return;
    void startFresh(null, activity, !!activeCategory, ownedVenue);
  }, [
    allowed,
    activity,
    activeCategory,
    categories.isPending,
    checkingVenue,
    ownedVenue,
    existing,
    fallback,
    failed,
    startFresh,
  ]);

  if (fallback) return <CreatePage profile={profile} initialDraft={fallback} />;
  if (
    template.isFetching ||
    template.isPending ||
    categories.isPending ||
    checkingVenue ||
    (allowed && !existing && !failed)
  ) {
    return (
      <Waiting
        onRetry={() => {
          if (template.isPending || template.isFetching) void template.refetch();
          if (categories.isPending) void categories.refetch();
        }}
      >
        <SkeletonRows count={4} className="h-24 rounded-lg" />
      </Waiting>
    );
  }
  const locked = existing?.server || existing?.request || existing?.pending;
  return (
    <section className="grid justify-items-start gap-3">
      <h1 className="text-h1">{t("activity:create.heading")}</h1>
      <p role={failed || !allowed ? "alert" : undefined}>
        {t(
          failed || !allowed
            ? "activity:create.templateUnavailable"
            : locked
              ? "activity:create.templateLocked"
              : "activity:create.templateConflict",
        )}
      </p>
      <div className="flex flex-wrap gap-3">
        <Button asChild variant="outline">
          <Link to="/create" replace>
            {t("activity:create.continueDraft")}
          </Link>
        </Button>
        {allowed && activity && existing && !locked && (
          <Button
            type="button"
            onClick={() => void startFresh(existing, activity, !!activeCategory, ownedVenue)}
          >
            {t("activity:create.replaceDraft")}
          </Button>
        )}
      </div>
    </section>
  );
}
