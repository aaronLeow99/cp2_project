import { useMutation } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import {
  ActivityRequestError,
  changeStatus,
  createActivity,
  editActivity,
  getActivity,
  useCategories,
  type Activity,
  type Venue,
} from "../api";
import { VenueMap, type Point } from "./VenueMap";

const localTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

function localInput(value: string): string {
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

function asTimestamp(value: string, previous?: string): string {
  if (previous && localInput(previous) === value) return previous;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime()) || localInput(date.toISOString()) !== value) {
    throw new Error("Enter a valid local date and time.");
  }
  return date.toISOString();
}

type EditorProps = {
  activity: Activity | null;
  venues: Venue[];
  onSaved: (activity: Activity, notice: string) => void;
  onClose: () => void;
};

export function ActivityEditor({ activity, venues, onSaved, onClose }: EditorProps) {
  const [venueChoice, setVenueChoice] = useState(activity?.venue.id ?? "new");
  const [latitude, setLatitude] = useState("");
  const [longitude, setLongitude] = useState("");
  const [dirty, setDirty] = useState(!activity);
  const [formError, setFormError] = useState("");
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const categoryQuery = useCategories();
  const categories = categoryQuery.data?.filter((category) => category.is_pilot);

  const mutation = useMutation({
    mutationFn: ({ run }: { run: () => Promise<Activity>; notice: string }) => run(),
    onSuccess: (saved, { notice }) => onSaved(saved, notice),
  });
  const busy = mutation.isPending;
  const editable = !activity || activity.status === "draft" || activity.status === "published";
  const error = mutation.error;
  const stale = error instanceof ActivityRequestError && error.code === "STALE_ACTIVITY_VERSION";
  const creatingVenue = venueChoice === "new";
  const existing = venues.find((venue) => venue.id === venueChoice);
  const enteredPoint =
    latitude.trim() &&
    longitude.trim() &&
    Math.abs(Number(latitude)) <= 90 &&
    Math.abs(Number(longitude)) <= 180
      ? { latitude: Number(latitude), longitude: Number(longitude) }
      : null;
  const point = creatingVenue ? enteredPoint : (existing ?? null);

  function pickVenue(coordinates: Point) {
    if (busy || stale) return;
    setLatitude(String(coordinates.latitude));
    setLongitude(String(coordinates.longitude));
    setDirty(true);
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !editable || stale) return;
    setFormError("");
    if (!categories) {
      setFormError("Categories have not loaded yet. Retry loading them, then save.");
      return;
    }
    const data = new FormData(event.currentTarget);
    const value = (key: string) => String(data.get(key) ?? "");
    try {
      const body = {
        title: value("title").trim(),
        description: value("description"),
        category_id: value("category"),
        starts_at: asTimestamp(value("starts"), activity?.starts_at),
        ends_at: asTimestamp(value("ends"), activity?.ends_at),
        min_players: Number(value("minPlayers")),
        max_players: Number(value("maxPlayers")),
        waitlist_capacity: Number(value("waitlist")),
        fee_minor_units: Number(value("fee")),
        currency: value("currency").toUpperCase(),
        skill_min: Number(value("minSkill")),
        skill_max: Number(value("maxSkill")),
      };
      if (
        Date.parse(body.ends_at) <= Date.parse(body.starts_at) ||
        body.min_players > body.max_players ||
        body.skill_min > body.skill_max
      ) {
        throw new Error("Check the end time, player limits and skill range.");
      }
      if (activity) {
        mutation.mutate({
          run: () =>
            editActivity(activity.id, {
              ...body,
              version: activity.version,
              venue_id: venueChoice,
            }),
          notice: "Changes saved.",
        });
      } else {
        if (creatingVenue && !enteredPoint) throw new Error("Choose or enter a venue location.");
        const venue =
          creatingVenue && enteredPoint
            ? { venue: { ...enteredPoint, name: value("venueName"), address: value("address") } }
            : { venue_id: venueChoice };
        mutation.mutate({
          run: () => createActivity({ ...body, ...venue }),
          notice: "Draft created.",
        });
      }
    } catch (failure) {
      setFormError(failure instanceof Error ? failure.message : "Could not read the form.");
    }
  }

  const disabled = !editable || busy || stale;
  return (
    <section className="organiser-panel activity-editor" aria-labelledby="editor-title">
      <div className="organiser-section-heading">
        <div>
          <h2 id="editor-title">{activity ? "Activity details" : "New activity"}</h2>
          {activity && (
            <span className={`activity-status status-${activity.status}`}>{activity.status}</span>
          )}
        </div>
        <button
          type="button"
          className="organiser-button secondary-button"
          onClick={onClose}
          disabled={busy}
        >
          Close
        </button>
      </div>
      {stale && activity ? (
        <div className="organiser-alert" role="alert">
          <p>This activity changed. Loading the latest version will discard your unsaved edits.</p>
          <button
            type="button"
            className="organiser-button secondary-button"
            disabled={busy}
            onClick={() =>
              mutation.mutate({
                run: () => getActivity(activity.id),
                notice: "Latest version loaded.",
              })
            }
          >
            Load latest version
          </button>
        </div>
      ) : (
        error && (
          <p className="organiser-alert" role="alert">
            {error.message}
          </p>
        )
      )}
      {formError && (
        <p className="organiser-alert" role="alert">
          {formError}
        </p>
      )}
      <form onSubmit={save} onChange={() => setDirty(true)} aria-busy={busy}>
        <fieldset disabled={disabled} className="activity-fields">
          <legend className="organiser-fieldset-title">Activity</legend>
          <label>
            Title
            <input name="title" defaultValue={activity?.title} required />
          </label>
          <label>
            Category
            {/* Remount when the options arrive so defaultValue selects the current category. */}
            <select
              key={categories ? "loaded" : "pending"}
              name="category"
              defaultValue={activity?.category_id ?? ""}
              disabled={!categories}
              required
            >
              <option value="" disabled>
                {categories
                  ? "Choose a category"
                  : categoryQuery.isError
                    ? "Categories unavailable"
                    : "Loading categories…"}
              </option>
              {categories &&
                activity &&
                !categories.some(({ id }) => id === activity.category_id) && (
                  <option value={activity.category_id}>Current category</option>
                )}
              {categories?.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
          </label>
          {categoryQuery.isError && (
            <p className="span-two organiser-alert" role="alert">
              Could not load categories.{" "}
              <button
                type="button"
                className="organiser-button secondary-button"
                disabled={categoryQuery.isFetching}
                onClick={() => void categoryQuery.refetch()}
              >
                Retry
              </button>
            </p>
          )}
          <label className="span-two">
            Description
            <textarea name="description" defaultValue={activity?.description} rows={3} />
          </label>
          <label>
            Starts
            <input
              type="datetime-local"
              name="starts"
              defaultValue={(activity && localInput(activity.starts_at)) || ""}
              required
            />
          </label>
          <label>
            Ends
            <input
              type="datetime-local"
              name="ends"
              defaultValue={(activity && localInput(activity.ends_at)) || ""}
              required
            />
          </label>
          <p className="organiser-hint span-two">Times are shown in {localTimeZone}.</p>
          <label>
            Minimum players
            <input
              type="number"
              name="minPlayers"
              min={1}
              defaultValue={activity?.min_players ?? 2}
              required
            />
          </label>
          <label>
            Maximum players
            <input
              type="number"
              name="maxPlayers"
              min={1}
              defaultValue={activity?.max_players ?? 8}
              required
            />
          </label>
          <label>
            Waitlist capacity
            <input
              type="number"
              name="waitlist"
              min={0}
              defaultValue={activity?.waitlist_capacity ?? 0}
              required
            />
          </label>
          <label>
            Fee in minor units
            <input
              type="number"
              name="fee"
              min={0}
              defaultValue={activity?.fee_minor_units ?? 0}
              required
            />
          </label>
          <label>
            Currency
            <input
              name="currency"
              pattern="[A-Za-z]{3}"
              maxLength={3}
              defaultValue={activity?.currency ?? "MYR"}
              required
            />
          </label>
          <div className="skill-fields">
            <label>
              Min skill
              <input
                type="number"
                name="minSkill"
                defaultValue={activity?.skill_min ?? 1}
                required
              />
            </label>
            <label>
              Max skill
              <input
                type="number"
                name="maxSkill"
                defaultValue={activity?.skill_max ?? 5}
                required
              />
            </label>
          </div>
        </fieldset>
        <fieldset disabled={disabled} className="activity-fields">
          <legend className="organiser-fieldset-title">Venue</legend>
          <label className="span-two">
            Venue selection
            <select value={venueChoice} onChange={(event) => setVenueChoice(event.target.value)}>
              {!activity && <option value="new">New venue</option>}
              {venues.map((venue) => (
                <option value={venue.id} key={venue.id}>
                  {venue.name} · {venue.address}
                </option>
              ))}
            </select>
          </label>
          {creatingVenue ? (
            <>
              <label>
                Venue name
                <input name="venueName" required />
              </label>
              <label>
                Venue address
                <input name="address" required />
              </label>
              <div className="span-two">
                <p className="organiser-hint">
                  Choose a point on the map or enter its coordinates.
                </p>
                <VenueMap point={point} onPick={disabled ? undefined : pickVenue} />
              </div>
              <label>
                Latitude
                <input
                  type="number"
                  step="any"
                  min={-90}
                  max={90}
                  value={latitude}
                  onChange={(event) => setLatitude(event.target.value)}
                  required
                />
              </label>
              <label>
                Longitude
                <input
                  type="number"
                  step="any"
                  min={-180}
                  max={180}
                  value={longitude}
                  onChange={(event) => setLongitude(event.target.value)}
                  required
                />
              </label>
            </>
          ) : (
            <div className="span-two">
              <VenueMap point={point} />
            </div>
          )}
        </fieldset>
        {editable && (
          <div className="activity-actions">
            <button
              type="submit"
              className="organiser-button main-button"
              disabled={disabled || !dirty}
            >
              {busy ? "Working…" : activity ? "Save changes" : "Save draft"}
            </button>
            {activity?.status === "draft" && (
              <button
                type="button"
                className="organiser-button secondary-button"
                disabled={disabled || dirty}
                onClick={() =>
                  mutation.mutate({
                    run: () => changeStatus(activity, "publish"),
                    notice: "Activity published.",
                  })
                }
              >
                Publish
              </button>
            )}
            {activity && (
              <button
                type="button"
                className="organiser-button danger-button"
                disabled={disabled || dirty}
                onClick={() => setConfirmingCancel(true)}
              >
                Cancel activity
              </button>
            )}
          </div>
        )}
        {activity && confirmingCancel && editable && !dirty && (
          <div className="organiser-alert">
            <p>Cancel this activity? Participants will no longer see it in discovery.</p>
            <div className="activity-actions">
              <button
                type="button"
                className="organiser-button danger-button"
                disabled={disabled}
                onClick={() =>
                  mutation.mutate({
                    run: () => changeStatus(activity, "cancel"),
                    notice: "Activity cancelled.",
                  })
                }
              >
                Confirm cancellation
              </button>
              <button
                type="button"
                className="organiser-button secondary-button"
                disabled={busy}
                onClick={() => setConfirmingCancel(false)}
              >
                Keep activity
              </button>
            </div>
          </div>
        )}
      </form>
    </section>
  );
}
