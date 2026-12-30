"""Remove cancellation reasons copied into chat messages.

The reason now lives only on the activity and is read from the activity detail under its own
authorisation (ADR 0020, amended in T-W4.03). The chat shows a generic cancellation notice.
Only the `reason` key is removed; a `cancelled` notice with no other parameter ends up NULL.
"""

from alembic import op

revision = "0027_chat_cancel_reason"
down_revision = "0026_chat"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        UPDATE chat_messages
        SET system_params = NULLIF(system_params - 'reason', '{}'::jsonb)
        WHERE kind = 'system' AND system_code = 'cancelled' AND system_params ? 'reason'
    """)


def downgrade() -> None:
    # The removed copies cannot be restored; the activity still holds each reason.
    pass
