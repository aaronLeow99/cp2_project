"""Add group polls to the chat (ADR 0011, T-W4.05).

A poll is a chat message of kind `poll` whose body is the question. Its options and the votes
live in their own tables and are removed with the message (the 30-day chat purge).
"""

import sqlalchemy as sa
from alembic import op

revision = "0028_chat_polls"
down_revision = "0027_chat_cancel_reason"
branch_labels = None
depends_on = None

_TEXT_OR_SYSTEM = (
    "(kind = 'text' AND user_id IS NOT NULL AND client_message_id IS NOT NULL "
    "AND char_length(body) >= 1 AND system_code IS NULL AND system_params IS NULL) OR "
    "(kind = 'system' AND user_id IS NULL AND client_message_id IS NULL "
    "AND system_code IS NOT NULL)"
)
_POLL = (
    "(kind = 'poll' AND user_id IS NOT NULL AND client_message_id IS NOT NULL "
    "AND char_length(body) BETWEEN 1 AND 200 AND system_code IS NULL AND system_params IS NULL)"
)


def upgrade() -> None:
    op.drop_constraint("ck_chat_messages_kind", "chat_messages", type_="check")
    op.create_check_constraint(
        "ck_chat_messages_kind", "chat_messages", f"{_TEXT_OR_SYSTEM} OR {_POLL}"
    )
    op.create_table(
        "chat_polls",
        sa.Column(
            "message_id",
            sa.Uuid(),
            sa.ForeignKey("chat_messages.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column(
            "activity_id",
            sa.Uuid(),
            sa.ForeignKey("activities.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("closes_at", sa.DateTime(timezone=True)),
        sa.Column("revision", sa.Integer(), nullable=False, server_default="0"),
        sa.CheckConstraint("revision >= 0", name="ck_chat_polls_revision"),
    )
    op.create_index("ix_chat_polls_activity", "chat_polls", ["activity_id"])
    op.create_table(
        "chat_poll_options",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "message_id",
            sa.Uuid(),
            sa.ForeignKey("chat_polls.message_id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("position", sa.SmallInteger(), nullable=False),
        sa.Column("label", sa.String(80), nullable=False),
        sa.CheckConstraint("position BETWEEN 0 AND 5", name="ck_chat_poll_options_position"),
        sa.CheckConstraint("char_length(label) >= 1", name="ck_chat_poll_options_label"),
        sa.UniqueConstraint("message_id", "position", name="uq_chat_poll_options_position"),
        sa.UniqueConstraint("message_id", "label", name="uq_chat_poll_options_label"),
        # Lets a vote reference an option together with its poll.
        sa.UniqueConstraint("message_id", "id", name="uq_chat_poll_options_poll"),
    )
    op.create_table(
        "chat_poll_votes",
        sa.Column("message_id", sa.Uuid(), nullable=False),
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("option_id", sa.Uuid(), nullable=False),
        sa.Column("voted_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        # INV-27: one vote per person and poll.
        sa.PrimaryKeyConstraint("message_id", "user_id"),
        sa.ForeignKeyConstraint(
            ["message_id", "option_id"],
            ["chat_poll_options.message_id", "chat_poll_options.id"],
            ondelete="CASCADE",
            name="fk_chat_poll_votes_option",
        ),
        sa.ForeignKeyConstraint(["message_id"], ["chat_polls.message_id"], ondelete="CASCADE"),
    )
    op.create_index("ix_chat_poll_votes_user", "chat_poll_votes", ["user_id"])


def downgrade() -> None:
    op.drop_table("chat_poll_votes")
    op.drop_table("chat_poll_options")
    op.drop_table("chat_polls")
    op.execute("DELETE FROM chat_messages WHERE kind = 'poll'")
    op.drop_constraint("ck_chat_messages_kind", "chat_messages", type_="check")
    op.create_check_constraint("ck_chat_messages_kind", "chat_messages", _TEXT_OR_SYSTEM)
