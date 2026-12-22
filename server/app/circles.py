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

Постер (хозяин 22.12 «чтобы превью кружка не было чёрным»): на нативе
плеер монтируется только по тапу, и до него круг был чёрным. Сервер при
загрузке делает кадр-превью `<uuid>.jpg` рядом с видео (PyAV: третий
кадр — первый у MediaRecorder бывает пустым; поворот по display matrix,
квадрат по центру, `POSTER_SIZE`), `MessageOut.poster_url` — если jpg
есть. Старые кружки догоняет `backfill_posters` при старте. Постер
удаляется вместе с видео. Без PyAV (ImportError) — просто нет постера.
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


POSTER_SIZE = 320
POSTER_FRAME = 2  # индекс кадра: 0-й у MediaRecorder часто чёрный/серый


def poster_path(video: Path) -> Path:
    return video.with_suffix(".jpg")


def poster_url(url: str | None) -> str | None:
    """`/uploads/circles/<uuid>.jpg`, если постер есть на диске."""
    p = local_path(url or "")
    if p is None:
        return None
    jpg = poster_path(p)
    try:
        if not jpg.is_file():
            return None
    except OSError:
        return None
    return _URL_PREFIX + jpg.name


def make_poster_sync(video: Path) -> bool:
    """Кадр-превью рядом с видео. True — постер есть (сделан или уже был)."""
    out = poster_path(video)
    if out.is_file():
        return True
    try:
        import av  # PyAV: ffmpeg в колесе, декодирует и h264 (натив), и vp8/vp9 (PWA/десктоп)
        from PIL import Image
    except ImportError as e:
        print(f"[circles] постер недоступен: {e}")
        return False
    try:
        with av.open(str(video)) as container:
            stream = container.streams.video[0]
            frame = None
            for i, fr in enumerate(container.decode(stream)):
                frame = fr
                if i >= POSTER_FRAME:
                    break
            if frame is None:
                return False
            img: Image.Image = frame.to_image()
            # Поворот из display matrix (mp4 с телефона пишется «лёжа»)
            rot = int(getattr(frame, "rotation", 0) or 0)
            if rot:
                img = img.rotate(rot, expand=True)
        w, h = img.size
        m = min(w, h)
        left, top = (w - m) // 2, (h - m) // 2
        img = img.crop((left, top, left + m, top + m)).resize((POSTER_SIZE, POSTER_SIZE), Image.LANCZOS)
        tmp = out.with_suffix(".jpg.part")
        img.convert("RGB").save(tmp, "JPEG", quality=80, optimize=True)
        tmp.replace(out)
        return True
    except Exception as e:  # битое видео — не ронять загрузку
        print(f"[circles] постер для {video.name} не сделан: {e}")
        return False


async def make_poster(video: Path) -> bool:
    import asyncio

    return await asyncio.to_thread(make_poster_sync, video)


def backfill_posters_sync() -> int:
    """Догнать постеры для кружков без них (деплой поверх старых файлов)."""
    root = Path(settings.UPLOAD_DIR) / CIRCLES_DIR
    if not root.is_dir():
        return 0
    made = 0
    for f in sorted(root.iterdir()):
        if f.is_file() and is_circle_file(f.name) and not poster_path(f).is_file():
            if make_poster_sync(f):
                made += 1
    if made:
        print(f"[circles] постеров догнано: {made}")
    return made


async def backfill_posters() -> int:
    import asyncio

    return await asyncio.to_thread(backfill_posters_sync)


_FILE_RE = re.compile(r"\.(mp4|webm|mov|m4v)$", re.IGNORECASE)


def is_circle_file(name: str) -> bool:
    """Файл видео в каталоге кружков (на диске имя — uuid, не circle_*)."""
    return _FILE_RE.search(name) is not None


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
                # постер живёт ровно столько же, сколько видео
                if is_circle_file(f.name):
                    poster_path(f).unlink(missing_ok=True)
        except OSError as e:
            print(f"[circles] не удалился {f.name}: {e}")
    if removed:
        print(f"[circles] удалено файлов старше {settings.CIRCLE_TTL_DAYS} дн.: {removed}")
    return removed


async def cleanup_expired_circles() -> int:
    import asyncio

    return await asyncio.to_thread(cleanup_expired_circles_sync)
