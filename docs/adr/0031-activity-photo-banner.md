# ADR 0031: Activity photo banner

- Status: Accepted 2026-12-26 (owner). Built, migration `0045` (D-32, D-33).
- Changes: `system_design.md` 3.26 -> 3.27 (§5.3, §5.4, §6.1, §6.2, §9.1, §9.3, §15.2, §15.4,
  §16.2), `docs/design/ui-spec.md`, `docs/plans/web-roadmap.md`, `docs/plans/a1.md`, `PLAN.md`.
- Migration: uses **the next available migration number at merge time** (after T-W8.04's migration
  `0043` merged in #126, and `0044` if merged first).

## Context

Activity cards and activity covers currently render only the generated star-cluster placeholder
(D-32, `ui-spec.md` §7.2). Hosts cannot add an optional cover photo yet. Profile avatars and
banners already have a tested local-storage upload and authorization pipeline (`modules/media`,
ADR 0023, INV-23) and account-deletion file cleanup (ADR 0028). Reusing that pipeline keeps media
handling, privacy enforcement, and disk usage simple with zero new dependencies.

## Decision

1. **Who can upload, replace and delete.** Only the activity's host (`organiser_id`), with an
   active account and a verified email.
   - Upload or replace: allowed while the activity is `draft`, or `published` before `starts_at`
     (the same edit window as `PATCH /activities/{id}`).
   - Delete: allowed at any time (including after the activity has started or ended), so a host can
     always remove an unintended photo.
2. **Formats, upload limits, output size and metadata removal (INV-23, INV-16).**
   - Accepted input formats: `JPEG`, `PNG` and `WEBP` only (`Image.open(..., formats=("JPEG",
     "PNG", "WEBP"))`). Maximum upload size: **5 MiB**. Pixel bounds before decode: longest edge
     at most 8192 px and at most 24,000,000 pixels.
   - Server-side re-encoding: scale down before color conversion (using libjpeg decode-time draft
     scaling for large JPEGs and strip-tiled Lanczos resampling for large alpha images), apply EXIF
     orientation, convert non-sRGB ICC profiles (e.g. Display P3) to **sRGB** using Pillow
     `ImageCms`, centre-crop to **16:9** at one fixed size **`1600×900`**, strip all metadata
     (EXIF, GPS, ICC, XMP), and encode as **WebP (quality 85)** with output capped at 2 MiB.
     Image processing for avatars, banners, and covers is serialized onto one dedicated worker
     thread with bounded waiting (`503 MEDIA_UNAVAILABLE` when saturated or timed out) so
     concurrent uploads stay within the API container's 512 MB memory limit.
   - Original bytes and original filenames are never stored or served. Files are addressed only by
     random server-generated UUIDs (INV-21).
3. **Upload rate limit.** Activity photo uploads are rate-limited in Redis to 10 uploads per hour
   per user (`system_design.md` §15.2), checked before opening any database transaction (INV-06).
4. **Reuse `modules/media` and adjust module layering.**
   - Move `media` one layer below `activities | auth` and above `users` (`activities -> media ->
     users`) in `backend/pyproject.toml` and `system_design.md` §5.3; `media` has no dependency on
     `activities`, so this introduces no cycle and preserves all `import-linter` contracts.
   - Replace `media`'s coupling to `ProfileMediaKind` with a module-owned `MediaKind` including
     activity covers (`cover` / `activity_cover`), widen `media_files.kind` to `VARCHAR(16)`, and
     extend `ck_media_files_kind_dimensions` to allow `1600×900`.
   - Add one nullable column `activities.cover_media_id` (`REFERENCES media_files(id) ON DELETE
     SET NULL`) with a partial unique index where non-null. No new table is added. The migration
     takes **the next available migration number at merge time**.
   - Lock order (L1): lock the `activities` row (`FOR UPDATE`), then hold the host's `users` row
     (`FOR KEY SHARE`). Reuse `Storage`, `_bounded_stream`, and outbox event `media.file_deleted`.
5. **Endpoints and Create flow (additive).**
   - `POST /api/v1/activities/{activity_id}/cover` (`multipart/form-data`, field `file`): uploads
     or replaces the photo, bumps activity `version`, enqueues `activity.updated`, and returns the
     new `cover_url` and `version`.
   - `DELETE /api/v1/activities/{activity_id}/cover`: removes the photo (`204`, idempotent).
   - `ActivityView` and `SharePreview` add nullable `cover_url`.
   - No unattached pre-upload endpoint: the Create flow creates the draft (`POST /activities`),
     uploads the selected photo (`POST /activities/{id}/cover`), and then publishes
     (`POST /activities/{id}/publish`).
6. **Client cropping (no new dependencies).** Web uses the already-installed `react-easy-crop`
   with `aspect={16 / 9}` before upload; Android uses the already-installed `expo-image-picker`
   with `aspect: [16, 9]`. Without a photo, both clients keep showing the generated star-cluster
   placeholder.
7. **Visibility and share previews (INV-20, ADR 0017, ADR 0023, D-08).**
   - Served through FastAPI at `GET /media/cover/{file_id}.webp` (proxied by existing Nginx
     `/media/`). FastAPI verifies the file is the activity's current `cover_media_id` and checks
     activity visibility before evaluating `If-None-Match` (`ETag`, `304`, `nosniff`,
     `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`). Unauthorized and
     missing requests return the same `404`.
   - `public` and `unlisted` (`published` or `completed`): readable by signed-in viewers and by
     anonymous requests so `/share/activity/{slug}`, `/api/v1/share/activity/{slug}`, and
     `og:image` can display the real activity photo (`unlisted` keeps `noindex`). Access does not
     depend on the host's `profile_visibility`.
   - `invite_only`: matches `GET /activities/{id}` visibility (without an invite token) so nobody
     who cannot open the activity page can read its cover photo:
     - While `published`: readable only by the host and signed-in viewers with a current seat or
       waitlist entry (`confirmed`, `waitlisted`, or unexpired `offered`). Members who leave
       (`cancelled`/`withdrawn`), users with an expired offer, users removed by the host
       (`removed_by_host`), users who only previewed or previously redeemed an invite link without
       a current seat, other signed-in users, and anonymous requests all receive `404`.
     - While `completed`: readable only by the host and former participants (excluding
       `removed_by_host`, who still receive `404`).
     - Anonymous requests always return `404`, and share previews continue using the generic
       `gatherx.png` image. Previewing an `invite_only` activity via `POST /activities/{id}/invites/redeem`
       before joining renders the star-cluster placeholder until the user joins.
   - `draft`: host only (`404` to everyone else).
8. **Cleanup on replace, remove, cancellation and account deletion (ADR 0028).**
   - Replace or remove: stage the new UUID file outside the DB transaction; inside the transaction,
     insert the new `media_files` row, update `activities.cover_media_id`, delete the old
     `media_files` row, and enqueue `media.file_deleted`; after commit, delete the old file
     best-effort (worker retries on failure). On commit failure, confirm the row was not committed
     before deleting the staged file.
   - Cancellation: cancelling an activity deletes its cover in the same transaction
     (`cover_media_id = NULL`, old `media_files` row removed, `media.file_deleted` enqueued); the
     UI falls back to the placeholder.
   - Account deletion (ADR 0028): `activities.forget_hosting` clears `cover_media_id = NULL` on
     all activities hosted by the deleted account (drafts are deleted; past activities stay as
     "Deleted user" with the placeholder), and `media.forget_files` deletes all files owned by the
     account (avatars, banners, and activity covers) from storage and `media_files`.

## Alternatives rejected

- **Two stored variants (`800×450` 1x + `1600×900` 2x).** Doubles storage keys, cleanup paths and
  URL fields; a single `1600×900` WebP is typically 100–250 KB and is cached once via ETag across
  both cards and the detail cover.
- **2 MiB upload cap.** Rejects many ordinary smartphone JPEG photos (often 2.5–4.5 MiB) even
  though server-side WebP encoding shrinks them to ~180 KB on disk.
- **Keep cover photos on cancelled activities or after host account deletion.** Retains user-uploaded
  imagery unnecessarily; clearing on cancellation and account deletion matches ADR 0028 data
  minimisation.
- **Generic `og:image` only for all activities.** Loses visual previews when sharing public
  activities; keeping `invite_only` strictly generic preserves INV-20 and ADR 0017.

## Consequences

- Disk impact on the Azure 64 GiB volume is small (~180 KB per photo on average: ~9 MB for 50
  photos in testing, ~63 MB for 350 photos in a pilot, ~1.8 GB for 10,000 photos). PostgreSQL
  `pg_dump` grows only by metadata rows (< 200 KB per 1,000 photos).
- Anonymous `GET /media/cover/{file_id}.webp` is allowed only for current covers of `public` and
  `unlisted` activities; `invite_only`, `draft`, and deleted/replaced covers return `404`.
- Implementation rolls out in three code PRs after this ADR: backend (using the next available
  migration number at merge time), Web, and Android.

## Addendum (owner, 2026-12-30): a late upload

`POST /activities/{id}/cover` takes an optional query parameter `version`. When it is given and the
activity has another version at the final write, the upload is refused with
`409 STALE_ACTIVITY_VERSION` and the processed file is removed, so a photo that arrives after the
activity was published or edited does not replace anything. Without it nothing changes. The web and
the App send it when a new activity is published with a photo.
