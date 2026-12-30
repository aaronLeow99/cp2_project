// The activity that the real server makes of a POST /activities body: it trims, drops what does not belong, and answers
// a place by its own record (backend activities/schemas.py and service.py).
export function viewOf(body, venue) {
  const { venue_id, gear_items: _, ...fields } = body;
  return {
    payment_note: null,
    meeting_point: null,
    tags: [],
    teams_enabled: false,
    ...fields,
    title: body.title.trim(),
    // The server's own way to write a UTC time.
    starts_at: body.starts_at.replace(".000Z", "Z"),
    ends_at: body.ends_at.replace(".000Z", "Z"),
    venue: { ...venue, id: venue_id },
  };
}
