# ADR 0013 Limited venue coordinates

Accepted 2026-12-11. Android directions require numeric latitude and longitude. For activity lists and details, show the venue address and point to the host and confirmed or offered participants. For every other viewer, including waitlisted users, return a null address and the venue area centroid. Use the area centroid when a venue has no point.
