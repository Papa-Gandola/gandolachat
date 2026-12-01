"""Финал сезона Гандолиума.

Джоба 1-го числа в 12:00 МСК закрывает ПРОШЛЫЙ месяц: снапшот финальной
таблицы в season_results (идемпотентно — повторный запуск ничего не
дублирует), карточка `/quest_card kind=season_final` с подиумом 🥇🥈🥉 во
все компендиум-чаты + пуш всем. Полдень — нарочно с большим зазором:
поллер и parse-рецеки успевают дозасчитать катки последнего вечера даже
после ночного даунтайма OpenDota. Совсем поздний газ (рецек до 36ч)
теоретически может капнуть и после — снапшот НЕ пересчитывается, это
осознанный компромисс.

Закрываем не только «вчерашний» месяц, а ВСЕ незакрытые прошлые сезоны с
активностью: пропуск запуска (рестарт поверх крона, даунтайм дольше
misfire_grace) не оставит месяц без финала — догонит следующий запуск
или прогон при старте сервера (гард не даёт стартовому прогону закрыть
сезон РАНЬШЕ полудня 1-го числа).

Награды НЕ пишутся в колонки — они выводятся из season_results запросами:
рамки gold/silver/bronze открыты тем, у кого есть место 1/2/3 в любом
сезоне, титул «Чемпион <месяца>» — у победителей (валидация и выдача в
api/compendium.py).
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from sqlalchemy import select, func

from app.database import AsyncSessionLocal
from app.models import User, Chat, chat_members, CompendiumProfile, QuestCompletion, SeasonResult
from app.compendium.engine import current_season, level_for_gas
from app.compendium.quests import BY_ID

# Родительный падеж для титулов и заголовков: «Чемпион сентября».
MONTHS_GEN = [
    "января", "февраля", "марта", "апреля", "мая", "июня",
    "июля", "августа", "сентября", "октября", "ноября", "декабря",
]


def month_gen(season: str) -> str:
    try:
        return MONTHS_GEN[int(season.split("-")[1]) - 1]
    except (IndexError, ValueError):
        return season


def prev_season(now: datetime | None = None) -> str:
    cur = current_season(now)
    y, m = int(cur[:4]), int(cur[5:7])
    m -= 1
    if m == 0:
        y, m = y - 1, 12
    return f"{y:04d}-{m:02d}"


async def _standings(db, season: str) -> list[dict]:
    """Финальная таблица сезона: газ из профилей + счётчики выполнений.
    Только реально игравшие (gas > 0)."""
    prof_res = await db.execute(
        select(CompendiumProfile.user_id, CompendiumProfile.gas)
        .where(CompendiumProfile.season == season, CompendiumProfile.gas > 0)
    )
    gas_by_user = {uid: gas for uid, gas in prof_res.all()}
    if not gas_by_user:
        return []
    users_res = await db.execute(select(User).where(User.id.in_(gas_by_user.keys())))
    users = {u.id: u for u in users_res.scalars().all()}

    counts_res = await db.execute(
        select(QuestCompletion.user_id, QuestCompletion.quest_id, func.count(QuestCompletion.id))
        .where(QuestCompletion.season == season, QuestCompletion.user_id.in_(gas_by_user.keys()))
        .group_by(QuestCompletion.user_id, QuestCompletion.quest_id)
    )
    done: dict[int, int] = {}
    anti: dict[int, int] = {}
    for uid, qid, cnt in counts_res.all():
        q = BY_ID.get(qid)
        if not q:
            continue
        if q.category == "anti":
            anti[uid] = anti.get(uid, 0) + int(cnt)
        else:
            done[uid] = done.get(uid, 0) + int(cnt)

    rows = []
    for uid, gas in gas_by_user.items():
        u = users.get(uid)
        if not u:
            continue  # юзер удалён — из истории выпадает, места сдвигаются
        rows.append({
            "user_id": uid,
            "username": u.username,
            "gas": gas,
            # Уровень по шкале ТОГО сезона: сентябрь-2026 — старая линейка
            "level": level_for_gas(gas, season),
            "quests_done": done.get(uid, 0),
            "anti_count": anti.get(uid, 0),
        })
    rows.sort(key=lambda r: (-r["gas"], r["username"].lower()))
    for i, r in enumerate(rows):
        r["place"] = i + 1
    return rows


async def _finalize_one(db, season: str) -> None:
    """Закрыть один сезон: снапшот таблицы + карточка-подиум + пуш."""
    rows = await _standings(db, season)
    if not rows:
        print(f"[finale] сезон {season}: играть никто не играл — закрывать нечего")
        return
    for r in rows:
        db.add(SeasonResult(
            season=season, user_id=r["user_id"], place=r["place"],
            username=r["username"], gas=r["gas"], level=r["level"],
            quests_done=r["quests_done"], anti_count=r["anti_count"],
        ))
    await db.commit()
    print(f"[finale] сезон {season} закрыт: {len(rows)} игроков, чемпион — {rows[0]['username']} ({rows[0]['gas']}⛽)")

    # Карточка-подиум во все компендиум-чаты. Отправитель — лучший по
    # месту УЧАСТНИК конкретного чата (обычно чемпион; в чате без
    # призёров — создатель чата): сообщение «ничьё» от не-участника
    # выглядело бы дырой. Цикл — по снапшоту id, Chat/User перечитываются
    # свежими на каждой итерации: ошибка одного чата роллбэчится и НЕ
    # травит остальные (грабля №2 — rollback экспайрит ранее загруженные
    # объекты).
    payload = {
        "kind": "season_final",
        "season": season,
        "season_name": month_gen(season),
        "players": len(rows),
        "podium": [
            {k: r[k] for k in ("place", "user_id", "username", "gas", "level", "quests_done")}
            for r in rows[:3]
        ],
    }
    # Тема сезона (октябрь — хеллоуин, ноябрь — «Недрочабрь»): клиенты
    # дописывают 🎃/🍆/🎄 к заголовку карточки итогов (ChatArea/ChatScreen,
    # kind=season_final)
    from app.compendium.themes import theme_for
    if theme_for(season):
        payload["theme"] = theme_for(season)
    push_title = f"🏆 Итоги сезона — {month_gen(season)}"
    push_body = f"Чемпион: {rows[0]['username']} ({rows[0]['gas']}⛽)! Подиум в чате."

    # Приз сезона (если админ разыгрывал): раскрываем и пишем чемпиона.
    # Дарит хозяин руками — карточка лишь объявляет, что именно.
    try:
        from app.compendium import prizes as _prizes
        d = await _prizes.reveal(db, season, rows[0]["user_id"], rows[0]["username"])
        if d:
            await db.commit()
            payload["prize"] = {"title": d.title, "winner": rows[0]["username"]}
            push_body = f"Чемпион: {rows[0]['username']} ({rows[0]['gas']}⛽) забирает приз: {d.title}!"
    except Exception as e:
        try:
            await db.rollback()
        except Exception:
            pass
        print(f"[finale] приз сезона {season} не раскрылся: {type(e).__name__}: {e}")

    chats_res = await db.execute(
        select(Chat.id).where(Chat.compendium_enabled.is_(True), Chat.is_group.is_(True))
    )
    chat_ids = [cid for (cid,) in chats_res.all()]

    from app.compendium.poller import _post_card
    for cid in chat_ids:
        try:
            chat = (await db.execute(select(Chat).where(Chat.id == cid))).scalar_one_or_none()
            if not chat:
                continue
            member_res = await db.execute(
                select(chat_members.c.user_id).where(chat_members.c.chat_id == cid)
            )
            member_ids = {r[0] for r in member_res.all()}
            sender_id = next((r["user_id"] for r in rows if r["user_id"] in member_ids), None)
            if sender_id is None:
                sender_id = chat.created_by
            sender = (await db.execute(select(User).where(User.id == sender_id))).scalar_one_or_none()
            if not sender:
                continue
            await _post_card(db, chat, sender, payload,
                             push_title=push_title, push_body=push_body)
        except Exception as e:
            try:
                await db.rollback()
            except Exception:
                pass
            print(f"[finale] карточка в чат {cid} не ушла: {type(e).__name__}: {e}")


async def finalize_season() -> None:
    """Джоба: закрыть все прошлые сезоны, которые ещё не закрыты."""
    # Гард для стартового прогона: рестарт сервера в ночь на 1-е не должен
    # закрыть сезон ДО полудня — поллер ещё дозачисляет полуночные катки.
    now_msk = datetime.now(timezone.utc) + timedelta(hours=3)
    if now_msk.day == 1 and now_msk.hour < 12:
        return
    # Общий лок компендиум-джоб: не снапшотить таблицу, пока поллер
    # дозачисляет газ, и не толкаться коммитами в одной сессии.
    from app.compendium.poller import _JOB_LOCK
    async with _JOB_LOCK, AsyncSessionLocal() as db:
        cur = current_season()
        # "YYYY-MM" сравнивается лексикографически == хронологически
        seas_res = await db.execute(
            select(CompendiumProfile.season)
            .where(CompendiumProfile.season < cur, CompendiumProfile.gas > 0)
            .distinct()
        )
        closed_res = await db.execute(select(SeasonResult.season).distinct())
        closed = {s for (s,) in closed_res.all()}
        pending = sorted(s for (s,) in seas_res.all() if s not in closed)
        for season in pending:
            await _finalize_one(db, season)
        await _catch_up_prizes(db, cur)


async def _catch_up_prizes(db, cur: str) -> None:
    """Приз сезона, который финал не раскрыл (reveal упал ровно в тот момент,
    а season_results уже закоммичены — сезон закрыт и в pending больше не
    попадёт): раскрываем задним числом по чемпиону из season_results, без
    второй карточки-подиума. Сезон без результатов (никто не играл) —
    чемпиона нет, приз остаётся нераскрытым."""
    try:
        from app.compendium import prizes as _prizes
        from app.models import SeasonPrizeDraw
        stale = (await db.execute(
            select(SeasonPrizeDraw.season)
            .where(SeasonPrizeDraw.revealed.is_(False), SeasonPrizeDraw.season < cur)
        )).scalars().all()
        for season in stale:
            champ = (await db.execute(
                select(SeasonResult).where(SeasonResult.season == season, SeasonResult.place == 1)
            )).scalar_one_or_none()
            if not champ:
                continue
            await _prizes.reveal(db, season, champ.user_id, champ.username)
            await db.commit()
            print(f"[finale] приз сезона {season} раскрыт задним числом: чемпион {champ.username}")
    except Exception as e:
        try:
            await db.rollback()
        except Exception:
            pass
        print(f"[finale] догон приза не удался: {type(e).__name__}: {e}")
