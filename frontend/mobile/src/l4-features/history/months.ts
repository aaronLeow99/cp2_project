import { toLocalInput } from "@gatherx/i18n/time";

/** Rows in their given order, grouped by the month they start in, in Malaysia time. */
export function byMonth<T extends { starts_at: string }>(rows: readonly T[]): { month: string; rows: T[] }[] {
  const months = new Map<string, T[]>();
  for (const row of rows) {
    const month = toLocalInput(row.starts_at).slice(0, 7);
    months.set(month, [...(months.get(month) ?? []), row]);
  }
  return [...months].map(([month, grouped]) => ({ month, rows: grouped }));
}

type Past = { outcome: string | null; status: string; ends_at: string };

/** What the Joined tab lists: over or cancelled, not hosted by the user, and attended when asked. */
export function participated<T extends Past>(rows: readonly T[], attendedOnly: boolean, now: number): T[] {
  return rows.filter(
    (row) => row.outcome !== "hosted" && (!attendedOnly || row.outcome === "attended") && (row.status === "cancelled" || Date.parse(row.ends_at) <= now),
  );
}
