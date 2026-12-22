"""«Кружки» — короткие видеосообщения (как в Telegram), хозяин 22.12.

Кружок — обычное файловое сообщение с именем `circle_<ts>.mp4|webm`
(мобилка пишет mp4 через expo-camera, PWA/десктоп — webm через
MediaRecorder). Клиенты узнают его по имени и рисуют кругом.

Отличие от прочих вложений — у ФАЙЛА есть срок жизни
(`CIRCLE_TTL_DAYS`, хозяин выбрал 21 день): кружки шлют часто, uploads
никто не чистит, а офсайт на Koofr — 10 ГБ на всё. Поэтому:

- файлы лежат в ОТДЕЛЬНОМ каталоге `uploads/circles/` (в `files/` имя —
  uuid, по нему кружок от видео не отличить), каталог не уходит в офсайт
  (`backups.UPLOADS_SKIP_DIRS`);
- джоба `cleanup_expired_circles` (раз в 6 ч + при старте) удаляет файлы
  старше срока по mtime — без обращения к БД; само СООБЩЕНИЕ вечное
  (грабля №5), остаётся в ленте с плиткой «Всё куку»;
- `MessageOut.file_expired` — файла уже нет (stat по пути; у кружков
  это дёшево, в странице их единицы). Клиенты по нему рисуют плитку
  сразу, без 404-запроса на каждый кружок.
"""
from __future__ import annotations

import re
import time
from pathlib import Path

from app.config import settings

CIRCLES_DIR = "circles"
_NAME_RE = re.compile(r"^circle_\d+\.(mp4|webm|mov|m4v)$", re.IGNORECASE)
_URL_PREFIX = f"/uploads/{CIRCLES_DIR}/"


def is_circle_name(name: str | None) -> bool:
    return bool(name) and _NAME_RE.match(name or "") is not None


def is_circle_url(url: str | None) -> bool:
    return bool(url) and (url or "").startswith(_URL_PREFIX)


def local_path(url: str) -> Path | None:
    """`/uploads/circles/<uuid>.mp4` → путь на диске (только свой каталог)."""
    if not is_circle_url(url):
        return None
    rel = url[len(_URL_PREFIX):]
    if not rel or "/" in rel or rel.startswith("."):
        return None
    return Path(settings.UPLOAD_DIR) / CIRCLES_DIR / rel


def file_expired(url: str | None) -> bool:
    """Кружок, файл которого уже удалён (или не дописался)."""
    p = local_path(url or "")
    if p is None:
        return False
    try:
        return not p.is_file()
    except OSError:
        return True


def cleanup_expired_circles_sync(now: float | None = None) -> int:
    """Удалить файлы кружков старше CIRCLE_TTL_DAYS (по mtime). Возвращает
    число удалённых. Сообщения в БД не трогаем."""
    root = Path(settings.UPLOAD_DIR) / CIRCLES_DIR
    if not root.is_dir():
        return 0
    ttl = max(1, int(settings.CIRCLE_TTL_DAYS)) * 86400
    cutoff = (now if now is not None else time.time()) - ttl
    removed = 0
    for f in root.iterdir():
        try:
            if not f.is_file():
                continue
            if f.stat().st_mtime < cutoff:
                f.unlink()
                removed += 1
        except OSError as e:
            print(f"[circles] не удалился {f.name}: {e}")
    if removed:
        print(f"[circles] удалено файлов старше {settings.CIRCLE_TTL_DAYS} дн.: {removed}")
    return removed


async def cleanup_expired_circles() -> int:
    import asyncio

    return await asyncio.to_thread(cleanup_expired_circles_sync)
