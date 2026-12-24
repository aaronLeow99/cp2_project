import { Waiting } from "../../../components/common/Waiting";
import { Skeleton } from "../../../components/ui/skeleton";

/** The activity panel before its code or its data are here. */
export function ActivityPanelSkeleton({ onRetry }: { onRetry?: () => void }) {
  return (
    <Waiting onRetry={onRetry}>
      <Skeleton className="aspect-video max-h-[30dvh] w-full rounded-none" />
      <div className="flex flex-col gap-4 p-5">
        <Skeleton className="h-6 w-28 rounded-full" />
        <Skeleton className="h-8 w-3/4" />
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-12 w-full" />
      </div>
    </Waiting>
  );
}
