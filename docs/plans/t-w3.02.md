# T-W3.02 RSVP on the activity page

**Approved, 2026-12-17: the owner accepted every recommendation below (questions 1 to 8),
including the additive API changes and migration 0020.** **Revised 2026-12-17 after the
refined-mono comparison:** question 6 is now *show the position* (below); the place state is a
bottom bar after the prototype's Detail footer, results are toasts (sonner), declining an offer
asks first, leaving the waitlist does not, and the host's Manage stays hidden until T-W3.03.
Base: main `a10c428` (PR #13). Follows T-W3.02 in the web
roadmap, ADRs 0014 and 0015 (O1), system design §§6.3, 7.2, 9 and 11.2, and the T-W2.06
`useViewerRole` hook. Questions for the owner are at the end.

## Goal

From `/a/:slug` a signed-in user can join, join the waitlist, leave (with a confirmation step),
and accept or decline a waitlist offer before its countdown ends. Nothing is optimistic: the page
shows the result only after the server answers. Every RSVP error code has its own message.
The join records where it came from (`source`, optional `impression_id`) for offline RQ1
attribution. `ActivityView` tells the web the viewer's role and allowed actions, which replaces
the interim client-side check from T-W2.06. The frozen Android app keeps working.

## Starting point

- **RSVP endpoints already exist** (T-4.02 to T-4.05):
  - `POST /activities/{id}/rsvps` takes `{version}`, where `version` is the activity version.
  - `POST /rsvps/{id}/accept` and `/cancel` take `{version}`, where `version` is the RSVP version.
  - Join and accept need an `Idempotency-Key` header. Receipts are kept for seven days.
  - `GET /users/me/rsvps?activity_id=` returns the viewer's RSVP.
  - The request models use `extra="forbid"`.
- **State machine (§7.2):**
  - Join gives `confirmed`, or `waitlisted` when there is no free seat. When the waitlist is also
    full, it gives `ACTIVITY_FULL` or `WAITLIST_FULL`.
  - When a seat is released, the oldest eligible waitlisted user is offered it.
  - `RSVP_TIME_CONFLICT` comes from the EXCLUDE constraint.
  - Join needs a verified email, the participant (or legacy organiser) role, and a self-rated
    level inside the activity's range. Someone with no rating is eligible only when the range is
    1 to 5.
- **Host seat (T-W3.01):** the host holds an `is_organiser` RSVP and cannot cancel it
  (`HOST_CANNOT_LEAVE`).
- **Web today:**
  - `useViewerRole` decides host, member, offered, waitlisted or visitor from `organiser_id`
    plus `GET /users/me/rsvps?activity_id=`.
  - `useViewerRoles` gives Explore's tags from one upcoming-RSVPs request.
  - The activity page has no buttons yet.
- **Recommendations:**
  - For You cards carry an `impression_id` only when the user has active research consent (O1).
    Without consent the ID is null and no impression row exists.
  - `recommend` is above `rsvp` in the module layers, so `rsvp` cannot import it.
- **Consent:** consent records live in `users`, which `rsvp` may import. Withdrawing research
  consent calls `ConsentHooks.research_withdrawn`, which deletes the user's recommendation data.

## 1. Join attribution: `source` and `impression_id`

**API (additive):**
- The join body gains two optional fields, in a new `JoinRequest` model that keeps
  `extra="forbid"`:

  ```
  { "version": 3, "source": "for_you", "impression_id": "…uuid…" | null }
  ```

  - `source` is one of `for_you`, `explore`, `search`, `share_link`, `other`. If it is missing,
    it is stored as null ("unknown"), which is what an old Android request gets.
  - `impression_id` may be null or missing.
- Accept and cancel do not change.

**Where it is stored:** on the history row of that join, not on the RSVP.
- New nullable columns `rsvp_status_history.source` and `rsvp_status_history.impression_id`,
  written only on join transitions (none or cancelled → confirmed or waitlisted).
- A re-join reuses the RSVP row (§7.2), so columns on `rsvps` would overwrite the first join's
  attribution. History rows keep every join with its own time, which the 24 h offline
  attribution window needs (§11.2).
- An offer that is accepted later inherits the source of the join that put the user on the
  waitlist.

**`impression_id` is checked, never trusted:**
- It is kept only when an impression row exists for the same user and the same activity.
- Otherwise it is stored as null, and the join still succeeds: a stale or invalid ID never
  blocks a booking.
- Because `rsvp` cannot import `recommend`, the check is a hook (`impression_belongs(session,
  user_id, activity_id, impression_id) -> bool`). `main` wires it, like `ActivityRsvpHooks`.
- The column has a foreign key to `recommendation_impressions` with `ON DELETE SET NULL`. When
  research consent is withdrawn, the impressions are deleted and the link disappears with them.
- `recommend` still never observes RSVP writes (ADR 0014). The link is written by `rsvp` and read
  only by the offline pipeline.

**Web: how the page knows where the user came from.**
- For You, Explore and Search open `/a/:slug` with router state `{ source, impressionId }`.
- History state survives a reload, and it never appears in the URL, so a shared link carries no
  impression ID.
- A page opened with no state (typed, bookmarked or shared link) sends `other`. T-W3.05 will
  mark its share links so they can send `share_link` (question 3).
- The join request sends `source`, plus `impressionId` when For You gave one.
- No source or impression ID is written to logs or analytics events (same rule as the search
  term).

## 2. Users without research consent (O1)

- **Impressions:** they never have impression IDs (null on For You). The web sends none, and the
  server would drop one anyway, since no impression row exists.
- **`source`:** see question 2.
  - **Recommended:** store it only when the user has active research consent at the moment of
    the join. It exists only for the RQ1 analysis, so under O1 it is research data.
  - The check reads `users.service` inside the join transaction, holding the same shared lock on
    the consent row that the serve path uses (ADR 0015), so a join cannot race a withdrawal.
  - Withdrawal also clears `source` on the user's history rows, in the same transaction, through
    the existing `research_withdrawn` hook.
  - The alternative is to store `source` for everyone as ordinary booking metadata and let the
    analysis keep only consenting users. That is simpler but stores more.
- **Joining is never affected by consent:** same buttons, same result.

## 3. Waitlist offers: time limit and expiry (existing rules, unchanged)

- **Deadline:** `offer_expires_at = min(now + 2 h, start − 15 min)` (§7.2,
  `rsvp/state_machine.offer_deadline`). If that is not in the future, nobody is offered the seat,
  and the waitlist stays as it is.
- **Expiry:**
  - Each offer schedules an `offer_expiry` task keyed `{rsvp_id}:offer_expiry:{version}`.
  - At the deadline, `expire()` moves the RSVP to `expired` and offers the seat to the next
    eligible person on the waitlist.
  - An accept at or after the deadline returns 409 `OFFER_EXPIRED` (INV-05), even if the worker
    is late.
  - A time change caps an open offer at the new start minus 15 minutes, or expires it at once.
  - Waitlisted users whose level no longer fits, or who lost the role, are skipped.
- **Web:**
  - The offer banner shows a countdown to `offer_expires_at` in Malaysia time.
  - At zero, the banner switches to "This offer has ended" and the page refetches. It never
    guesses the outcome.
  - Decline is the existing cancel, and frees the seat for the next person.
  - No push or email in this task: the notification channels come in T-W5.01.

## 4. `ActivityView.viewer`: role and allowed actions

A new nullable field, `viewer`. It is null only when nobody is signed in, which matters only
for T-W3.05's public preview.

```json
"viewer": {
  "role": "host" | "member" | "offered" | "waitlisted" | "visitor",
  "rsvp": {
    "id": "uuid", "status": "confirmed", "version": 4,
    "queued_at": "…", "offer_expires_at": "…" | null
  } | null,
  "actions": ["join" | "join_waitlist" | "accept_offer" | "decline_offer" | "leave" | "manage"],
  "join_blocked": "email_not_verified" | "level" | "full" | "started" | "cancelled" | null
}
```

- **`role`** uses the same five values as the web's `ViewerRole` today, so the components do not
  change.
- **`rsvp`** is the viewer's active RSVP. It holds the version needed for accept and leave, so
  the page no longer needs `GET /users/me/rsvps?activity_id=`.
- **`actions`** are computed by the server with the same checks as the endpoints:
  - `join` when a seat is free; `join_waitlist` when only the waitlist has room.
  - `accept_offer` and `decline_offer` while an offer is open.
  - `leave` for confirmed and waitlisted users, and never for the host.
  - `manage` for the host (the button links to T-W3.03 and stays disabled until then).
  - The list is open-ended: adding a new action later is additive.
- **`join_blocked`** says why there is no join action, so the page can say why instead of just
  hiding the button.
  - It does not predict `RSVP_TIME_CONFLICT`, because that needs the viewer's whole calendar;
    the join answer reports it.
- **Where it is filled:** in every `ActivityView` response (detail, lists, search and
  recommendations), with one batched query per page through `ActivityRsvpHooks`.
  - Explore's Hosting and Joined tags then come from `viewer.role`, and the extra
    upcoming-RSVPs request is removed.
  - The For You "next games" list is unchanged.
- **Web:**
  - `useViewerRole` keeps its name and its `ViewerRole` type, and reads `activity.viewer`. Its
    interim logic and `useViewerRoles` are deleted.
  - The ui-spec "Never" rule is then met: no permission logic in components, and none in a hook
    either.

## 5. Android (frozen) compatibility

- **Join:**
  - The old body `{version}` stays valid, because both new fields are optional.
  - Accept and cancel bodies are unchanged.
  - Idempotency keys work as before. A replay returns the stored response; the new fields are
    not part of the receipt.
- **Responses:** `ActivityView.viewer` is a new field. The app reads responses through
  openapi-fetch types and does not validate them at runtime (checked: there is no zod parse of
  API responses in `frontend/mobile/src`), so an extra field is ignored.
- **Not changed:**
  - error codes;
  - status values;
  - `HOST_CANNOT_LEAVE`, whose message changed in this PR's first commits (text only);
  - `GET /users/me/rsvps`, which the app uses for its RSVP controls.
- **History:** joins from the app store `source = null`, which the analysis treats as unknown.
- **Typecheck:** the mobile typecheck still runs against the regenerated client (additive
  types). `frontend/mobile/` is not edited.

## 6. Page behaviour (web)

The side panel of the activity page gets the actions:

| Viewer | Shows |
|---|---|
| Visitor | Join / Join the waitlist (N waiting), or why not (full, level, starts soon, cancelled, verify email with a link to `/verify-email`) |
| Member | "You're in" and Leave (confirmation dialog) |
| Waitlisted | "You're on the waitlist" and Leave the waitlist (confirmation) |
| Offered | Offer banner with the countdown, Accept and Decline |
| Host | "You're hosting" and Manage (disabled until T-W3.03), no Leave |

- **Requests:** every request has a fresh `Idempotency-Key` per attempt (`crypto.randomUUID()`),
  reused only when the same attempt is retried.
- **While waiting:** the button shows that the request is in progress.
- **After success:** the page refetches the activity and the viewer's RSVPs, and invalidates
  For You's "next games" and Explore.
- **Error messages, one each, in en, zh-CN and ms:**
  - `ACTIVITY_FULL`, `WAITLIST_FULL`, `RSVP_TIME_CONFLICT`, `OFFER_EXPIRED`,
    `ACTIVITY_CANCELLED`, `EMAIL_NOT_VERIFIED`, `HOST_CANNOT_LEAVE`, `RSVP_INVALID_TRANSITION`;
  - `PERMISSION_DENIED`: the API uses it both for a level outside the range and for an RSVP that
    is not the viewer's. The page tells the level case apart through `join_blocked: "level"`, and
    shows a general message otherwise. The codes are not changed;
  - `VALIDATION_FAILED` on join or accept: the idempotency key was reused for another request.
    The page starts a new attempt with a new key;
  - `STALE_ACTIVITY_VERSION`: the page refetches and says the activity changed, so the user can
    check the details and try again.
- Focus moves to the result message, which is a live region, and back to the trigger when a
  dialog closes.
- No realtime updates: `/ws/me` arrives in T-W4.02. The page refetches when the window regains
  focus.

## Milestones

1. **Migration 0020:** `rsvp_status_history.source` (CHECK on the five values) and
   `impression_id` (FK with `ON DELETE SET NULL`). Includes a downgrade and a migration test.
2. **Join attribution:**
   - `JoinRequest`, the impression hook, the consent rule (once question 2 is answered) and the
     withdrawal clean-up.
   - Tests: stored, kept null for another user's or another activity's impression, null without
     consent, cleared on withdrawal, re-join keeps both rows, and an old `{version}` body still
     works.
3. **`ActivityView.viewer`:** computed in batches for detail, lists and recommendations. Tests
   for each role and action, and for each `join_blocked` reason.
4. **Concurrency tests from the roadmap, on PostgreSQL:**
   - parallel duplicate joins with different keys (one booking);
   - join versus host cancellation (the join gets `ACTIVITY_CANCELLED`, or its RSVP is
     withdrawn);
   - simultaneous leaves with ordered promotion (offers follow `queued_at`).
5. **Web:**
   - `useViewerRole` on `viewer`; join, leave, accept and decline; the offer countdown; error
     messages; attribution state from For You, Explore and Search; translations.
6. **Checks:**
   - unit tests, e2e with a mocked API (each role, each error, countdown reaching zero, keyboard
     use, axe at 375, 768 and 1440 px in light and dark), and the real-API demo run;
   - screenshots of each state;
   - initial JS size;
   - docs: system_design §6.3 history columns, §9 `viewer` and the join body, ADR 0014 note,
     web_architecture.

## Questions for the owner

1. **Where `source` and `impression_id` are stored:** on the join's history row (recommended),
   or as columns on `rsvps` (simpler, but a re-join overwrites the first join's values)?
2. **`source` without research consent:** store it only with active consent and clear it on
   withdrawal (recommended, O1), or store it for everyone as booking metadata?
3. **`share_link`:** this task sends `other` for any page opened without in-app state. Should
   T-W3.05 mark share links (for example `?ref=share`, removed from the address bar after
   reading) so they send `share_link`? Or should T-W3.02 already treat every page opened without
   state as `share_link`?
4. **`viewer` in lists too:** fill it in every `ActivityView`, so Explore's tags use it and lose
   the extra request (recommended)? Or only in activity detail?
5. **`join_blocked`:** keep the reason field (recommended), or return only `actions`?
6. **Waitlist position:** show "You're number 3 on the waitlist"? That adds
   `viewer.rsvp.position`, one count per detail request. I recommend not now: it changes as
   people leave, and nothing in the roadmap asks for it.
   **Owner, 2026-12-17: show it**, as ui-spec and the prototype do ("You're on the waitlist ·
   #3"). `viewer.rsvp.position` (additive, approved) is computed when read, in offer order
   `(queued_at, id)`, so it moves up when someone ahead leaves.
7. **Leave confirmation wording:** a plain "Leave this activity?" with no warning about late
   cancellation (there is no penalty or no-show rule yet). OK?
8. **Unverified users:** show Join disabled with "Verify your email to join" and a link to
   `/verify-email` (recommended), or let them press Join and show `EMAIL_NOT_VERIFIED`?
