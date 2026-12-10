import { useInfiniteQuery } from "@tanstack/react-query";
import { useState } from "react";

import { activityKeys, listRoster } from "../api";

export function ActivityRoster({
  activityId,
  organiserId,
}: {
  activityId: string;
  organiserId: string;
}) {
  const [open, setOpen] = useState(false);
  const roster = useInfiniteQuery({
    queryKey: activityKeys.roster(organiserId, activityId),
    queryFn: ({ pageParam, signal }) => listRoster(activityId, pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    enabled: open,
  });
  const rows = roster.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <section className="organiser-panel roster-panel" aria-labelledby="roster-heading">
      <div className="organiser-section-heading">
        <h2 id="roster-heading">RSVP roster</h2>
        <button
          type="button"
          className="organiser-button secondary-button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? "Hide roster" : "View roster"}
        </button>
      </div>
      {open && (
        <>
          {roster.isPending && <p role="status">Loading roster…</p>}
          {roster.isError && (
            <p className="organiser-alert" role="alert">
              {roster.error.message}
            </p>
          )}
          {roster.isSuccess && rows.length === 0 && (
            <p className="organiser-empty">No RSVPs yet.</p>
          )}
          {rows.length > 0 && (
            <ul className="roster-rows">
              {rows.map((row) => (
                <li key={row.id}>
                  <strong>{row.display_name}</strong>
                  <span>{row.status}</span>
                  {row.status === "offered" && row.offer_expires_at && (
                    <time dateTime={row.offer_expires_at}>
                      Until {new Date(row.offer_expires_at).toLocaleString()}
                    </time>
                  )}
                </li>
              ))}
            </ul>
          )}
          <div className="roster-actions">
            {roster.hasNextPage && (
              <button
                type="button"
                className="organiser-button secondary-button"
                disabled={roster.isFetching}
                onClick={() => {
                  void roster.fetchNextPage();
                }}
              >
                Load more
              </button>
            )}
            {!roster.isPending && (
              <button
                type="button"
                className="organiser-button secondary-button"
                disabled={roster.isFetching}
                onClick={() => {
                  void roster.refetch();
                }}
              >
                Refresh roster
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
}
