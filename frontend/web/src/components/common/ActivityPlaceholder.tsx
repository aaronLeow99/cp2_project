import { createElement, useMemo, type CSSProperties } from "react";
import { CLUSTER_HEIGHT, CLUSTER_WIDTH, starCluster } from "../../lib/stars";
import { categoryIcon } from "./category-visual";

/**
 * The photo's place while an activity has none (ui-spec 7.2): a star cluster drawn from the
 * activity id, on black in dark theme and as the negative in light theme. The light at its centre is
 * the level gold (`--level`, set by the card) and carries the category icon. Decoration: the card
 * says the category and the level in words.
 */
export function ActivityPlaceholder({ seed, icon }: { seed: string; icon: string | undefined }) {
  const cluster = useMemo(() => starCluster(seed), [seed]);
  // Computed places, not a choice of size: every activity has its own.
  const centre: CSSProperties = { left: `${cluster.x * 100}%`, top: `${cluster.y * 100}%` };
  return (
    <div
      aria-hidden="true"
      data-placeholder
      className="absolute inset-0 overflow-hidden bg-sky text-sky-star"
    >
      <div
        className="cluster-haze absolute h-9/10 w-9/10"
        style={{
          ...centre,
          transform: `translate(-50%, -50%) rotate(${cluster.tilt}deg) scaleY(${cluster.flat})`,
        }}
      />
      <svg
        viewBox={`0 0 ${CLUSTER_WIDTH} ${CLUSTER_HEIGHT}`}
        preserveAspectRatio="xMidYMid slice"
        className="absolute inset-0 size-full"
        fill="none"
        strokeLinecap="round"
      >
        {cluster.stars.map(({ path, width, opacity }) => (
          <path key={width} d={path} stroke="currentColor" strokeWidth={width} opacity={opacity} />
        ))}
        <path d={cluster.golden} className="stroke-(--level)" strokeWidth={1.8} />
        <path d={cluster.spikes} stroke="currentColor" strokeWidth={0.6} opacity={0.7} />
      </svg>
      <div
        className="cluster-light absolute flex size-32 sm:size-40 -translate-1/2 items-center justify-center text-on-level"
        style={centre}
      >
        {createElement(categoryIcon(icon), { className: "size-7" })}
      </div>
    </div>
  );
}
