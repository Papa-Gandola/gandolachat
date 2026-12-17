"""Упоминания: messages.mention_ids (JSONB, список user_id)

Revision ID: 0019
Revises: 0018
Create Date: 2026-12-17

Кого упомянули в сообщении (`@ник`, `@все`, ответ на сообщение) — считает
сервер при создании/правке (app/mentions.py). По колонке считаются
непрочитанные упоминания и пуши мимо троттлинга. GIN-индекс — под
containment-запрос `@> '[user_id]'`.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "0019"
down_revision: Union[str, None] = "0018"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("messages", sa.Column("mention_ids", postgresql.JSONB(astext_type=sa.Text()), nullable=True))
    op.create_index("ix_messages_mention_ids", "messages", ["mention_ids"], postgresql_using="gin")


def downgrade() -> None:
    op.drop_index("ix_messages_mention_ids", table_name="messages")
    op.drop_column("messages", "mention_ids")
