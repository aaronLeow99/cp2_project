# T-W6.02 Profile avatar and banner

The owner approved the upload requirements and the two-PR delivery. ADR 0023 records authorization
and revalidation for the existing media URL. The baseline is green `main` at `3a11f67`.

## Backend PR

- Pin Pillow 13.0.0 (MIT-CMU) and `python-multipart` 0.0.37 (Apache-2.0).
- Add the planned `media_files` table and profile references in a new Alembic revision. Provide
  `POST` and `DELETE` for `/api/v1/users/me/avatar` and `/api/v1/users/me/banner` behind the
  current authentication and CSRF rules. Populate the existing profile URL fields.
- Accept one multipart file. Cap avatar uploads at 1 MiB with edges at most 4096 px and 12 million
  pixels total. Cap banner uploads at 2 MiB with edges at most 8192 px and 16 million pixels total.
  Bound the multipart stream before parsing and check the file limit independently. Use Pillow's
  JPEG, PNG and WebP decoders and decompression-bomb protection. Decode the first frame, apply
  orientation, fit to 400×400 or 1500×500 and write fresh WebP pixels without metadata.
- Implement `Storage` on local disk. Use a random immutable ID and no source filename. Publish the
  new reference only after storage succeeds. Serialize mutations for the same account and remove
  replaced files after commit. Use a durable outbox job for retryable cleanup. Run the API and
  cleanup worker with the same `MEDIA_ROOT` (default `.local-media` in the process working directory).
  Leave account-wide deletion to T-W7.02 and record its acceptance there.
- Use the existing profile policy on media reads. Set `image/webp`, `nosniff`, `private, no-cache`
  and ETag on authorized responses. Verify that a conditional request returns 304 while allowed
  and the same 404 as a missing image after a visibility change. T-W8.06 owns production routing.
- Verify disguised files, size and pixel limits, EXIF stripping, the first animation frame,
  visibility, conditional reads, replacement, deletion and retryable storage failures. Run the
  backend checks, migration tests and client generation before review.

## Web PR

- Add upload, preview and remove controls for both images in Account settings. Use the generated
  API contract, account-scoped TanStack Query state, shared controls and en, zh-CN and ms text.
  Add the new ms keys to `review.json`. Interactive crop remains T-W6.03.
- Route same-origin `/media/` through the local development proxy. Check keyboard use, responsive
  light and dark layouts, three locales, errors, successful uploads and removal. Verify existing
  CSP and the first-screen JavaScript budget.
- The Web PR targets `main` and builds on backend PR #46. Merge #46 first so the Web PR then shows
  its own changes against `main`.

## Checklist

- [x] Pin the base to green `main` and record the owner-approved ADR.
- [x] Backend data, image processing, permissions and tests.
- [x] Backend review opened in PR #46.
- [ ] Backend PR CI and merge.
- [x] Web controls, translations and local checks.
- [ ] Web PR CI and merge.
