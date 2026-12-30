import { useState } from "react";
import { cn } from "../../lib/cn";
import { useCardStars } from "./card-stars";

/**
 * A host's photo, over whatever is behind it: it fades in once it is there (ui-spec 3.7). It is
 * decoration, so it has no text and the pointer passes through it. `onFail` hears that it cannot be
 * shown, for example because the host has just removed it. `data-photo` says that it shows.
 */
export function FadingPhoto({ url, onFail }: { url: string; onFail: () => void }) {
  const [ready, setReady] = useState(false);
  return (
    <img
      // Seen a moment ago, as on the card that opened this panel: it is there without a fade.
      ref={(image) => {
        if (image?.complete && image.naturalWidth > 0) setReady(true);
      }}
      src={url}
      alt=""
      loading="lazy"
      decoding="async"
      data-photo={ready ? "" : undefined}
      onLoad={() => setReady(true)}
      onError={onFail}
      className={cn(
        "photo-fade pointer-events-none absolute inset-0 size-full object-cover",
        !ready && "opacity-0",
      )}
    />
  );
}

/**
 * The picture at the top of an activity (ui-spec 7.2): the host's photo over star dust, or the star
 * cluster drawn from the activity's id when there is none or it cannot be shown. It fills its place,
 * which is `relative` and sets `--level`.
 */
export function ActivityPhoto({
  url,
  seed,
  icon,
}: {
  url: string | null | undefined;
  /** The activity's id. */
  seed: string;
  /** The category's, in the middle of the star cluster; `null` for none. */
  icon: string | null | undefined;
}) {
  const stars = useCardStars();
  // By address, so that another photo is tried again.
  const [failed, setFailed] = useState<string>();
  if (!url || url === failed) {
    return stars && <stars.ActivityPlaceholder seed={seed} icon={icon} />;
  }
  return (
    <>
      {stars && <stars.StarDust seed={seed} />}
      <FadingPhoto key={url} url={url} onFail={() => setFailed(url)} />
    </>
  );
}
