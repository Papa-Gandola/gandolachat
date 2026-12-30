"""API Гандолиума: мой прогресс, таблица сезона, полка трофеев.

Все ответы собираются из строк DotaMatch/QuestCompletion теми же функциями,
что и движок — «что видишь на экране» и «что засчитал поллер» не расходятся.
"""
from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import select, func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models import User, Bet, DotaMatch, CompendiumProfile, QuestCompletion, SeasonResult, SeasonPrize
from app.compendium.finale import month_gen
from app.auth import get_current_user
from app.compendium.engine import (
    current_season, day_key_of, week_key_of, level_for_gas, level_progress,
    LEVEL_CAP, NEW_CURVE_FROM,
)
from app.compendium.quests import (
    BY_ID, QUESTS, active_quests, secret_quests, daily_pool, weekly_pool, daily_rotation, weekly_rotation,
)
from app.compendium.themes import quest_name, theme_for, abstinence_stats, advent_stats
from app.compendium import poller

router = APIRouter(prefix="/api/compendium", tags=["compendium"])

_INTRO_VERSION: str | None = None


def reset_intro_version() -> None:
    """Сброс кэша отпечатка — зовёт синк ролика в main.py, когда подменил файл
    (сезонная заставка переключается в полночь МСК без рестарта)."""
    global _INTRO_VERSION
    _INTRO_VERSION = None


def intro_version() -> str:
    """Отпечаток ролика-заставки (uploads/compendium/intro.mp4). Клиенты
    запоминают «отключить заставку» ВМЕСТЕ с ним: заменил видео в репо →
    деплой → отпечаток другой → флаг слетает, ролик покажется каждому ещё
    раз (просьба хозяина 30.09). Считается один раз на процесс: файл
    синкается из assets только при старте."""
    global _INTRO_VERSION
    if _INTRO_VERSION is None:
        import hashlib
        from pathlib import Path
        from app.config import settings
        p = Path(settings.UPLOAD_DIR) / "compendium" / "intro.mp4"
        try:
            h = hashlib.sha256()
            with open(p, "rb") as f:
                h.update(f.read(1 << 20))  # первый мегабайт — ролики различить хватает
            h.update(str(p.stat().st_size).encode())
            _INTRO_VERSION = h.hexdigest()[:12]
        except OSError:
            _INTRO_VERSION = "none"
    return _INTRO_VERSION


# === Косметика: пороги разблокировок (уровни навсегда, comp_max_level) ===
UNLOCKS = {
    "badge": 2,           # ⛽ рядом с ником
    "title": 4,           # титул под ником (из заработанных)
    "color": 6,           # цвет ника
    "frame_lime": 8,      # лаймовая рамка аватарки
    "dota_gold": 10,      # золотой /dota
    "frame_animated": 12, # переливающаяся рамка
    # --- октябрь 2026, потолок 30 (фаза 1 — то, что видно в чате у всех) ---
    "badge_emoji": 13,    # свой значок-эмодзи у ника вместо ⛽ (из BADGE_EMOJI)
    "palette2": 14,       # вторая палитра цветов ника (NAME_PALETTE_2)
    "glow": 15,           # свечение ника
    "bubble": 17,         # цветная обводка своих сообщений
    "custom_title": 19,   # свой титул, любой текст до 20 символов
    "frame_legend": 25,   # легендарная рамка
    "star": 30,           # звезда легенды у ника
    # --- фаза 2, первая ласточка (хозяин спросил «где рубашки», 02.10) ---
    "card_back": 16,      # рубашка карт в покере (из CARD_BACKS) — видят все за столом
}
# Рубашки карт в покере (ур.16): рисуют клиенты по имени (десктоп
# components/CardBack.tsx, мобилка components/CardBack.tsx), сервер только
# хранит имя и раздаёт его в местах стола (PokerSeatOut.card_back)
CARD_BACKS = ["lime", "blood", "gold", "pumpkin", "ice", "void"]
# Палитра Гандолы для цветных ников
NAME_PALETTE = [
    "#c6ff3d", "#57f287", "#fee75c", "#faa61a", "#ff6a5e",
    "#eb459e", "#a78bda", "#5865f2", "#00b0f4", "#ffd24a",
]
# Вторая палитра (ур.14): тыква, кровь, яд, лёд, кость…
NAME_PALETTE_2 = [
    "#ff8c00", "#ff3d3d", "#b23cff", "#00e5ff", "#7fff00",
    "#ff69b4", "#f5deb3", "#40e0d0", "#ffa07a", "#c0c0c0",
]
# Значки-эмодзи у ника (ур.13) — набор фиксированный, чтобы не рисовали что попало
BADGE_EMOJI = ["🎃", "💀", "👑", "🔥", "⚡", "🐺", "🦇", "🧛", "🧟", "☠️", "🕷️", "🌙"]
FRAMES = ("lime", "animated", "legend", "gold", "silver", "bronze")
LEVEL_FRAMES = {"lime": "frame_lime", "animated": "frame_animated", "legend": "frame_legend"}
# Рамки за подиум сезона — открываются МЕСТОМ в season_results, не уровнем.
PODIUM_FRAME_PLACE = {"gold": 1, "silver": 2, "bronze": 3}


async def _champion_titles(db: AsyncSession, user_id: int) -> list[str]:
    """Титулы чемпионов сезонов — «Чемпион сентября» за 1-е место. Они за
    МЕСТО, не за уровень: PATCH пускает их мимо уровневого замка."""
    champ_res = await db.execute(
        select(SeasonResult.season)
        .where(SeasonResult.user_id == user_id, SeasonResult.place == 1)
        .order_by(SeasonResult.season)
    )
    return [f"Чемпион {month_gen(season)}" for (season,) in champ_res.all()]


async def _earned_titles(db: AsyncSession, user_id: int) -> list[str]:
    """Титулы со всех сезонов — «полка навсегда»."""
    res = await db.execute(
        select(QuestCompletion.quest_id).where(QuestCompletion.user_id == user_id).distinct()
    )
    titles = []
    for (qid,) in res.all():
        q = BY_ID.get(qid)
        if q and q.title and q.title not in titles:
            titles.append(q.title)
    for t in await _prize_titles(db, user_id):
        if t not in titles:
            titles.append(t)
    return titles


async def _xmas_titles(db: AsyncSession, user_id: int) -> list[str]:
    """«Ёлка года <год>» — победитель голосования ёлок (compendium/tree.py), навсегда."""
    from app.models import XmasContest
    res = await db.execute(
        select(XmasContest.year).where(XmasContest.winner_user_id == user_id).order_by(XmasContest.year)
    )
    return [f"Ёлка года {year}" for (year,) in res.all()]


async def _prize_titles(db: AsyncSession, user_id: int) -> list[str]:
    """Титулы-награды (за место в сезоне, за ёлку года): носятся с любого
    уровня — уровневый замок PATCH /cosmetics на них не распространяется."""
    return [*await _champion_titles(db, user_id), *await _xmas_titles(db, user_id)]


async def _podium_frames(db: AsyncSession, user_id: int) -> dict:
    """Какие рамки за подиум заработаны (место 1/2/3 в ЛЮБОМ сезоне)."""
    res = await db.execute(
        select(SeasonResult.place)
        .where(SeasonResult.user_id == user_id, SeasonResult.place <= 3)
    )
    places = {p for (p,) in res.all()}
    return {"gold": 1 in places, "silver": 2 in places, "bronze": 3 in places}


def _cosmetics_dict(user: User, earned: list[str], podium: dict | None = None) -> dict:
    return {
        "max_level": user.comp_max_level or 0,
        "level_cap": LEVEL_CAP,
        "badge": user.comp_badge,
        "title": user.comp_title,
        "color": user.comp_color,
        "frame": user.comp_frame,
        # Косметика 13–30 (октябрь 2026): {badge_emoji, glow, bubble, custom_title, star}
        "extra": user.comp_extra or {},
        "earned_titles": earned,
        "palette": NAME_PALETTE,
        "palette2": NAME_PALETTE_2,
        "badge_emojis": BADGE_EMOJI,
        "card_backs": CARD_BACKS,
        "unlocks": UNLOCKS,
        # Рамки за подиум сезона: заработано местом, не уровнем.
        "podium_frames": podium or {"gold": False, "silver": False, "bronze": False},
    }


# Бинго — по ЖИВЫМ пасхалкам сезона (20 клеток): снятые с ротаций в сетку
# не входят, их выполнения остаются на полке трофеев (quests.secret_quests).


async def _bingo(db: AsyncSession, user_id: int, season: str) -> list[dict]:
    """«Бинго» тайных (просьба хозяина 01.10): клетка на каждую пасхалку,
    открытые — за ВСЁ время (коллекция, не сезон), с датой первого открытия
    и числом повторов. Закрытые клетки несут только id/num — ни названия,
    ни описания: они тайные. Таблица только своя — в /user/{id} не отдаётся."""
    secrets = secret_quests(season)
    ids = [q.id for q in secrets]
    res = await db.execute(
        select(
            QuestCompletion.quest_id,
            func.min(QuestCompletion.completed_at),
            func.count(QuestCompletion.id),
        )
        .where(QuestCompletion.user_id == user_id, QuestCompletion.quest_id.in_(ids))
        .group_by(QuestCompletion.quest_id)
    )
    opened = {qid: (first_at, int(n or 0)) for qid, first_at, n in res.all()}
    cells = []
    for q in secrets:
        cell: dict = {"id": q.id, "num": q.num, "open": q.id in opened}
        if cell["open"]:
            first_at, n = opened[q.id]
            cell.update({
                "name": quest_name(q, season), "desc": q.desc, "gas": q.gas,
                "first_at": first_at.isoformat() if first_at else None, "count": n,
                **({"title": q.title} if q.title else {}),
            })
        cells.append(cell)
    return cells


def _hero_detail(q, ctx, now) -> dict | None:
    """`heroes` для задания с разрезом по героям (quests.Quest.heroes)."""
    if q.heroes is None:
        return None
    try:
        rows = q.heroes(ctx, now)
    except Exception:
        return None
    from app.compendium.heroes import hero_detail
    return hero_detail(rows, q.hero_pool)


def _quest_dict(q, done: bool = False, progress: tuple | None = None, season: str | None = None,
                ctx=None, now=None) -> dict:
    d = {
        # Название — с сезонной шкуркой (октябрь: хеллоуин), id/газ/предикат те же
        "id": q.id, "num": q.num, "name": quest_name(q, season), "desc": q.desc,
        "gas": q.gas, "cat": q.category, "needs_parse": q.needs_parse,
        "done": done,
    }
    if progress is not None:
        d["progress"], d["target"] = progress
    if q.title:
        d["title"] = q.title
    if ctx is not None and now is not None:
        heroes = _hero_detail(q, ctx, now)
        if heroes is not None:
            d["heroes"] = heroes
    return d


@router.get("/me")
async def my_compendium(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    season = current_season()
    now = datetime.now(timezone.utc)
    today = day_key_of(now)
    this_week = week_key_of(now)

    if current_user.dota_account_id is None:
        return {"linked": False, "season": season, "theme": theme_for(season), "intro_version": intro_version()}

    ctx = await poller._build_ctx(db, current_user, season)
    keys = ctx.completion_keys

    daily_active = daily_rotation(today)
    weekly_active = weekly_rotation(this_week)
    daily = [
        _quest_dict(BY_ID[qid], done=(qid, today) in keys, season=season, ctx=ctx, now=now)
        for qid in daily_active
    ]
    weekly = [
        _quest_dict(BY_ID[qid], done=(qid, this_week) in keys, season=season, ctx=ctx, now=now)
        for qid in weekly_active
    ]

    # Полные пулы (для разворота «показать все»): активные помечены. Отдаём
    # отдельными полями — старые клиенты продолжают видеть только тройки.
    def _pool(pool_ids: list[str], active_ids: list[str], period_key: str) -> list[dict]:
        out = []
        for qid in sorted(pool_ids, key=lambda i: BY_ID[i].num):
            d = _quest_dict(BY_ID[qid], done=(qid, period_key) in keys, season=season, ctx=ctx, now=now)
            d["active"] = qid in active_ids
            out.append(d)
        return out

    daily_pool_out = _pool(daily_pool(season), daily_active, today)
    weekly_pool_out = _pool(weekly_pool(season), weekly_active, this_week)

    season_quests = []
    for q in active_quests(season):
        if q.category != "season":
            continue
        done = (q.id, season) in keys
        prog = None
        if q.progress is not None:
            try:
                prog = q.progress(ctx)
            except Exception:
                prog = None
        season_quests.append(_quest_dict(q, done=done, progress=prog, season=season, ctx=ctx, now=now))

    team = [
        _quest_dict(q, done=(q.id, season) in keys, season=season)
        for q in active_quests(season) if q.category == "team"
    ]

    comp_res = await db.execute(
        select(QuestCompletion)
        .where(QuestCompletion.user_id == current_user.id, QuestCompletion.season == season)
        .order_by(QuestCompletion.completed_at.desc())
    )
    season_completions = list(comp_res.scalars().all())
    season_qids = {c.quest_id for c in season_completions}

    # Анти-ачивки показываем списком — пусть боятся. Пасхалки не светим.
    # «done» — только по ТЕКУЩЕМУ сезону (прошлогодний «Донор крови» не в счёт).
    anti = [
        _quest_dict(q, done=q.id in season_qids, season=season)
        for q in active_quests(season) if q.category == "anti"
    ]

    trophies = []
    for c in season_completions:
        q = BY_ID.get(c.quest_id)
        if not q:
            continue
        trophies.append({
            "quest_id": c.quest_id, "name": quest_name(q, season), "cat": q.category,
            # Своя полка: полное описание, включая тайные (сам же выполнил).
            "desc": q.desc,
            "gas": c.gas, "completed_at": c.completed_at.isoformat(),
            **({"title": q.title} if q.title else {}),
        })

    prof_res = await db.execute(
        select(CompendiumProfile).where(
            CompendiumProfile.user_id == current_user.id,
            CompendiumProfile.season == season,
        )
    )
    prof = prof_res.scalar_one_or_none()
    gas = prof.gas if prof else 0

    wins = sum(1 for r in ctx.rows if r.is_win)
    earned = await _earned_titles(db, current_user.id)
    lp_cur, lp_target = level_progress(gas, season)
    return {
        "linked": True,
        "cosmetics": _cosmetics_dict(current_user, earned, await _podium_frames(db, current_user.id)),
        "season": season,
        # Тема сезона (октябрь — "halloween": паутина в шапке; ноябрь —
        # "nonut": счётчик воздержания) и отпечаток ролика-заставки
        # (сменился — заставку показать заново)
        "theme": theme_for(season),
        "intro_version": intro_version(),
        # «Недрочабрь»: дни с последнего срыва (10+ смертей) и календарь
        # срывов. Считается всегда, клиенты рисуют при theme == "nonut".
        "abstinence": abstinence_stats(ctx.rows, now),
        # «Рождество»: адвент-календарь — дни с каткой / с победой. Считается
        # всегда, клиенты рисуют при theme == "xmas".
        "advent": advent_stats(ctx.rows, now),
        "gas": gas,
        "level": level_for_gas(gas, season),
        "level_progress": lp_cur,
        "level_target": lp_target,
        # Потолок — только у сезонов на новой шкале: клиенты пишут «МАКС» по
        # level >= level_cap, а сентябрьский «40-й» по старой линейке — не
        # потолок (деплой до 1 октября иначе показал бы «МАКС · 30» у 40-го)
        "level_cap": LEVEL_CAP if season >= NEW_CURVE_FROM else None,
        "matches": len(ctx.rows),
        "wins": wins,
        "rank_tier": current_user.dota_rank_tier,
        "leaderboard_rank": current_user.dota_leaderboard_rank,
        "daily": daily,
        "weekly": weekly,
        "daily_pool": daily_pool_out,
        "weekly_pool": weekly_pool_out,
        "season_quests": season_quests,
        "team": team,
        "anti": anti,
        "trophies": trophies,
        # «Бинго» тайных — только своё, за всё время
        "bingo": await _bingo(db, current_user.id, season),
    }


class CosmeticsIn(BaseModel):
    badge: bool | None = None
    title: str | None = None       # "" = снять титул
    color: str | None = None       # "" = сбросить цвет
    frame: str | None = None       # "" = без рамки
    # Косметика 13–30: частичное обновление ключей {badge_emoji, glow, bubble,
    # custom_title, star}; пустое/false значение = снять
    extra: dict | None = None


@router.patch("/cosmetics")
async def update_cosmetics(
    data: CosmeticsIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Выбор косметики. Снять можно всегда; надеть — только открытое уровнем
    (comp_max_level, копится навсегда) и, для титулов, реально заработанное."""
    lvl = current_user.comp_max_level or 0

    if data.badge is not None:
        if data.badge and lvl < UNLOCKS["badge"]:
            raise HTTPException(400, f"Значок ⛽ открывается на уровне {UNLOCKS['badge']}")
        current_user.comp_badge = data.badge

    if data.title is not None:
        t = data.title.strip()
        if not t:
            current_user.comp_title = None
        else:
            # Чемпионский титул и «Ёлка года» — награды за место/голосование,
            # носятся с любого уровня (замок — только на титулы за задания)
            if lvl < UNLOCKS["title"] and t not in await _prize_titles(db, current_user.id):
                raise HTTPException(400, f"Титулы открываются на уровне {UNLOCKS['title']}")
            earned = await _earned_titles(db, current_user.id)
            if t not in earned:
                raise HTTPException(400, "Такой титул ещё не заработан")
            current_user.comp_title = t[:40]

    if data.color is not None:
        c = data.color.strip()
        if not c:
            current_user.comp_color = None
        else:
            if lvl < UNLOCKS["color"]:
                raise HTTPException(400, f"Цвет ника открывается на уровне {UNLOCKS['color']}")
            if c in NAME_PALETTE_2:
                if lvl < UNLOCKS["palette2"]:
                    raise HTTPException(400, f"Вторая палитра открывается на уровне {UNLOCKS['palette2']}")
            elif c not in NAME_PALETTE:
                raise HTTPException(400, "Только цвета из палитры Гандолы")
            current_user.comp_color = c

    if data.frame is not None:
        f = data.frame.strip()
        if not f:
            current_user.comp_frame = None
        else:
            if f not in FRAMES:
                raise HTTPException(400, "Нет такой рамки")
            if f in PODIUM_FRAME_PLACE:
                place = PODIUM_FRAME_PLACE[f]
                has = await db.execute(
                    select(SeasonResult.id)
                    .where(SeasonResult.user_id == current_user.id, SeasonResult.place == place)
                    .limit(1)
                )
                if has.first() is None:
                    medal = {1: "🥇 1-е", 2: "🥈 2-е", 3: "🥉 3-е"}[place]
                    raise HTTPException(400, f"Эта рамка — за {medal} место в сезоне")
            else:
                need = UNLOCKS[LEVEL_FRAMES[f]]
                if lvl < need:
                    raise HTTPException(400, f"Эта рамка открывается на уровне {need}")
            current_user.comp_frame = f

    if data.extra is not None:
        ex = dict(current_user.comp_extra or {})
        e = data.extra

        def _need(key: str, label: str) -> None:
            if lvl < UNLOCKS[key]:
                raise HTTPException(400, f"{label} открывается на уровне {UNLOCKS[key]}")

        if "badge_emoji" in e:
            v = str(e.get("badge_emoji") or "").strip()
            if v:
                _need("badge_emoji", "Значок-эмодзи")
                if v not in BADGE_EMOJI:
                    raise HTTPException(400, "Такого значка нет в наборе")
                ex["badge_emoji"] = v
            else:
                ex.pop("badge_emoji", None)
        if "glow" in e:
            if e.get("glow"):
                _need("glow", "Свечение ника")
                ex["glow"] = True
            else:
                ex.pop("glow", None)
        if "bubble" in e:
            v = str(e.get("bubble") or "").strip()
            if v:
                _need("bubble", "Обводка сообщений")
                if v not in NAME_PALETTE and v not in NAME_PALETTE_2:
                    raise HTTPException(400, "Только цвета из палитры Гандолы")
                ex["bubble"] = v
            else:
                ex.pop("bubble", None)
        if "custom_title" in e:
            v = str(e.get("custom_title") or "").strip()
            if v:
                _need("custom_title", "Свой титул")
                if len(v) > 20:
                    raise HTTPException(400, "Свой титул — до 20 символов")
                ex["custom_title"] = v
            else:
                ex.pop("custom_title", None)
        if "star" in e:
            if e.get("star"):
                _need("star", "Звезда легенды")
                ex["star"] = True
            else:
                ex.pop("star", None)
        if "card_back" in e:
            v = str(e.get("card_back") or "").strip()
            if v:
                _need("card_back", "Рубашка карт")
                if v not in CARD_BACKS:
                    raise HTTPException(400, "Такой рубашки нет в наборе")
                ex["card_back"] = v
            else:
                ex.pop("card_back", None)
        current_user.comp_extra = ex or None

    await db.commit()
    await db.refresh(current_user)

    from app.api.users import _broadcast_profile
    await _broadcast_profile(db, current_user)

    earned = await _earned_titles(db, current_user.id)
    return _cosmetics_dict(current_user, earned, await _podium_frames(db, current_user.id))


@router.get("/seasons")
async def seasons_archive(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Архив закрытых сезонов: финальные таблицы со снапшот-никами."""
    res = await db.execute(
        select(SeasonResult).order_by(SeasonResult.season.desc(), SeasonResult.place)
    )
    grouped: dict[str, list[dict]] = {}
    for r in res.scalars().all():
        grouped.setdefault(r.season, []).append({
            "place": r.place, "user_id": r.user_id, "username": r.username,
            "gas": r.gas, "level": r.level,
            "quests_done": r.quests_done, "anti_count": r.anti_count,
        })
    out = [
        {"season": s, "season_name": month_gen(s), "rows": rows}
        for s, rows in grouped.items()
    ]
    return out[:12]


# ======================= Ставки =======================
from app.compendium import bets as bets_mod


class BetIn(BaseModel):
    target_id: int
    market: str
    side: str
    line: int | None = None  # только для streak (2/3/5); линии kills/kda считает сервер
    stake: int
    # Ва-банк (хозяин, 02.10): весь газ сезона одной ставкой, потолок 500 не
    # действует; в компендиум-чаты уходит объявление с пушем всем. stake при
    # этом игнорируется — сервер сам берёт остаток.
    all_in: bool = False


def _bet_dict(b: Bet, names: dict[int, str]) -> dict:
    return {
        "id": b.id,
        "bettor_id": b.bettor_id, "bettor": names.get(b.bettor_id, "?"),
        "target_id": b.target_id, "target": names.get(b.target_id, "?"),
        "market": b.market, "side": b.side, "line": b.line,
        "label": bets_mod.describe({"market": b.market, "side": b.side, "line": b.line}),
        "stake": b.stake, "status": b.status,
        "progress": b.progress, "payout": b.payout,
        "placed_at": b.placed_at.isoformat(),
        "resolved_at": b.resolved_at.isoformat() if b.resolved_at else None,
        "pending_parse": b.market == "roshan" and b.status == "open" and b.match_id is not None,
    }


@router.get("/bets")
async def bets_overview(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Ставки: мой газ, цели с персональными линиями, открытые ставки всех
    (социалка — всё на виду), моя недавняя история."""
    season = current_season()
    prof_res = await db.execute(
        select(CompendiumProfile.gas).where(
            CompendiumProfile.user_id == current_user.id,
            CompendiumProfile.season == season,
        )
    )
    my_gas = prof_res.scalar_one_or_none() or 0

    linked_res = await db.execute(
        select(User).where(User.dota_account_id.is_not(None), User.is_approved.is_(True))
    )
    linked = list(linked_res.scalars().all())
    names = {u.id: u.username for u in linked}
    targets = []
    for u in linked:
        lines = await bets_mod.lines_for(db, u.id)
        targets.append({
            "user_id": u.id, "username": u.username, "avatar_url": u.avatar_url,
            "kills_line": lines["kills"], "kda_line": lines["kda"],
            "roshan_line": bets_mod.ROSHAN_LINE,
            "is_me": u.id == current_user.id,
        })

    open_res = await db.execute(
        select(Bet).where(Bet.status == "open").order_by(Bet.placed_at.desc())
    )
    open_bets = list(open_res.scalars().all())
    mine_res = await db.execute(
        select(Bet)
        .where(Bet.bettor_id == current_user.id, Bet.status != "open")
        .order_by(Bet.resolved_at.desc())
        .limit(20)
    )
    history = list(mine_res.scalars().all())
    # Имена для ставок людей вне targets (отвязались после ставки)
    extra_ids = {b.bettor_id for b in open_bets + history} | {b.target_id for b in open_bets + history}
    missing = extra_ids - set(names)
    if missing:
        extra_res = await db.execute(select(User.id, User.username).where(User.id.in_(missing)))
        names.update({uid: uname for uid, uname in extra_res.all()})

    return {
        "season": season,
        "my_gas": my_gas,
        "linked": current_user.dota_account_id is not None,
        "stake_min": bets_mod.STAKE_MIN,
        "stake_max": bets_mod.STAKE_MAX,
        "streak_stake_max": bets_mod.STREAK_STAKE_MAX,
        "targets": targets,
        "open": [_bet_dict(b, names) for b in open_bets],
        "my_recent": [_bet_dict(b, names) for b in history],
    }


@router.post("/bets")
async def place_bet(
    data: BetIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Поставить ⛽. Анти-руин зашит в валидацию: на себя — только «за
    успех», рынка смертей нет, линии считает сервер, эскроу сразу."""
    if current_user.dota_account_id is None:
        raise HTTPException(400, "Ставки — только для привязанных к Dota (нужен твой account_id для честности)")
    if data.market not in bets_mod.MARKETS:
        raise HTTPException(400, "Нет такого рынка")
    target = await db.get(User, data.target_id)
    if not target or target.dota_account_id is None:
        raise HTTPException(400, "Цель не привязана к Dota")
    on_self = target.id == current_user.id

    # Стороны: match — win/lose, streak — только win, остальные over/under.
    valid_sides = {"match": ("win", "lose"), "streak": ("win",),
                   "kills": ("over", "under"), "kda": ("over", "under"),
                   "roshan": ("over", "under")}[data.market]
    if data.side not in valid_sides:
        raise HTTPException(400, "Нет такой стороны ставки")
    # Анти-руин: на себя нельзя ставить на ПЛОХОЙ исход — никакой мотивации
    # фидить/руинить свои (и чужие!) катки.
    if on_self and data.side in ("lose", "under"):
        raise HTTPException(400, "На себя — только за успех. Руин не оплачивается 🙂")

    # Линии: kills/kda — от средних цели (анти-принтер), roshan — фикс.
    if data.market == "streak":
        line = data.line or 0
        if line not in bets_mod.STREAK_STAKE_MAX:
            raise HTTPException(400, "Стрик бывает 2, 3 или 5 побед")
    elif data.market in ("kills", "kda"):
        lines = await bets_mod.lines_for(db, target.id)
        line = lines[data.market]
    elif data.market == "roshan":
        line = bets_mod.ROSHAN_LINE
    else:
        line = 0

    season = current_season()
    stake = data.stake
    if data.all_in:
        # Ва-банк: весь газ сезона, мимо потолка. На стрик нельзя — там
        # выплата ×2^K и свой потолок стейка, джекпот бы улетел в космос.
        if data.market == "streak":
            raise HTTPException(400, "Ва-банк — только на исход, убийства, KDA или рошанов")
        gas_res = await db.execute(
            select(CompendiumProfile.gas).where(
                CompendiumProfile.user_id == current_user.id,
                CompendiumProfile.season == season,
            )
        )
        stake = int(gas_res.scalar_one_or_none() or 0)
        if stake < bets_mod.STAKE_MIN:
            raise HTTPException(400, f"Для ва-банка нужно хотя бы {bets_mod.STAKE_MIN}⛽")
    else:
        cap = bets_mod.STREAK_STAKE_MAX[line] if data.market == "streak" else bets_mod.STAKE_MAX
        if not (bets_mod.STAKE_MIN <= stake <= cap):
            raise HTTPException(400, f"Ставка от {bets_mod.STAKE_MIN} до {cap}⛽ на этот рынок")

    existing = await db.execute(
        select(Bet.id).where(
            Bet.bettor_id == current_user.id,
            Bet.target_id == target.id,
            Bet.status == "open",
        ).limit(1)
    )
    if existing.first() is not None:
        raise HTTPException(400, "У тебя уже есть открытая ставка на этого игрока — дождись развязки")

    ok = await bets_mod.try_debit(db, current_user.id, season, stake)
    if not ok:
        raise HTTPException(400, "Не хватает газа в этом сезоне — катай и закрывай задания")
    # «Проигранные ставки могут опустить уровень» (решение хозяина) — но
    # опускаем при ПРОИГРЫШЕ (bets._finish), не при размещении: ва-банк на
    # размещении обнулял бы газ и снимал всю косметику сразу, а выигрыш её
    # не возвращал (ревью 02.10). Эскроу уровень не трогает.

    bet = Bet(
        bettor_id=current_user.id, target_id=target.id, season=season,
        market=data.market, side=data.side, line=line, stake=stake,
    )
    db.add(bet)
    try:
        await db.commit()
    except IntegrityError:
        # Гонка двух параллельных ставок на одну пару: проигравший уникальный
        # индекс uq_bets_open_pair откатывается ВМЕСТЕ с эскроу — газ цел
        await db.rollback()
        raise HTTPException(400, "У тебя уже есть открытая ставка на этого игрока — дождись развязки")
    await db.refresh(bet)

    if data.all_in:
        await _announce_all_in(db, current_user, target, bet)

    prof_res = await db.execute(
        select(CompendiumProfile.gas).where(
            CompendiumProfile.user_id == current_user.id,
            CompendiumProfile.season == season,
        )
    )
    names = {current_user.id: current_user.username, target.id: target.username}
    return {"bet": _bet_dict(bet, names), "my_gas": prof_res.scalar_one_or_none() or 0, "all_in": data.all_in}


ALL_IN_ROAST = "Чел реально еб*нутый, поверил в себя. Ну верим верим"


async def _announce_all_in(db: AsyncSession, bettor: User, target: User, bet: Bet) -> None:
    """Ва-банк — событие для всех: текст от имени ставящего в его
    компендиум-чаты + пуш остальным участникам (просьба хозяина 02.10,
    фраза его же). Ошибка объявления ставку не откатывает — она уже
    закоммичена."""
    from app.compendium.poller import _compendium_chats_for
    from app.models import chat_members
    from app.push import send_push
    from app.ws.handler import post_chat_text

    try:
        chats = await _compendium_chats_for(db, bettor.id)
        label = bets_mod.describe({"market": bet.market, "side": bet.side, "line": bet.line})
    except Exception as e:
        # Сессия после ошибки в pending-rollback — чистим, иначе ответ ручки
        # (чтение газа) упадёт при уже закоммиченной ставке (грабля №2)
        await db.rollback()
        print(f"[bets] all-in announce prep failed: {type(e).__name__}: {e}")
        return
    who = "себя" if target.id == bettor.id else target.username
    text = f"🎰 ВА-БАНК: {bettor.username} поставил всё — {bet.stake}⛽ на {who}: {label}.\n{ALL_IN_ROAST}"
    body = f"{bettor.username} поставил всё ({bet.stake}⛽) на {who}: {label}. {ALL_IN_ROAST}"
    for chat in chats:
        try:
            await post_chat_text(db, chat.id, bettor, text)
            member_res = await db.execute(
                select(chat_members.c.user_id).where(chat_members.c.chat_id == chat.id)
            )
            recipients = [r[0] for r in member_res.all() if r[0] != bettor.id]
            if recipients:
                await send_push(
                    db, recipients, title="🎰 Ва-банк!", body=body,
                    data={"type": "message", "chat_id": chat.id, "is_group": chat.is_group,
                          "chat_name": chat.name, "notification_tag": f"allin-{chat.id}"},
                    channel_id="messages", priority="high",
                )
        except Exception as e:
            await db.rollback()
            print(f"[bets] all-in announce failed in chat {chat.id}: {type(e).__name__}: {e}")


@router.get("/season")
async def season_table(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    season = current_season()
    users_res = await db.execute(select(User).where(User.dota_account_id.is_not(None)))
    users = list(users_res.scalars().all())
    if not users:
        return {"season": season, "rows": []}

    prof_res = await db.execute(
        select(CompendiumProfile).where(
            CompendiumProfile.season == season,
            CompendiumProfile.user_id.in_([u.id for u in users]),
        )
    )
    gas_by_user = {p.user_id: p.gas for p in prof_res.scalars().all()}

    counts_res = await db.execute(
        select(QuestCompletion.user_id, QuestCompletion.quest_id, func.count(QuestCompletion.id))
        .where(
            QuestCompletion.season == season,
            QuestCompletion.user_id.in_([u.id for u in users]),
        )
        .group_by(QuestCompletion.user_id, QuestCompletion.quest_id)
    )
    done_by_user: dict[int, int] = {}
    anti_by_user: dict[int, int] = {}
    for uid, qid, cnt in counts_res.all():
        q = BY_ID.get(qid)
        if not q:
            continue
        if q.category == "anti":
            anti_by_user[uid] = anti_by_user.get(uid, 0) + int(cnt)
        else:
            done_by_user[uid] = done_by_user.get(uid, 0) + int(cnt)

    rows = []
    for u in users:
        gas = gas_by_user.get(u.id, 0)
        rows.append({
            "user_id": u.id,
            "username": u.username,
            "avatar_url": u.avatar_url,
            "gas": gas,
            "level": level_for_gas(gas, season),
            "quests_done": done_by_user.get(u.id, 0),
            "anti_count": anti_by_user.get(u.id, 0),
            "rank_tier": u.dota_rank_tier,
            "leaderboard_rank": u.dota_leaderboard_rank,
            "comp_title": u.comp_title,
            "comp_color": u.comp_color,
            "comp_frame": u.comp_frame,
            "comp_badge": u.comp_badge,
            "comp_extra": u.comp_extra or {},
        })
    rows.sort(key=lambda r: (-r["gas"], r["username"].lower()))
    return {"season": season, "rows": rows, "me": current_user.id}


@router.get("/user/{user_id}")
async def user_trophies(
    user_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Полка трофеев другого игрока (текущий сезон)."""
    user = await db.get(User, user_id)
    if not user:
        raise HTTPException(404, "User not found")
    season = current_season()
    comp_res = await db.execute(
        select(QuestCompletion)
        .where(QuestCompletion.user_id == user_id, QuestCompletion.season == season)
        .order_by(QuestCompletion.completed_at.desc())
    )
    trophies = []
    for c in comp_res.scalars().all():
        q = BY_ID.get(c.quest_id)
        if not q:
            continue
        trophies.append({
            "quest_id": c.quest_id, "name": quest_name(q, season), "cat": q.category,
            # Чужая полка: описание для тултипа, у тайных — интрига «???».
            "desc": "???" if q.category == "secret" else q.desc,
            "gas": c.gas, "completed_at": c.completed_at.isoformat(),
            **({"title": q.title} if q.title else {}),
        })
    prof_res = await db.execute(
        select(CompendiumProfile).where(
            CompendiumProfile.user_id == user_id, CompendiumProfile.season == season
        )
    )
    prof = prof_res.scalar_one_or_none()
    gas = prof.gas if prof else 0
    return {
        "user_id": user_id, "username": user.username, "season": season,
        "gas": gas, "level": level_for_gas(gas, season), "trophies": trophies,
        "rank_tier": user.dota_rank_tier, "leaderboard_rank": user.dota_leaderboard_rank,
    }


# === Приз чемпиону сезона ===================================================
# Пул призов ведёт админ (клиент), розыгрыш — тоже только админ, кнопкой.
# Все остальные видят тизер: «🎁 ???» + подсказки по неделям; финал сезона
# раскрывает приз вместе с чемпионом (см. compendium/prizes.py).
from app.compendium import prizes as prizes_mod


def _require_admin(user: User) -> None:
    if not user.is_admin:
        raise HTTPException(403, "Только админ")


class PrizeIn(BaseModel):
    title: str | None = None
    hint1: str | None = None
    hint2: str | None = None
    hint3: str | None = None
    weight: int | None = None
    active: bool | None = None


def _apply_prize(p: SeasonPrize, data: PrizeIn, creating: bool) -> None:
    if data.title is not None or creating:
        title = (data.title or "").strip()
        if not 1 <= len(title) <= 120:
            raise HTTPException(400, "Название приза — от 1 до 120 символов")
        p.title = title
    for field in ("hint1", "hint2", "hint3"):
        val = getattr(data, field)
        if val is not None:
            val = val.strip()
            if len(val) > 200:
                raise HTTPException(400, "Подсказка — до 200 символов")
            setattr(p, field, val or None)
    if data.weight is not None:
        if not 1 <= data.weight <= 100:
            raise HTTPException(400, "Вес выпадения — от 1 до 100")
        p.weight = data.weight
    if data.active is not None:
        p.active = data.active


@router.get("/prize")
async def prize_teaser(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Тизер приза текущего сезона (видят все) + прошлый раскрытый."""
    return await prizes_mod.teaser(db)


@router.get("/prizes")
async def list_prizes(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _require_admin(current_user)
    rows = (await db.execute(select(SeasonPrize).order_by(SeasonPrize.id))).scalars().all()
    return [prizes_mod.prize_dict(p) for p in rows]


@router.post("/prizes")
async def create_prize(
    data: PrizeIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _require_admin(current_user)
    p = SeasonPrize(weight=1, active=True, created_by=current_user.id)
    _apply_prize(p, data, creating=True)
    db.add(p)
    await db.commit()
    await db.refresh(p)
    return prizes_mod.prize_dict(p)


@router.patch("/prizes/{prize_id}")
async def update_prize(
    prize_id: int,
    data: PrizeIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _require_admin(current_user)
    p = (await db.execute(select(SeasonPrize).where(SeasonPrize.id == prize_id))).scalar_one_or_none()
    if not p:
        raise HTTPException(404, "Приз не найден")
    _apply_prize(p, data, creating=False)
    await db.commit()
    return prizes_mod.prize_dict(p)


@router.delete("/prizes/{prize_id}")
async def delete_prize(
    prize_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _require_admin(current_user)
    p = (await db.execute(select(SeasonPrize).where(SeasonPrize.id == prize_id))).scalar_one_or_none()
    if not p:
        raise HTTPException(404, "Приз не найден")
    # Уже разыгранные сезоны хранят снапшот названия — удаление пула их не трогает
    await db.delete(p)
    await db.commit()
    return {"ok": True}


@router.post("/prize/draw")
async def draw_prize(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Разыграть приз на текущий сезон — только админ, один раз на сезон."""
    _require_admin(current_user)
    try:
        d = await prizes_mod.draw(db, current_user)
        await db.commit()
    except prizes_mod.DrawError as e:
        raise HTTPException(400, str(e))
    except IntegrityError:
        await db.rollback()
        raise HTTPException(400, "Приз на этот сезон уже разыгран")
    print(f"[prize] сезон {d.season}: разыгран «{d.title}» (админ {current_user.username})")
    return await prizes_mod.teaser(db)
