import { createElement, useId, useMemo, type CSSProperties } from "react";
import { CLUSTER_HEIGHT, CLUSTER_WIDTH, starCluster, starDust } from "../../lib/stars";
import { categoryIcon } from "./category-visual";

/*
 * The star drawings of the activity card. Only card-stars.ts loads this file, on demand: importing it
 * directly would put it back into the first download of every page.
 */

/**
 * The photo's place while an activity has none (ui-spec 7.2): a star cluster drawn from the
 * activity id, on black in dark theme and as the negative in light theme. The light at its centre is
 * the level gold (`--level`, set by the card) and carries the category icon, or nothing (`null`).
 * Decoration: the card says the category and the level in words. A page holds many of these, so each
 * layer of stars is one path, nothing in it has its own opacity or transform, and the pointer passes
 * through it.
 */
export function ActivityPlaceholder({
  seed,
  icon,
}: {
  seed: string;
  icon: string | null | undefined;
}) {
  const cluster = useMemo(() => starCluster(seed), [seed]);
  const haze = useId();
  const [x, y] = [cluster.x * CLUSTER_WIDTH, cluster.y * CLUSTER_HEIGHT];
  // Computed places: every activity has its own.
  const place = {
    "--light-x": `${cluster.x * 100}%`,
    "--light-y": `${cluster.y * 100}%`,
  } as CSSProperties;
  return (
    <div
      aria-hidden="true"
      data-placeholder
      className="cluster-light pointer-events-none absolute inset-0 bg-sky text-sky-star"
      style={place}
    >
      <svg
        viewBox={`0 0 ${CLUSTER_WIDTH} ${CLUSTER_HEIGHT}`}
        preserveAspectRatio="xMidYMid slice"
        className="absolute inset-0 size-full overflow-visible"
        fill="none"
        strokeLinecap="round"
      >
        <radialGradient
          id={haze}
          gradientUnits="userSpaceOnUse"
          cx={0}
          cy={0}
          r={1}
          gradientTransform={`translate(${x} ${y}) rotate(${cluster.tilt}) scale(150 ${85 * cluster.flat})`}
        >
          <stop stopColor="var(--level)" stopOpacity={0.44} />
          <stop offset="0.5" stopColor="var(--level)" stopOpacity={0.16} />
          <stop offset="1" stopColor="var(--level)" stopOpacity={0} />
        </radialGradient>
        <rect width={CLUSTER_WIDTH} height={CLUSTER_HEIGHT} fill={`url(#${haze})`} />
        {cluster.stars.map(({ path, width, opacity }) => (
          <path
            key={width}
            d={path}
            stroke="currentColor"
            strokeWidth={width}
            strokeOpacity={opacity}
          />
        ))}
        <path d={cluster.golden} className="stroke-(--level)" strokeWidth={1.8} />
        <path d={cluster.spikes} stroke="currentColor" strokeWidth={0.6} strokeOpacity={0.7} />
      </svg>
      {icon !== null && (
        <div className="absolute top-(--light-y) left-(--light-x) -mt-3.5 -ml-3.5 text-on-level">
          {createElement(categoryIcon(icon), { className: "size-7" })}
        </div>
      )}
    </div>
  );
}

/** Star dust over the card's info area, in the level gold at 6% (ui-spec 3.1). */
export function StarDust({ seed }: { seed: string }) {
  const dust = useMemo(() => starDust(seed), [seed]);
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      fill="none"
      strokeLinecap="round"
      className="pointer-events-none absolute inset-0 size-full overflow-visible stroke-(--level)"
      strokeOpacity={0.06}
    >
      <path d={dust.fine} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
      <path d={dust.coarse} strokeWidth={3} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
