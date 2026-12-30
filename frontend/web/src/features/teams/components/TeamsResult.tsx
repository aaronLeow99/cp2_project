import { matchLocale } from "@gatherx/i18n/metadata";
import { useEffect, useId, useRef } from "react";
import { flushSync } from "react-dom";
import { Button } from "../../../components/ui/button";
import { Select } from "../../../components/ui/input";
import { Label } from "../../../components/ui/label";
import { Segmented } from "../../../components/ui/segmented";
import { notify } from "../../../components/ui/toast";
import { useAppTranslation } from "../../../lib/i18n";
import { usePersonName } from "../../../lib/person-name";
import {
  resultCloses,
  sameResult,
  TWO_TEAM_RESULTS,
  twoTeamResult,
  type TeamList,
} from "../../../lib/schemas";
import { formatDateTime, formatOrdinal } from "../../../lib/time";
import type { Activity } from "../../activities/api";
import { teamsError } from "../api";
import type { TeamsWorkbench } from "../hooks/useTeamsWork";

const CLOSED = "activity:teams.errors.resultClosed";

/**
 * The result on the Teams tab (ADR 0030 decision 8): who won, or with three teams and more a place
 * for each. The host can enter, change and clear it until 24 hours after the end; from then on this
 * only says that it is final. Nothing here says what a result is used for (INV-31).
 */
export function TeamsResult({
  activity,
  bench,
  list,
  teams,
  open,
}: {
  activity: Activity;
  /** From `useTeamsWork` on the page, which keeps it while another tab is open. */
  bench: TeamsWorkbench;
  list: TeamList;
  /** The confirmed teams of the list. */
  teams: NonNullable<TeamList["teams"]>;
  /** Whether the result can still be entered, changed or cleared. */
  open: boolean;
}) {
  const { t, i18n } = useAppTranslation();
  const name = usePersonName();
  const ids = useId();
  const { suggest, confirm, result, busy, picked, setPicked } = bench;
  const heading = useRef<HTMLHeadingElement>(null);
  /** Whether the focus is in the form, which goes away when the time is over. */
  const inside = useRef(false);
  useEffect(() => {
    if (open || !inside.current) return;
    inside.current = false;
    heading.current?.focus();
  }, [open]);

  const locale = matchLocale(i18n.languages);
  const date = formatDateTime(resultCloses(activity.ends_at), locale);
  const saved = list.places ?? null;
  // What was picked for other teams says nothing about these.
  const places =
    picked?.version === list.version ? picked.places : (saved ?? teams.map(() => null));
  const complete = places.filter((place) => place !== null);
  const all = complete.length === teams.length;
  const changed = all && !sameResult(complete, saved);
  // Nothing of it is left to save, so from here on the server's answer counts.
  const settled = !!picked && all && !changed;
  useEffect(() => {
    if (settled) setPicked(undefined);
  }, [settled, setPicked]);
  const asked = result.variables?.places ?? null;
  // Not when the answer got lost and the request did arrive: the result is as the host wanted it.
  const failed = result.isError && !sameResult(asked, saved);
  const reason = teamsError(result.error);

  function pick(next: (number | null)[]) {
    if (busy) return;
    result.reset();
    setPicked({ version: list.version, places: next });
  }

  function send(next: number[] | null) {
    if (busy) return;
    suggest.reset();
    confirm.reset();
    result.mutate(
      { version: list.version, places: next },
      {
        onSuccess: () => {
          notify(
            "success",
            t(next ? "activity:teams.result.saved" : "activity:teams.result.cleared"),
          );
          // The button that did this is off now, or gone.
          flushSync(() => setPicked(undefined));
          heading.current?.focus();
        },
      },
    );
  }

  const error = failed && (open || reason === CLOSED) && (
    <p role="alert" className="text-body text-danger">
      {t(reason)}
    </p>
  );
  return (
    <section aria-labelledby={`${ids}-title`} className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <h2
          ref={heading}
          id={`${ids}-title`}
          tabIndex={-1}
          className="text-h2 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
        >
          {t("activity:teams.result.title")}
        </h2>
        {!open && error}
        <p role="status" className="text-body text-text-muted">
          {t(
            open
              ? "activity:teams.result.until"
              : saved
                ? "activity:teams.result.final"
                : "activity:teams.result.missed",
            { date },
          )}
        </p>
      </div>
      {open && (
        <form
          className="flex flex-col items-start gap-4 rounded-lg border border-border bg-surface p-4"
          onFocus={() => {
            inside.current = true;
          }}
          onBlur={() => {
            inside.current = false;
          }}
          onSubmit={(event) => {
            event.preventDefault();
            if (changed) send(complete);
          }}
        >
          {teams.length === 2 ? (
            <Segmented
              legend={t("activity:teams.result.who")}
              name={`${ids}-who`}
              value={twoTeamResult(places) ?? ""}
              options={[
                { value: "first", label: t("activity:teams.result.won", { number: 1 }) },
                { value: "second", label: t("activity:teams.result.won", { number: 2 }) },
                { value: "draw", label: t("activity:teams.result.draw") },
              ]}
              onChange={(value) => pick([...TWO_TEAM_RESULTS[value]])}
            />
          ) : (
            <fieldset
              aria-describedby={`${ids}-draw`}
              className="flex w-full max-w-lg min-w-0 flex-col gap-3"
            >
              <legend className="text-label">{t("activity:teams.result.places")}</legend>
              <p id={`${ids}-draw`} className="text-body text-text-muted">
                {t("activity:teams.result.placesHint")}
              </p>
              {teams.map(({ team_no, members }, team) => (
                <div key={team_no} className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <Label htmlFor={`${ids}-${team}`}>
                      {t("activity:teams.team", { number: team_no })}
                    </Label>
                    <p
                      id={`${ids}-${team}-people`}
                      className="line-clamp-2 text-body wrap-anywhere text-text-muted"
                    >
                      {members
                        .map((person) => name(person.display_name, person.is_deleted))
                        .join(", ") || t("activity:teams.empty")}
                    </p>
                  </div>
                  <Select
                    id={`${ids}-${team}`}
                    aria-describedby={`${ids}-${team}-people`}
                    className="w-40 shrink-0"
                    value={places[team] ?? ""}
                    onChange={(event) =>
                      pick(
                        places.map((place, other) =>
                          other === team ? Number(event.target.value) : place,
                        ),
                      )
                    }
                  >
                    <option value="" disabled>
                      {t("activity:create.choose")}
                    </option>
                    {teams.map((_, index) => (
                      <option key={index} value={index + 1}>
                        {t("activity:teams.result.place", {
                          place: formatOrdinal(index + 1, locale),
                        })}
                      </option>
                    ))}
                  </Select>
                </div>
              ))}
            </fieldset>
          )}
          <p id={`${ids}-save`} className="text-body text-text-muted">
            {t(
              changed
                ? "activity:teams.result.saveHint"
                : all
                  ? "activity:teams.result.shown"
                  : teams.length === 2
                    ? "activity:teams.result.chooseWinner"
                    : "activity:teams.result.choosePlaces",
            )}
          </p>
          {error}
          <div className="flex flex-wrap gap-3">
            <Button
              type="submit"
              disabled={!changed}
              aria-busy={(result.isPending && asked !== null) || undefined}
              aria-describedby={`${ids}-save`}
            >
              {t("activity:teams.result.save")}
            </Button>
            {saved && (
              <Button
                type="button"
                variant="outline"
                aria-busy={(result.isPending && asked === null) || undefined}
                onClick={() => send(null)}
              >
                {t("activity:teams.result.clear")}
              </Button>
            )}
          </div>
          {saved && new Date().getTime() < Date.parse(activity.ends_at) && (
            <p className="text-body text-text-muted">{t("activity:teams.result.locksTeams")}</p>
          )}
        </form>
      )}
    </section>
  );
}
