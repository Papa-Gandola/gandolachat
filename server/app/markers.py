"""Служебные маркеры сообщений → человеческий текст.

Карточки Гандолиума (`/quest_card {json}`), опросы (`/poll N`), созыв,
напоминания, покерные столы и записи звонков хранятся в `content`
маркером, а клиенты рисуют по нему карточку. Там, где маркер попадает в
ОБЫЧНЫЙ текст — цитата ответа (`reply_to_content`) и пересылка
(`[Переслано от …]\\n…`) — карточка не рисуется, и человек видел сырой
JSON (баг-репорт хозяина 18.12). Здесь — перевод маркера в строку;
зеркало клиентского `markerPreview` (десктоп services/markers.ts,
мобилка services/useChats.ts), для пересылки — подробнее (название
задания и газ).
"""
from __future__ import annotations

import json
import re

QUEST_CARD = "/quest_card "


def _gas(n) -> str:
    try:
        v = int(n)
    except (TypeError, ValueError):
        return ""
    return f"{v:+d} ⛽" if v else ""


def _items(p: dict) -> str:
    out = []
    for it in p.get("items") or []:
        if not isinstance(it, dict):
            continue
        name = str(it.get("name") or "").strip()
        if not name:
            continue
        g = _gas(it.get("gas"))
        out.append(f"«{name}»" + (f" {g}" if g else ""))
    return ", ".join(out)


def quest_card_text(p: dict, detailed: bool = False) -> str:
    """Строка по карточке компендиума; `detailed` — с заданиями и газом."""
    kind = p.get("kind")
    special = p.get("special")
    user = str(p.get("username") or "?")
    items = _items(p) if detailed else ""
    tail = f": {items}" if items else ""
    if kind == "season_final":
        podium = p.get("podium") or []
        champ = podium[0].get("username") if podium and isinstance(podium[0], dict) else None
        return f"🏆 Итоги сезона: чемпион — {champ or '?'}"
    if kind == "bet_result":
        return f"🎲 Ставки: катка {p.get('target') or '?'}"
    if kind == "week_recap":
        return "📅 Итоги недели"
    if special == "rampage":
        return f"🚨 РАМПАГА: {user}!" + tail
    if special == "fullstack":
        names = p.get("who") or p.get("names") or []
        return "🏆 СТАК ПОБЕДИЛ" + (f": {' + '.join(map(str, names))}" if names else "") + tail
    if kind == "anti":
        return f"💀 Прожарка: {user}" + tail
    if kind == "team":
        names = p.get("who") or p.get("names") or []
        return f"🤝 {' + '.join(map(str, names)) or user}" + tail
    return f"⛽ {user} закрыл задание" + tail


def marker_preview(content: str | None, detailed: bool = False) -> str | None:
    """Маркер → текст; обычный текст → None."""
    if not content:
        return None
    if content.startswith(QUEST_CARD):
        try:
            p = json.loads(content[len(QUEST_CARD):])
            if not isinstance(p, dict):
                return "⛽ Компендиум"
            return quest_card_text(p, detailed)
        except Exception:
            return "⛽ Компендиум"
    if content == "/dota_call":
        return "⚔️ Газуем в дотан"
    if re.match(r"^/poll \d+$", content):
        return "📊 Опрос"
    if content.startswith("/reminder "):
        return "⏰ Напоминание"
    if re.match(r"^/poker_table \d+$", content):
        return "🃏 Покерный стол"
    if re.match(r"^/call_record (completed|missed|declined|cancelled)\|", content):
        return "📞 Звонок"
    return None


def humanize(content: str | None, detailed: bool = False) -> str | None:
    """Текст для цитаты/пересылки: маркер переведён, остальное как есть."""
    return marker_preview(content, detailed) or content
