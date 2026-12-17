"""Упоминания «@ник» (пакет дизайнера 15.12, п. «Упоминания»; хозяин 17.12).

Что считается упоминанием МЕНЯ в сообщении:
  • `@ник` одного из участников чата — ники могут быть с пробелами
    («@Papa Gandola»), поэтому ищем не по \\w+, а по списку участников,
    длинные ники раньше коротких (чтобы «@Ян» не перехватил «@Яна»);
  • `@все` / `@всем` / `@all` / `@everyone` — все участники, кроме автора;
  • ответ на моё сообщение (reply_to) — по макету «упоминания + ответы на
    мои сообщения» живут в одном счётчике.
Автор сам себя не упоминает. Результат хранится в `messages.mention_ids`
(JSONB, список user_id) — по нему же считаются непрочитанные упоминания
(id сообщения больше last_read_message_id из read_receipts) и бьются пуши
мимо троттлинга 15с/чат.
"""
from __future__ import annotations

import re
from typing import Iterable

from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Chat, Message, User, read_receipts

MENTION_ALL = ("все", "всем", "all", "everyone", "here")


def extract_mentions(
    content: str | None,
    members: Iterable[tuple[int, str]],
    sender_id: int,
    reply_to_sender_id: int | None = None,
) -> list[int]:
    """members — пары (user_id, username). Возвращает упорядоченный список
    user_id без автора и без дублей."""
    out: list[int] = []
    text = content or ""
    if text and "@" in text:
        pairs = sorted(((uid, name) for uid, name in members if name), key=lambda p: -len(p[1]))
        lowered = text.lower()
        # «@все» — всем, кроме автора
        if re.search(r"(?<![\w@])@(" + "|".join(MENTION_ALL) + r")(?![\w])", lowered):
            out.extend(uid for uid, _ in pairs if uid != sender_id)
        else:
            for uid, name in pairs:
                if uid == sender_id or uid in out:
                    continue
                pat = r"(?<![\w@])@" + re.escape(name.lower()) + r"(?![\w])"
                if re.search(pat, lowered):
                    out.append(uid)
    if reply_to_sender_id and reply_to_sender_id != sender_id and reply_to_sender_id not in out:
        out.append(reply_to_sender_id)
    return out


async def unread_mention_counts(db: AsyncSession, user_id: int) -> dict[int, int]:
    """{chat_id: сколько непрочитанных сообщений с упоминанием меня}."""
    receipts = await db.execute(select(read_receipts).where(read_receipts.c.user_id == user_id))
    read_map = {r.chat_id: (r.last_read_message_id or 0) for r in receipts.all()}
    chats = (await db.execute(select(Chat.id).join(Chat.members).where(User.id == user_id))).scalars().all()
    counts: dict[int, int] = {}
    for chat_id in chats:
        last_read = read_map.get(chat_id, 0)
        n = (await db.execute(
            select(func.count(Message.id)).where(
                Message.chat_id == chat_id,
                Message.id > last_read,
                Message.sender_id != user_id,
                Message.mention_ids.contains([user_id]),
            )
        )).scalar() or 0
        if n:
            counts[chat_id] = int(n)
    return counts
