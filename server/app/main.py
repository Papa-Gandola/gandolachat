import asyncio
from contextlib import asynccontextmanager
from fastapi import FastAPI, WebSocket, Depends, Query, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from apscheduler.schedulers.asyncio import AsyncIOScheduler
from datetime import datetime, timedelta, timezone
from pathlib import Path

from app.database import get_db, AsyncSessionLocal
from app.config import settings
from app.models import Message
from app.ws.handler import websocket_endpoint
from app.api import auth, users, chats, poker, dota, compendium
from app import apk_mirror


@asynccontextmanager
async def lifespan(app: FastAPI):
    from alembic.config import Config
    from alembic import command

    def _upgrade():
        cfg = Config("alembic.ini")
        cfg.attributes["skip_logging"] = True
        command.upgrade(cfg, "head")

    await asyncio.to_thread(_upgrade)

    # Тизер Гандолиума едет в образе (server/assets/…), но раздаётся из
    # uploads — это docker-том, и файлов образа в нём нет. Синхронизируем
    # при старте и в полночь МСК: положил новый intro.mp4 в репо →
    # задеплоил → он на месте. **Сезонный ролик**: если в assets лежит
    # `intro_<сезон>.mp4` (например `intro_2026-12.mp4`), в этот сезон
    # раздаётся он, иначе — `intro.mp4`. Так новогодний ролик можно залить
    # 30 декабря, а покажется он с 1 января (хозяин 30.12); отпечаток
    # заставки сбрасывается при подмене — клиенты увидят её по разу.
    def _sync_compendium_assets():
        import hashlib
        import shutil
        from app.compendium.engine import current_season
        from app.api import compendium as _comp
        assets = Path(__file__).parent.parent / "assets" / "compendium"
        season = current_season()
        src = assets / f"intro_{season}.mp4"
        if not src.is_file():
            src = assets / "intro.mp4"
        dst = Path(settings.UPLOAD_DIR) / "compendium" / "intro.mp4"

        def _digest(p: Path) -> str:
            h = hashlib.sha256()
            with open(p, "rb") as f:
                for chunk in iter(lambda: f.read(1 << 20), b""):
                    h.update(chunk)
            return h.hexdigest()

        try:
            if not src.is_file():
                return
            # Новый ролик того же размера — редкость, но сравниваем честно:
            # хозяин ждёт, что замена файла в репо = заставка снова у всех
            # (api.compendium.intro_version считается по файлу в uploads).
            same = (
                dst.exists()
                and dst.stat().st_size == src.stat().st_size
                and _digest(dst) == _digest(src)
            )
            if not same:
                dst.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(src, dst)
                _comp.reset_intro_version()
                print(f"[compendium] intro.mp4 обновлён в uploads ({src.name}, сезон {season})")
        except Exception as e:
            print(f"[compendium] intro sync failed: {type(e).__name__}: {e}")

    async def sync_compendium_assets():
        await asyncio.to_thread(_sync_compendium_assets)

    await sync_compendium_assets()

    # Бот с нейросетью: пользователь-бот + ЛС и приветствие каждому (раз)
    from app import ai as _ai
    await _ai.startup()

    from app.compendium import poller as compendium_poller
    from app import apk_mirror

    scheduler = AsyncIOScheduler()
    scheduler.add_job(cleanup_expired_messages, "interval", hours=1)
    # Сезонная заставка: перепроверка в 00:01 МСК (21:01 UTC) — смена сезона
    scheduler.add_job(sync_compendium_assets, "cron", hour=21, minute=1, misfire_grace_time=3600)
    # Файлы кружков старше CIRCLE_TTL_DAYS — раз в 6 ч и сразу при старте
    # (сообщения остаются, см. app/circles.py)
    from app import circles as _circles
    scheduler.add_job(_circles.cleanup_expired_circles, "interval", hours=6, coalesce=True, max_instances=1)
    scheduler.add_job(_circles.cleanup_expired_circles, "date", run_date=datetime.now(timezone.utc) + timedelta(seconds=90))
    # постеры для кружков, загруженных до появления постеров (один раз при старте)
    scheduler.add_job(_circles.backfill_posters, "date", run_date=datetime.now(timezone.utc) + timedelta(seconds=120))
    # Финал сезона: 1-го числа в 12:00 МСК (09:00 UTC) закрываем прошлый
    # месяц — снапшот таблицы, карточка-подиум, титул чемпиона. Полдень —
    # зазор для parse-рецеков и ночных даунтаймов OpenDota. Идемпотентно.
    # Джобстор in-memory, поэтому misfire_grace спасает только живой
    # процесс; рестарт поверх крона страхует прогон при старте ниже
    # (внутри finalize_season гард: 1-го числа до полудня МСК — рано).
    from app.compendium import finale as finale_mod
    scheduler.add_job(
        finale_mod.finalize_season, "cron", day=1, hour=9, minute=0,
        misfire_grace_time=20 * 3600, coalesce=True, max_instances=1,
    )
    scheduler.add_job(
        finale_mod.finalize_season, "date",
        run_date=datetime.now(timezone.utc),
        misfire_grace_time=3600,
    )
    # Ночной бэкап базы: 04:00 МСК (01:00 UTC), храним последние 14 дампов.
    # misfire_grace: если сервер спал в 4 утра — догоняем в течение дня.
    from app import backups as backups_mod
    scheduler.add_job(
        backups_mod.run_backup, "cron", hour=1, minute=0,
        misfire_grace_time=12 * 3600, coalesce=True, max_instances=1,
    )
    # Вложения (фото/голосовые/видео) — на тот же WebDAV инкрементально,
    # через 20 минут после дампа (04:20 МСК); без BACKUP_WEBDAV_URL — no-op.
    scheduler.add_job(
        backups_mod.run_uploads_backup, "cron", hour=1, minute=20,
        misfire_grace_time=12 * 3600, coalesce=True, max_instances=1,
    )
    # Возраст свежего дампа — в лог при старте: молчаливо сломанный
    # pg_dump иначе замечаешь только когда бэкап реально понадобился.
    backups_mod.log_health()
    backups_mod.log_uploads_health()
    # Диск под uploads: видео до 50 МБ на файл на маленьком VPS — «место
    # кончается» лучше увидеть в логе деплоя, чем услышать от людей.
    from app import disk as disk_mod
    disk_mod.log_health()
    # «Итоги недели»: Вс 21:00 МСК (18:00 UTC) — топ газа, винрейт,
    # граммар-наци. Пропущенное воскресенье не догоняем; grace 2ч — дольше
    # нельзя: после 00:00 МСК уже понедельник, джоба посчитала бы «новую»
    # пустую неделю и молча срезала бы граммар-базу.
    from app.compendium import weekly as weekly_mod
    scheduler.add_job(
        weekly_mod.week_recap, "cron", day_of_week="sun", hour=18, minute=0,
        misfire_grace_time=2 * 3600, coalesce=True, max_instances=1,
    )
    # «Ёлка» Гандолиума: итог голосования и «пожар» 1 января 00:10 МСК
    # (21:10 UTC 31 декабря) + догон при старте — джобстор in-memory.
    from app.compendium import tree as xmas_tree_mod
    scheduler.add_job(
        xmas_tree_mod.resolve_contest, "cron", month=12, day=31, hour=21, minute=10,
        misfire_grace_time=20 * 3600, coalesce=True, max_instances=1,
    )
    scheduler.add_job(
        xmas_tree_mod.resolve_contest, "date",
        run_date=datetime.now(timezone.utc) + timedelta(seconds=150),
    )
    # «🎮 в Доте сейчас»: Steam presence раз в 2 мин (без STEAM_API_KEY спит).
    from app import steam_presence as presence_mod
    scheduler.add_job(
        presence_mod.poll_presence, "interval",
        seconds=presence_mod.PRESENCE_POLL_SEC, max_instances=1, coalesce=True,
    )
    # Напоминания из «Заметок»: раз в 30с постим созревшие + Web Push.
    from app import notes as notes_mod
    scheduler.add_job(
        notes_mod.fire_due_reminders, "interval",
        seconds=30, max_instances=1, coalesce=True,
    )
    # Зеркало APK: первый прогон сразу при старте (next_run_time=now),
    # дальше проверка раз в 30 минут — новый релиз mobile-latest подтянется
    # сам без передеплоя.
    scheduler.add_job(
        apk_mirror.sync_apk, "interval",
        minutes=30, max_instances=1, coalesce=True,
        next_run_time=datetime.now(timezone.utc),
    )
    # Покер: забытые столы старше 6ч закрываются сами (висели в чатах днями).
    scheduler.add_job(
        poker.close_stale_tables, "interval",
        minutes=30, max_instances=1, coalesce=True,
        next_run_time=datetime.now(timezone.utc) + timedelta(seconds=90),
    )
    # Гандолиум: катки → задания → газ → карточки. Интервалы бережём под
    # бесплатный лимит OpenDota (2000 запросов/день).
    scheduler.add_job(
        compendium_poller.poll_matches, "interval",
        minutes=max(5, settings.DOTA_POLL_MINUTES), max_instances=1, coalesce=True,
    )
    scheduler.add_job(
        compendium_poller.recheck_parses, "interval",
        minutes=20, max_instances=1, coalesce=True,
    )
    scheduler.add_job(
        compendium_poller.refresh_ranks, "interval",
        hours=1, max_instances=1, coalesce=True,
    )
    # Понедельник 03:25 МСК = 00:25 UTC — «Дно недели» (внутри проверка дня).
    # misfire_grace_time: рестарт/даунтайм в понедельник утром не должен
    # оставить чат без трибунала — джоба догонит в течение 20 часов
    # (guard по дню недели в МСК не даст ей уехать на вторник).
    scheduler.add_job(
        compendium_poller.weekly_roast, "cron", hour=0, minute=25,
        misfire_grace_time=20 * 3600, coalesce=True,
    )
    scheduler.start()

    yield

    scheduler.shutdown()


app = FastAPI(title="GandolaChat", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Static file serving for uploads
Path(settings.UPLOAD_DIR).mkdir(exist_ok=True)
# /uploads — своей ручкой с HTTP Range (см. uploads_static.py): StaticFiles
# из starlette 0.37 Range не умеет, и голосовые на десктопе не перематывались.
from app import uploads_static  # noqa: E402
app.include_router(uploads_static.router)

# PWA bundle for the web client (built from mobile/ via `npm run build:web`,
# output copied to server/web/). Mounted at /app so the iPhone "Add to Home
# Screen" PWA lives at https://<host>/app/. html=True serves index.html on
# directory hits and for unknown subroutes (SPA routing). Missing-directory
# is tolerated so the server starts even before the first web build.
_PWA_DIR = Path(__file__).parent.parent / "web"
if _PWA_DIR.is_dir():
    app.mount("/app", StaticFiles(directory=str(_PWA_DIR), html=True), name="pwa")

app.include_router(auth.router)
app.include_router(users.router)
app.include_router(chats.router)
app.include_router(poker.router)
app.include_router(dota.router)
app.include_router(compendium.router)
app.include_router(apk_mirror.router)
from app import notes as _notes
app.include_router(_notes.router)
from app.api import polls as _polls
app.include_router(_polls.router)
from app.api import bugreport as _bugreport  # «Нашёл баг» — логи файлом в ЛС админу
app.include_router(_bugreport.router)
from app.api import tree as _tree  # «Ёлка» Гандолиума: магазин, подарки, голосование
app.include_router(_tree.router)


@app.websocket("/ws")
async def ws_route(
    websocket: WebSocket,
    token: str = Query(...),
    db: AsyncSession = Depends(get_db),
):
    from jose import JWTError, jwt
    from app.models import User
    try:
        payload = jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
        user_id = int(payload["sub"])
    except Exception:
        await websocket.close(code=4001)
        return

    result = await db.execute(select(User).where(User.id == user_id))
    user = result.scalar_one_or_none()
    if not user:
        await websocket.close(code=4001)
        return

    await websocket_endpoint(websocket, user_id, db)


async def cleanup_expired_messages():
    async with AsyncSessionLocal() as db:
        now = datetime.now(timezone.utc)
        await db.execute(
            Message.__table__.delete().where(
                Message.expires_at.is_not(None),
                Message.expires_at < now,
            )
        )
        await db.commit()



@app.get("/health")
async def health():
    return {"status": "ok"}
