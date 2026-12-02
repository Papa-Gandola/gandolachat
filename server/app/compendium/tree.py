"""«Ёлка» Гандолиума — личная ёлка каждого на декабрь (хозяин 01.12.2026:
«ёлку куда-нибудь, менять на разные ёлки, наряжать игрушками: некоторые за
достижения, некоторые за задания, некоторые за газ»; ответы на вопросы:
своя у каждого; игрушки — за задания сезона, за газ в магазине, за уровень и
трофеи, подарки друзьям; свободная развеска; голосование «Ёлка года» в
конце декабря, приз — титул + золотая игрушка; 1 января ёлки сгорают,
ёлка победителя остаётся в архиве).

Устройство:
  • каталог ёлок TREE_TYPES (ель бесплатно, остальные за газ) и игрушек
    ORNAMENTS с источником: shop (цена) / quest (id задания декабря) /
    cat (любое выполненное задание категории за сезон) / level (уровень
    лучшего сезона, comp_max_level) / title (заработанный титул) /
    contest (золотая игрушка победителя);
  • «коллекция» = экземпляры XmasOrnament (shop/gift/contest, одна строка —
    одна штука) + ВЫВОДИМЫЕ открытия (quest/cat/level/title — по одной
    штуке, uid = key, в БД не хранятся: считаются из QuestCompletion,
    comp_max_level и титулов — unlocked_keys());
  • раскладка — XmasTree.layout: [{uid, key, x, y, from_id?, from_name?}],
    x/y — доли области ёлки (0..1); клиенты таскают свободно; валидация
    PUT: каждый uid есть в коллекции, подарки снять нельзя, не больше
    MAX_PLACED, после «пожара» правок нет;
  • подарок: покупка игрушки другу (цена + GIFT_FEE) → экземпляр у ПОЛУЧАТЕЛЯ
    с from_user_id, вешается на его ёлку сразу (случайная точка) и не
    снимается — «подарок не выкинешь», двигать можно;
  • конкурс: голосование VOTE_FROM (30.12 00:00 МСК) → до Нового года, один
    голос, за себя нельзя; resolve_contest() — джоба 1 января 00:10 МСК (+
    догон при старте): победитель по голосам (тай-брейк: больше игрушек,
    раньше обновлялся), XmasContest + золотая игрушка gold_<год> + титул
    «Ёлка года» (api/compendium._earned_titles читает XmasContest), все
    ёлки года burned=True, ёлка победителя archived=True; текст в
    компендиум-чаты.
Тема xmas включается сама в декабре (themes.py); вкладка «ЁЛКА» у клиентов
видна в декабре и январе (сгоревшая ёлка + архив), дальше — только архив.
"""
from __future__ import annotations

import random
import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

import asyncio

from sqlalchemy import select, func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    User, QuestCompletion, SeasonResult, XmasTree, XmasOrnament, XmasVote, XmasContest, Chat, chat_members,
)
from app.compendium.quests import BY_ID

MSK = timezone(timedelta(hours=3))
MAX_PLACED = 60             # СВОИХ игрушек на ёлке; подарки сверх лимита (их не снять)
GIFT_FEE = 10
VOTE_DAY_FROM = 30          # декабря, 00:00 МСК


@dataclass(frozen=True)
class TreeType:
    key: str
    name: str
    price: int
    desc: str


TREE_TYPES: dict[str, TreeType] = {t.key: t for t in (
    TreeType("spruce", "Ель", 0, "Классика. Колется, но своя"),
    TreeType("pine", "Сосна", 60, "Длинные иголки, пахнет Новым годом"),
    TreeType("thuja", "Туя", 90, "Модная, с дачи соседа"),
    TreeType("fir", "Пихта", 120, "Пушистая, как после победы 5/5"),
    TreeType("palm", "Пальма", 200, "Новый год в Таиланде, пока все фидят"),
    TreeType("cactus", "Кактус", 200, "Колючий, как Бристлбек. Игрушки держит"),
)}


@dataclass(frozen=True)
class Ornament:
    key: str
    name: str
    emoji: str
    source: str              # shop | quest | cat | level | title | contest
    arg: object = None       # цена / id задания / категория / уровень / титул
    desc: str = ""

    @property
    def price(self) -> int | None:
        return int(self.arg) if self.source == "shop" else None


_ORN: list[Ornament] = [
    # --- магазин (за газ сезона) ---
    Ornament("ball_red", "Красный шар", "🔴", "shop", 20),
    Ornament("ball_blue", "Синий шар", "🔵", "shop", 20),
    Ornament("ball_gold", "Золотой шар", "🟡", "shop", 25),
    Ornament("ball_green", "Зелёный шар", "🟢", "shop", 20),
    Ornament("ball_purple", "Фиолетовый шар", "🟣", "shop", 20),
    Ornament("mandarin", "Мандарин", "🍊", "shop", 15),
    Ornament("bow", "Бантик", "🎀", "shop", 25),
    Ornament("bell", "Колокольчик", "🔔", "shop", 30),
    Ornament("cane", "Леденец", "🍭", "shop", 30),
    Ornament("gift", "Подарок", "🎁", "shop", 35),
    Ornament("gingerbread", "Пряник", "🍪", "shop", 40),
    Ornament("bird", "Птичка", "🐦", "shop", 45),
    Ornament("trumpet", "Дудка", "🎺", "shop", 50),
    Ornament("bear", "Мишка", "🧸", "shop", 60),
    Ornament("disco", "Диско-шар", "🪩", "shop", 70),
    Ornament("star_top", "Звезда на макушку", "⭐", "shop", 80),
    # --- за задания декабря ---
    Ornament("snowman", "Снеговик", "⛄", "quest", "d120", "за «Снеговика»"),
    Ornament("santa", "Дед Мороз", "🎅", "quest", "d121", "за «Деда Мороза»"),
    Ornament("lights", "Гирлянда", "💡", "quest", "w122", "за «Ёлку во всю стену»"),
    Ornament("snowflake", "Снежинка", "❄️", "quest", "w123", "за «Метель»"),
    Ornament("sock", "Носок", "🧦", "quest", "w124", "за «Санта-Клауса»"),
    Ornament("candle", "Свеча", "🕯️", "quest", "s125", "за «Адвент-календарь»"),
    Ornament("icicle", "Сосулька", "🧊", "quest", "s126", "за «Снежную зиму»"),
    Ornament("cookie_star", "Печенье-звезда", "🌠", "quest", "x127", "за «Сочельник»"),
    Ornament("champagne", "Шампанское", "🍾", "quest", "x128", "за «Проводил год»"),
    Ornament("crown", "Корона", "👑", "quest", "x129", "за «Снежного короля»"),
    Ornament("clock", "Куранты", "⏰", "quest", "x130", "за «Куранты»"),
    # --- за любое задание категории в этом сезоне ---
    Ornament("cat_daily", "Шар ежедневки", "🟠", "cat", "daily", "любая ежедневка декабря"),
    Ornament("cat_weekly", "Шар недели", "⚪", "cat", "weekly", "любое недельное задание декабря"),
    Ornament("cat_team", "Сердце", "❤️", "cat", "team", "любое командное задание декабря"),
    Ornament("cat_anti", "Уголь", "🪨", "cat", "anti", "любая анти-ачивка декабря — заслужил"),
    Ornament("cat_secret", "Искры", "✨", "cat", "secret", "любая пасхалка декабря"),
    # --- за уровень (лучший сезон, comp_max_level) ---
    Ornament("lvl_candy", "Конфета", "🍬", "level", 5, "5-й уровень"),
    Ornament("lvl_angel", "Ангел", "👼", "level", 10, "10-й уровень"),
    Ornament("lvl_moon", "Месяц", "🌙", "level", 15, "15-й уровень"),
    Ornament("lvl_comet", "Комета", "☄️", "level", 20, "20-й уровень"),
    Ornament("lvl_deer", "Олень", "🦌", "level", 25, "25-й уровень"),
    Ornament("lvl_diamond", "Бриллиант", "💎", "level", 30, "30-й уровень"),
    # --- за титулы (трофеи навсегда) ---
    Ornament("t_rampage", "Звезда Рампаги", "🌟", "title", "Рампага", "титул «Рампага»"),
    Ornament("t_perfect", "Нимб", "😇", "title", "Безупречный", "титул «Безупречный»"),
    Ornament("t_fullstack", "Пятерня", "🖐️", "title", "Фулл-стак", "титул «Фулл-стак»"),
    Ornament("t_champion", "Кубок", "🏆", "title", "Чемпион", "титул чемпиона любого сезона"),
    Ornament("t_zhest", "Огонёк", "🔥", "title", "Жесть", "титул «Жесть»"),
    Ornament("t_liver", "Череп", "💀", "title", "Ливер", "титул «Ливер»"),
    Ornament("t_snowking", "Ледяной король", "🥶", "title", "Снежный король", "титул «Снежный король»"),
    Ornament("t_bottom", "Какашка", "💩", "title", "💀 Дно недели", "титул «Дно недели»"),
    Ornament("t_wyvern", "Виверна", "🐉", "title", "Виверна", "титул «Виверна»"),
    Ornament("t_kalyan", "Кальян", "💨", "title", "Кальянщик", "титул «Кальянщик»"),
    # --- золотая игрушка победителя (key = gold_<год>, см. gold_key) ---
]
ORNAMENTS: dict[str, Ornament] = {o.key: o for o in _ORN}
SHOP_KEYS = [o.key for o in _ORN if o.source == "shop"]


def gold_key(year: int) -> str:
    return f"gold_{year}"


def ornament_info(key: str) -> dict:
    """Описание игрушки для клиента (золотые — по году из ключа)."""
    if key.startswith("gold_"):
        return {"key": key, "name": f"Ёлка года {key[5:]}", "emoji": "🏅", "source": "contest",
                "desc": "золотая игрушка победителя голосования"}
    o = ORNAMENTS.get(key)
    if not o:
        return {"key": key, "name": key, "emoji": "❔", "source": "unknown", "desc": ""}
    return {"key": o.key, "name": o.name, "emoji": o.emoji, "source": o.source, "desc": o.desc,
            **({"price": o.price} if o.source == "shop" else {})}


# ---------- время сезона ----------
def now_msk(now: datetime | None = None) -> datetime:
    return (now or datetime.now(timezone.utc)).astimezone(MSK)


def tree_year(now: datetime | None = None) -> int:
    """Год ёлки: декабрь → этот год; январь → прошлый (сгоревшие ёлки и
    архив ещё показываются); остальное — текущий год (ёлок нет)."""
    n = now_msk(now)
    return n.year - 1 if n.month == 1 else n.year


def phase(now: datetime | None = None) -> str:
    """decorate (1–29.12) | voting (30.12–31.12) | burned (январь) | off."""
    n = now_msk(now)
    if n.month == 12:
        return "voting" if n.day >= VOTE_DAY_FROM else "decorate"
    if n.month == 1:
        return "burned"
    return "off"


# ---------- открытия ----------
async def unlocked_keys(db: AsyncSession, user: User, year: int) -> set[str]:
    """Выводимые (не хранимые) игрушки: за задания/категории сезона
    <год>-12, за уровень лучшего сезона, за титулы."""
    season = f"{year}-12"
    done_res = await db.execute(
        select(QuestCompletion.quest_id).where(
            QuestCompletion.user_id == user.id, QuestCompletion.season == season,
        ).distinct()
    )
    done_season = {q for (q,) in done_res.all()}
    all_res = await db.execute(
        select(QuestCompletion.quest_id).where(QuestCompletion.user_id == user.id).distinct()
    )
    titles: set[str] = set()
    for (qid,) in all_res.all():
        q = BY_ID.get(qid)
        if q and q.title:
            titles.add(q.title)
    champ = await db.execute(
        select(func.count()).select_from(SeasonResult)
        .where(SeasonResult.user_id == user.id, SeasonResult.place == 1)
    )
    if (champ.scalar_one() or 0) > 0:
        titles.add("Чемпион")
    cats_done = {BY_ID[q].category for q in done_season if q in BY_ID}
    out: set[str] = set()
    for o in _ORN:
        if o.source == "quest" and o.arg in done_season:
            out.add(o.key)
        elif o.source == "cat" and o.arg in cats_done:
            out.add(o.key)
        elif o.source == "level" and (user.comp_max_level or 0) >= int(o.arg):
            out.add(o.key)
        elif o.source == "title" and str(o.arg) in titles:
            out.add(o.key)
    return out


async def collection(db: AsyncSession, user: User, year: int) -> list[dict]:
    """Вся коллекция: экземпляры из БД (shop/gift/contest, uid = "i<id>") +
    выводимые открытия (uid = key). Ёлки (source=tree) сюда не входят."""
    rows = (await db.execute(
        select(XmasOrnament).where(XmasOrnament.user_id == user.id, XmasOrnament.source != "tree")
        .order_by(XmasOrnament.id)
    )).scalars().all()
    items: list[dict] = []
    for r in rows:
        d = ornament_info(r.key)
        d.update({"uid": f"i{r.id}", "source": r.source if r.source != "shop" else d["source"],
                  "gift": r.source == "gift"})
        if r.source == "gift":
            d["from_name"] = r.from_username
            d["from_id"] = r.from_user_id
        items.append(d)
    for key in sorted(await unlocked_keys(db, user, year), key=lambda k: list(ORNAMENTS).index(k)):
        d = ornament_info(key)
        d.update({"uid": key, "gift": False})
        items.append(d)
    return items


async def owned_trees(db: AsyncSession, user_id: int) -> set[str]:
    rows = (await db.execute(
        select(XmasOrnament.key).where(XmasOrnament.user_id == user_id, XmasOrnament.source == "tree")
    )).all()
    return {"spruce", *(k for (k,) in rows)}


async def lock_user(db: AsyncSession, user_id: int) -> None:
    """Замок на строку users до конца транзакции: сериализует покупки и
    создание ёлки одного человека (два устройства / дабл-тап / подарок и
    свой PUT одновременно — иначе двойное списание или unique-ошибка 500)."""
    await db.execute(select(User.id).where(User.id == user_id).with_for_update())


async def get_or_create_tree(db: AsyncSession, user_id: int, year: int) -> XmasTree:
    await lock_user(db, user_id)
    t = (await db.execute(
        select(XmasTree).where(XmasTree.user_id == user_id, XmasTree.year == year)
    )).scalar_one_or_none()
    if t is None:
        t = XmasTree(user_id=user_id, year=year, tree_type="spruce", layout=[])
        db.add(t)
        await db.flush()
    return t


def validate_layout(layout: list, coll: list[dict], prev_layout: list) -> list[dict]:
    """Проверка раскладки от клиента: только свои uid, подарки не снимать,
    координаты 0..1, не больше MAX_PLACED СВОИХ игрушек (подарки в лимит не
    входят — их вешает даритель, и снять их нельзя), без дублей uid."""
    by_uid = {c["uid"]: c for c in coll}
    out: list[dict] = []
    seen: set[str] = set()
    own = 0
    for item in layout:
        if not isinstance(item, dict):
            continue
        uid = str(item.get("uid", ""))
        if uid not in by_uid or uid in seen:
            continue
        try:
            x = min(1.0, max(0.0, float(item.get("x", 0.5))))
            y = min(1.0, max(0.0, float(item.get("y", 0.5))))
        except (TypeError, ValueError):
            continue
        c = by_uid[uid]
        d = {"uid": uid, "key": c["key"], "x": round(x, 4), "y": round(y, 4)}
        if c.get("gift"):
            d["from_id"] = c.get("from_id")
            d["from_name"] = c.get("from_name")
        else:
            if own >= MAX_PLACED:
                continue
            own += 1
        out.append(d)
        seen.add(uid)
    # подарки, которые были на ёлке, обязаны остаться
    for old in prev_layout or []:
        if isinstance(old, dict) and old.get("from_id") and old.get("uid") not in seen and old.get("uid") in by_uid:
            out.append(old)
            seen.add(old["uid"])
    return out


def random_spot() -> tuple[float, float]:
    """Случайная точка внутри треугольника ёлки (для подарков)."""
    y = random.uniform(0.25, 0.85)
    half = 0.08 + 0.37 * (y - 0.15) / 0.75     # ширина растёт к низу
    x = 0.5 + random.uniform(-half, half)
    return round(x, 4), round(y, 4)


# ---------- конкурс ----------
async def votes_by_tree(db: AsyncSession, year: int) -> dict[int, int]:
    rows = (await db.execute(
        select(XmasVote.tree_user_id, func.count()).where(XmasVote.year == year).group_by(XmasVote.tree_user_id)
    )).all()
    return {uid: n for uid, n in rows}


_RESOLVE_LOCK = asyncio.Lock()   # cron 21:10 UTC и догон при старте могут сойтись


async def resolve_contest(now: datetime | None = None) -> None:
    """Джоба 1 января 00:10 МСК (+ догон при старте): подвести итог года
    ёлок, сжечь ёлки, наградить победителя. Идемпотентно по XmasContest."""
    from app.database import AsyncSessionLocal
    n = now_msk(now)
    if n.month != 1:
        return
    year = n.year - 1
    async with _RESOLVE_LOCK, AsyncSessionLocal() as db:
        if (await db.execute(select(XmasContest).where(XmasContest.year == year))).scalar_one_or_none():
            return
        trees = (await db.execute(select(XmasTree).where(XmasTree.year == year))).scalars().all()
        if not trees:
            return
        votes = await votes_by_tree(db, year)
        ranked = sorted(
            trees,
            key=lambda t: (-votes.get(t.user_id, 0), -len(t.layout or []), t.updated_at or datetime.max.replace(tzinfo=timezone.utc)),
        )
        winner = ranked[0]
        winner_id, winner_tree_id = winner.user_id, winner.id
        w_user = await db.get(User, winner_id)
        contest = XmasContest(year=year, winner_user_id=winner_id,
                              winner_username=w_user.username if w_user else None,
                              votes=votes.get(winner_id, 0))
        db.add(contest)
        db.add(XmasOrnament(user_id=winner_id, year=year, key=gold_key(year), source="contest"))
        for t in trees:
            t.burned = True
            t.archived = t.id == winner_tree_id
        try:
            await db.commit()
        except IntegrityError:
            # второй экземпляр джобы успел раньше (unique xmas_contests.year)
            await db.rollback()
            print(f"[xmas] итог {year} уже подведён параллельно — пропускаю")
            return
        n_trees, total_votes = len(trees), sum(votes.values())
        w_name, w_votes = contest.winner_username, contest.votes
        print(f"[xmas] ёлка года {year}: {w_name} ({w_votes} голосов), ёлок {n_trees}")
        # Объявление в компендиум-чаты. Отправитель — победитель, если он
        # участник чата, иначе создатель (как в finale: чемпион может не
        # состоять во всех группах); ошибка одного чата не травит остальные.
        from app.ws.handler import post_chat_text
        chat_ids = [cid for (cid,) in (await db.execute(
            select(Chat.id).where(Chat.compendium_enabled.is_(True), Chat.is_group.is_(True))
        )).all()]
        text = (f"🎄🔥 Ёлки {year} сгорели — Новый год. Ёлка года: {w_name} "
                f"({w_votes} голос(ов) из {total_votes}). Титул и золотая игрушка 🏅 — ему, "
                f"его ёлка остаётся в архиве. Остальные — пепел.")
        for cid in chat_ids:
            try:
                chat = (await db.execute(select(Chat).where(Chat.id == cid))).scalar_one_or_none()
                if not chat:
                    continue
                member_ids = {r[0] for r in (await db.execute(
                    select(chat_members.c.user_id).where(chat_members.c.chat_id == cid)
                )).all()}
                sender_id = winner_id if winner_id in member_ids else chat.created_by
                sender = (await db.execute(select(User).where(User.id == sender_id))).scalar_one_or_none()
                if not sender:
                    continue
                await post_chat_text(db, cid, sender, text)
            except Exception as e:
                try:
                    await db.rollback()
                except Exception:
                    pass
                print(f"[xmas] объявление в чат {cid} не ушло: {type(e).__name__}: {e}")
