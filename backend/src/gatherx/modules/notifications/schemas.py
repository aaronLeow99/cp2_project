from datetime import datetime
from uuid import UUID

from pydantic import BaseModel

from gatherx.modules.activities.schemas import ActivityStatus


class NotificationActivity(BaseModel):
    """What the list says about the activity: no address, venue, names or reason (INV-20)."""

    id: UUID
    public_slug: str
    title: str
    starts_at: datetime
    status: ActivityStatus


class NotificationOffer(BaseModel):
    """Set while the offer the row is about is still open to the caller (read now)."""

    rsvp_id: UUID
    version: int
    expires_at: datetime


class NotificationBadge(BaseModel):
    """The badge a `badge_awarded` row is about."""

    code: str
    category_id: UUID | None


class NotificationItem(BaseModel):
    """One in-app notification. The client writes the text from `kind` (rows store no text)."""

    id: UUID
    kind: str
    created_at: datetime
    read_at: datetime | None
    activity: NotificationActivity
    offer: NotificationOffer | None
    # Set on a `badge_awarded` row; null otherwise.
    badge: NotificationBadge | None = None


class NotificationPage(BaseModel):
    items: list[NotificationItem]
    next_cursor: UUID | None
    unread_count: int


class UnreadCount(BaseModel):
    unread_count: int
