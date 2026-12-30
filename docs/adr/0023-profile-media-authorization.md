# ADR 0023 Profile media authorization

Accepted 2026-12-20 for T-W6.02.

The system design describes `/media/` as files served directly from a read-only volume with a
long cache. Profile visibility can narrow after someone downloads a photo. A long-lived response
could still be reused after access is revoked. Avatars and banners follow the current
`profile_visibility` under the same rules as a profile read.

Keep `/media/<kind>/<uuid>.webp` and route every request to FastAPI. Check that the photo is still
current and its owner is active, then apply the existing profile visibility policy before looking
at `If-None-Match`. Return one 404 for denied access and absent media. An authorized 200 or 304
carries `Cache-Control: private, no-cache` and an ETag derived from the immutable file ID.
Replacement creates a new ID. The conditional response saves the image transfer on subsequent
authorized reads. Revalidation sees a change to visibility even when the file ID stays the same.

Store the re-encoded images on a local disk behind `Storage`. T-W8.06 will forward `/media/`
to FastAPI and verify that the storage directory has no direct public route. The API checks
visibility independently of the proxy. The existing CSP remains in force.
