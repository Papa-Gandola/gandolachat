"""Гандолиум: все задания сезона — 70 по утверждённой концепции + 38
октябрьского пополнения (хеллоуин, именные, штрафные анти; 30.09) + 11
ноябрьских («Недрочабрь», 31.10) вместо 11 хеллоуинских (те — retired) +
11 декабрьских («Рождество», 01.12) вместо ноябрьских + 11 январских
(«Новый год», 30.12) вместо декабрьских — живых всегда 108.

Каждое задание — предикат над строкой DotaMatch (`m`) и контекстом игрока
(`ctx`, см. engine.UserCtx). Категории:

  daily   — пул 27, активны 5/день (детерминированная ротация по дате МСК)
  weekly  — пул 22, активны 7/неделю (ротация по ISO-неделе, сброс в Пн)
  season  — 15: 14 марафонов с progress → (current, target) + разовые
            за сезон с check (s40, d82 «Яшка»), висят весь месяц
  team    — 8 командных, проверяются при совпадении match_id у 2+ из чата
  anti    — 16 анти-ачивок, выдаются сами (полный прожарочный режим);
            у двух самых жёстких gas < 0 — штраф (poller не уводит в минус)
  secret  — 20 пасхалок, в UI скрыты до выполнения

`retired=True` — задание снято с ротаций (с 01.11.2026 хеллоуинские:
нежить, ночные, «Число зверя»): в пулы, активные списки, бинго и /me не
попадает, но остаётся в BY_ID — выполнения на полках трофеев и титулы
никуда не деваются. Удалять строки из QUESTS нельзя — полки сломаются.

Сезонные «шкурки» названий (октябрь — хеллоуин, ноябрь — «Недрочабрь») —
themes.py, сами предикаты от них не зависят.

`repeat` задаёт period_key для уникальности выполнения:
  period — дефолт: daily→дата, weekly→неделя ВНУТРИ сезона ("2026-10-W40",
           engine.week_key_of: неделя на стыке месяцев начинается заново
           в новом сезоне), остальные→сезон
  match  — можно повторять, ключ = match_id (рампага каждый раз — карточка)
  day    — не чаще раза в день (прожарки за фид)
  week   — не чаще раза в неделю (жирные пасхалки, чтобы не фармили)

Условности детекции (честные допущения, обсуждены в концепции):
  саппорт = 5+ вардов за игру (📼), кор = 120+ ластхитов.
Баланс газа черновой — крутится здесь в одном месте.
"""
from __future__ import annotations

import random
from dataclasses import dataclass
from typing import Callable, Optional

GAS_PER_LEVEL = 100
# С октября 2026 (решение хозяина 30.09): 5 ежедневок и 7 недельных
# одновременно — пулы выросли до 28 и 22, газ капает быстрее, кривая уровней
# в engine это учитывает (потолок 30).
DAILY_ACTIVE = 5
WEEKLY_ACTIVE = 7

# Item ids (OpenDota/dotaconstants): Divine Rapier
ITEM_RAPIER = 133

# ---------- пулы героев для тематических заданий ----------
# Нежить и прочая нечисть (хеллоуин, id героев OpenDota). Список утверждён
# хозяином 30.09.
UNDEAD_HEROES = frozenset({
    14,   # Pudge
    31,   # Lich
    36,   # Necrophos
    85,   # Undying
    42,   # Wraith King
    54,   # Lifestealer
    43,   # Death Prophet
    60,   # Night Stalker
    102,  # Abaddon
    92,   # Visage
    67,   # Spectre
    11,   # Shadow Fiend
    69,   # Doom
    3,    # Bane
    121,  # Grimstroke
    119,  # Dark Willow
    138,  # Muerta
    20,   # Vengeful Spirit
    109,  # Terrorblade
    45,   # Pugna
    30,   # Witch Doctor
})
# «Яшка в Тельняшке» (с 03.10): Снайпер на саппорте
HERO_SNIPER = 35
HERO_WINTER_WYVERN = 112

# Зимние герои («Рождество», декабрь 2026): лёд, снег и холод.
WINTER_HEROES = frozenset({
    5,    # Crystal Maiden
    112,  # Winter Wyvern
    31,   # Lich
    68,   # Ancient Apparition
    100,  # Tusk
    6,    # Drow Ranger
    64,   # Jakiro
    99,   # Bristleback (с севера — как есть, зимняя шкура)
    97,   # Magnus (снежные равнины)
    80,   # Lone Druid (медведь)
})


def is_undead(m) -> bool:
    return m.hero_id in UNDEAD_HEROES


def is_winter(m) -> bool:
    return m.hero_id in WINTER_HEROES


def _night(m) -> bool:
    """Катка начата ночью по МСК (с полуночи до шести)."""
    return 0 <= _hour_msk(m) < 6


def _halloween_night(m) -> bool:
    """Вечер 31 октября по МСК, после 18:00."""
    from datetime import timedelta
    d = m.started_at + timedelta(hours=3)
    return d.month == 10 and d.day == 31 and d.hour >= 18


def _msk_date_is(m, month: int, day: int) -> bool:
    """Катка начата в конкретный день по МСК («Первая ночь» 1 ноября,
    «Освобождение» 30 ноября)."""
    from datetime import timedelta
    d = m.started_at + timedelta(hours=3)
    return d.month == month and d.day == day


# ---------- role helpers (по строке DotaMatch) ----------
def kda(m) -> float:
    return (m.kills + m.assists) / max(m.deaths, 1)


def is_support_game(m) -> bool:
    """Сыграл как саппорт: 5+ вардов (нужен парс — до парса wards=0)."""
    return m.is_parsed and m.wards_placed >= 5


def is_core_game(m) -> bool:
    return m.last_hits >= 120


# --- «Новый год» (январь 2027) ---
def _first_of_day(m, ctx) -> bool:
    """Катка — первая за день по МСК («С первого числа начну»)."""
    rows = ctx.day_rows(m)
    return bool(rows) and min(rows, key=lambda r: r.started_at).match_id == m.match_id


def _rebound_same_day(m, ctx) -> bool:
    """Предыдущая катка того же дня проиграна («Отходняк»)."""
    prev = [r for r in ctx.day_rows(m) if r.started_at < m.started_at]
    return bool(prev) and not max(prev, key=lambda r: r.started_at).is_win


def _hero_hopping_streak(m, ctx) -> int:
    """Победы подряд, заканчивающиеся на m, при условии что герои в серии не
    повторяются («Хоровод»). Серия обрывается на поражении ИЛИ на повторе."""
    seen: set[int] = set()
    n = 0
    for r in reversed([r for r in ctx.all_rows if r.started_at <= m.started_at]):
        if not r.is_win or r.hero_id in seen:
            break
        seen.add(r.hero_id)
        n += 1
    return n


def _stranger_hero(m, ctx) -> bool:
    """«Ирония судьбы»: на этом герое за 60 дней (окно UserCtx) не играл, а
    всего каток до этой — хотя бы 10 (иначе первая катка новичка =
    пасхалка)."""
    before = [r for r in ctx.all_rows if r.started_at < m.started_at]
    return len(before) >= 10 and all(r.hero_id != m.hero_id for r in before)


# --- «Новый год», большая замена (хозяин 30.12: «прям чуть ли не все») ---
def _msk(m):
    from datetime import timedelta
    return m.started_at + timedelta(hours=3)


def _end_msk(m):
    from datetime import timedelta
    return _msk(m) + timedelta(seconds=int(m.duration or 0))


def _yesterday_rows(m, ctx) -> list:
    from datetime import timedelta
    return ctx.day_rows_at(m.started_at - timedelta(days=1))


def _no_two_losses_in_row(rows) -> bool:
    prev_loss = False
    for r in sorted(rows, key=lambda r: r.started_at):
        if not r.is_win:
            if prev_loss:
                return False
            prev_loss = True
        else:
            prev_loss = False
    return True


def _best_win_streak(rows) -> int:
    best = cur = 0
    for r in sorted(rows, key=lambda r: r.started_at):
        cur = cur + 1 if r.is_win else 0
        best = max(best, cur)
    return best


def _roles_won(rows) -> int:
    """Сколько из трёх ролей (мид / кор / саппорт) закрыто победой в rows."""
    return sum([
        any(r.is_win and r.lane_role == 2 for r in rows),
        any(r.is_win and r.lane_role in (1, 3) and is_core_game(r) for r in rows),
        any(r.is_win and is_support_game(r) for r in rows),
    ])


def _hour_msk(m) -> int:
    # started_at хранится в UTC; сдвиг на МСК делает engine при записи? Нет —
    # честно считаем тут: +3 часа без DST.
    from datetime import timedelta
    return (m.started_at + timedelta(hours=3)).hour


def _items(m) -> list[int]:
    import json
    try:
        d = json.loads(m.data or "{}")
        return [int(x) for x in (d.get("items") or [])]
    except Exception:
        return []


def _extra(m, key, default=0):
    import json
    try:
        d = json.loads(m.data or "{}")
        return d.get(key, default)
    except Exception:
        return default


@dataclass(frozen=True)
class Quest:
    id: str
    num: int                      # номер из концепции (01–70)
    category: str                 # daily|weekly|season|team|anti|secret
    name: str
    desc: str
    gas: int
    needs_parse: bool = False
    check: Optional[Callable] = None       # fn(m, ctx) -> bool
    progress: Optional[Callable] = None    # fn(ctx) -> (current, target) — марафоны
    team_check: Optional[Callable] = None  # fn(tc) -> bool — командные (TeamCtx)
    repeat: str = "period"
    special: Optional[str] = None          # rampage|fullstack — особая карточка + пуш
    title: Optional[str] = None            # титул позора/славы (для полки трофеев)
    retired: bool = False                  # снято с ротаций, но живёт в BY_ID ради полок
    # Окно жизни по СЕЗОНУ ("YYYY-MM"): since — с какого сезона живёт, until —
    # с какого уже нет (не включая). Переключение по дате само, деплой можно
    # делать заранее (хозяин 30.12: «залить сейчас, а обновилось 1 января»).
    since: Optional[str] = None
    until: Optional[str] = None
    # Подсказка «на каких героях уже сыграл» (хозяин 18.12): fn(ctx, now) ->
    # катки, которые задание считает (текущий период), hero_pool — герои
    # пула, если задание про конкретных героев. /me отдаёт `heroes`
    # (engine.heroes.hero_detail), клиенты раскрывают список по клику.
    heroes: Optional[Callable] = None
    hero_pool: Optional[frozenset] = None


QUESTS: list[Quest] = [
    # ================= ЕЖЕДНЕВКИ (01–16) =================
    Quest("d01", 1, "daily", "Победная", "Выиграй рейтинговую катку", 15, until="2027-01",
          check=lambda m, ctx: m.is_win),
    Quest("d02", 2, "daily", "Двойная доза", "Две победы за один день", 25, until="2027-01",
          check=lambda m, ctx: sum(1 for r in ctx.day_rows(m) if r.is_win) >= 2),
    Quest("d03", 3, "daily", "Бессмертный", "Победа с ≤1 смертью", 20, until="2027-01",
          check=lambda m, ctx: m.is_win and m.deaths <= 1),
    Quest("d04", 4, "daily", "Фармила", "GPM 600+ за игру", 15, until="2027-01",
          check=lambda m, ctx: m.gpm >= 600),
    Quest("d05", 5, "daily", "Мудрец", "XPM 700+ за игру", 15, until="2027-01",
          check=lambda m, ctx: m.xpm >= 700),
    Quest("d06", 6, "daily", "Крипоед", "300+ ластхитов за игру", 20, until="2027-01",
          check=lambda m, ctx: m.last_hits >= 300),
    Quest("d07", 7, "daily", "Жадина", "20+ денаев за игру", 15, until="2027-01",
          check=lambda m, ctx: m.denies >= 20),
    Quest("d08", 8, "daily", "Терминатор", "10+ убийств за игру", 15, until="2027-01",
          check=lambda m, ctx: m.kills >= 10),
    Quest("d09", 9, "daily", "Дирижёр", "20+ ассистов за игру", 15, until="2027-01",
          check=lambda m, ctx: m.assists >= 20),
    Quest("d10", 10, "daily", "KDA-машина", "KDA ≥ 10 за игру", 20, until="2027-01",
          check=lambda m, ctx: kda(m) >= 10),
    Quest("d11", 11, "daily", "Разрушитель", "8 000+ урона по строениям", 15, until="2027-01",
          check=lambda m, ctx: m.tower_damage >= 8000),
    Quest("d12", 12, "daily", "Медбрат", "5 000+ лечения союзников", 15, until="2027-01",
          check=lambda m, ctx: m.hero_healing >= 5000),
    Quest("d13", 13, "daily", "Глаза команды", "10+ вардов (обсы + сентри) за игру", 15, until="2027-01",
          needs_parse=True, check=lambda m, ctx: m.is_parsed and m.wards_placed >= 10),
    Quest("d14", 14, "daily", "Лесник", "6+ стаков лагерей за игру", 20, until="2027-01",
          needs_parse=True, check=lambda m, ctx: m.is_parsed and m.camps_stacked >= 6),
    Quest("d15", 15, "daily", "Бегущий по рунам", "6+ подобранных рун за игру", 10, until="2027-01",
          needs_parse=True, check=lambda m, ctx: m.is_parsed and m.runes_picked >= 6),
    Quest("d16", 16, "daily", "Скромный герой", "Победа с ≤3 убийствами, но 15+ ассистов", 20, until="2027-01",
          check=lambda m, ctx: m.is_win and m.kills <= 3 and m.assists >= 15),

    # ================= ЕЖЕНЕДЕЛЬКИ (17–30) =================
    # w17 переименован по просьбе хозяина (30.09): «Ban» — ник друга.
    Quest("w17", 17, "weekly", "МАРК епта, что ты делаешь", "Три победы подряд в рейтинге", 60,
          check=lambda m, ctx: ctx.win_streak_ending_at(m) >= 3),
    Quest("w18", 18, "weekly", "Работяга", "7 рейтинговых за неделю", 50, until="2027-01",
          check=lambda m, ctx: len(ctx.week_rows(m)) >= 7),
    Quest("w19", 19, "weekly", "Пятидневка", "Сыграй в 5 разных дней недели", 60, until="2027-01",
          check=lambda m, ctx: len({ctx.day_key(r) for r in ctx.week_rows(m)}) >= 5),
    Quest("w20", 20, "weekly", "Гроссмейстер пула", "Победы на 5 разных героях за неделю", 70, until="2027-01",
          check=lambda m, ctx: len({r.hero_id for r in ctx.week_rows(m) if r.is_win}) >= 5,
          heroes=lambda ctx, now: [r for r in ctx.week_rows_at(now) if r.is_win]),
    Quest("w21", 21, "weekly", "Мясник", "Трипл-килл или лучше", 60, until="2027-01",
          needs_parse=True, check=lambda m, ctx: m.multi_kill_max >= 3),
    Quest("w22", 22, "weekly", "Доминатор", "Серия из 8+ убийств без смерти", 70, until="2027-01",
          needs_parse=True, title="Доминатор",
          check=lambda m, ctx: m.kill_streak_max >= 8),
    Quest("w23", 23, "weekly", "Спидраннер", "Победа за 25 минут или быстрее", 50, until="2027-01",
          check=lambda m, ctx: m.is_win and m.duration <= 25 * 60),
    Quest("w24", 24, "weekly", "Осада века", "Победа в игре длиной 60+ минут", 60, until="2027-01",
          check=lambda m, ctx: m.is_win and m.duration >= 60 * 60),
    Quest("w25", 25, "weekly", "Тонна урона", "40 000+ урона по героям в одной игре", 50, until="2027-01",
          check=lambda m, ctx: m.hero_damage >= 40000),
    Quest("w26", 26, "weekly", "Первая кровь", "Забери фёрстблад", 40, until="2027-01",
          needs_parse=True, check=lambda m, ctx: m.firstblood),
    Quest("w27", 27, "weekly", "Стабильность", "3 игры подряд с положительным KDA", 50, until="2027-01",
          check=lambda m, ctx: ctx.positive_kda_streak_ending_at(m) >= 3),
    Quest("w28", 28, "weekly", "Два лица", "За неделю: победа на коре И победа на саппорте", 70, until="2027-01",
          needs_parse=True,
          check=lambda m, ctx: any(r.is_win and is_core_game(r) for r in ctx.week_rows(m))
          and any(r.is_win and is_support_game(r) for r in ctx.week_rows(m))),
    Quest("w29", 29, "weekly", "Рошан наш", "Команда забрала 2+ Рошанов, и вы победили", 50, until="2027-01",
          needs_parse=True, check=lambda m, ctx: m.is_win and _extra(m, "team_roshans", 0) >= 2),
    Quest("w30", 30, "weekly", "Уровень эго", "Достигни 25 уровня героя в победной игре", 40, until="2027-01",
          check=lambda m, ctx: m.is_win and m.hero_level >= 25),

    # ================= МАРАФОНЫ СЕЗОНА (31–40) =================
    Quest("s31", 31, "season", "Марафонец", "30 рейтинговых за сезон", 200, until="2027-01",
          progress=lambda ctx: (len(ctx.rows), 30)),
    Quest("s32", 32, "season", "Двадцаточка", "20 побед за сезон", 250, until="2027-01",
          progress=lambda ctx: (sum(1 for r in ctx.rows if r.is_win), 20)),
    Quest("s33", 33, "season", "Коллекционер", "Победы на 12 разных героях за сезон", 200, until="2027-01",
          progress=lambda ctx: (len({r.hero_id for r in ctx.rows if r.is_win}), 12),
          heroes=lambda ctx, now: [r for r in ctx.rows if r.is_win]),
    Quest("s34", 34, "season", "Универсал", "Победы на коре, на миде и на саппорте за сезон", 300, until="2027-01",
          needs_parse=True,
          progress=lambda ctx: (
              sum([
                  any(r.is_win and r.lane_role == 2 for r in ctx.rows),
                  any(r.is_win and r.lane_role in (1, 3) and is_core_game(r) for r in ctx.rows),
                  any(r.is_win and is_support_game(r) for r in ctx.rows),
              ]), 3)),
    Quest("s35", 35, "season", "Комбайн", "5 000 ластхитов суммарно за сезон", 150, until="2027-01",
          progress=lambda ctx: (sum(r.last_hits for r in ctx.rows), 5000)),
    Quest("s36", 36, "season", "Жнец", "300 убийств суммарно за сезон", 200, until="2027-01",
          progress=lambda ctx: (sum(r.kills for r in ctx.rows), 300)),
    Quest("s37", 37, "season", "Смотрящий", "200 вардов суммарно за сезон", 200, until="2027-01",
          needs_parse=True,
          progress=lambda ctx: (sum(r.wards_placed for r in ctx.rows), 200)),
    # s38 «Восхождение» проверяется не по матчу, а при обновлении звания (poller).
    Quest("s38", 38, "season", "Восхождение", "Подними медаль за сезон (ранк-тир вырос)", 400,
          title="Восходящий"),
    Quest("s39", 39, "season", "Стахановец", "Закрой 20 ежедневок за сезон", 150, until="2027-01",
          progress=lambda ctx: (ctx.daily_completions_count(), 20)),
    Quest("s40", 40, "season", "Отбились от мег", "Победа в игре, где у вас снесли все бараки", 300, until="2027-01",
          check=lambda m, ctx: m.is_win and _extra(m, "own_rax_lost", 0) >= 6),

    # ================= КОМАНДНЫЕ (41–48) =================
    Quest("t41", 41, "team", "Дуо-катка", "Победа вдвоём из чата в одной команде", 40,
          team_check=lambda tc: tc.size >= 2 and tc.m.is_win),
    Quest("t42", 42, "team", "Трио", "Победа втроём из чата", 60,
          team_check=lambda tc: tc.size >= 3 and tc.m.is_win),
    Quest("t43", 43, "team", "ФУЛЛ СТАК", "Победа полным стаком 5/5 из чата", 150,
          special="fullstack", title="Фулл-стак",
          team_check=lambda tc: tc.size >= 5 and tc.m.is_win),
    Quest("t44", 44, "team", "Дружба крепче ММР", "5 совместных побед (от двоих) за сезон", 100,
          team_check=lambda tc: tc.joint_wins_season() >= 5),
    Quest("t45", 45, "team", "Спина к спине", "Две победы подряд одним и тем же составом", 80,
          team_check=lambda tc: tc.m.is_win and tc.lineup_prev_result() is True),
    Quest("t46", 46, "team", "Караван", "Стак 3+ выигрывает катку за ≤30 минут", 90,
          team_check=lambda tc: tc.size >= 3 and tc.m.is_win and tc.m.duration <= 30 * 60),
    Quest("t47", 47, "team", "Реванш-машина", "Стак проиграл — и тем же составом взял следующую", 120,
          team_check=lambda tc: tc.m.is_win and tc.lineup_prev_result() is False),
    Quest("t48", 48, "team", "Ночная смена", "Совместная победа в катке, начатой после полуночи", 50,
          team_check=lambda tc: tc.m.is_win and 0 <= _hour_msk(tc.m) < 6),

    # ================= АНТИ-АЧИВКИ (49–58) =================
    # a49 «Дно недели» и a58 «Якорь сезона» вешает еженедельная джоба (poller).
    Quest("a49", 49, "anti", "Дно недели", "Худший винрейт недели среди активных (мин. 5 игр)", 30,
          title="💀 Дно недели"),
    Quest("a50", 50, "anti", "Курьер бронзы", "0–1 убийств и 10+ смертей за игру", 10,
          repeat="day", title="Курьер",
          check=lambda m, ctx: m.kills <= 1 and m.deaths >= 10),
    Quest("a51", 51, "anti", "Донор крови", "15+ смертей за одну игру", 15,
          repeat="day", check=lambda m, ctx: m.deaths >= 15),
    Quest("a52", 52, "anti", "Спонсор вражеского кэрри", "3 поражения подряд", 20,
          repeat="match", check=lambda m, ctx: ctx.lose_streak_ending_at(m) == 3),
    Quest("a53", 53, "anti", "Слепой саппорт", "Игра на саппорте с 0 вардов", 10,
          needs_parse=True, repeat="day", title="Гринч",
          check=lambda m, ctx: m.is_parsed and m.duration >= 25 * 60 and m.wards_placed == 0
          and (m.lane_role == 4 or (m.last_hits < 60 and m.gpm < 350))),
    Quest("a54", 54, "anti", "Фармил, пока базу сносили", "GPM 700+ и поражение", 15,
          repeat="day", check=lambda m, ctx: m.gpm >= 700 and not m.is_win),
    Quest("a55", 55, "anti", "Пацифист поневоле", "Меньше 8 000 урона по героям за 40+ минут", 10,
          repeat="day", check=lambda m, ctx: m.duration >= 40 * 60 and m.hero_damage < 8000),
    Quest("a56", 56, "anti", "Проклятый", "Лузстрик 5 — чат обязан нажать F", 40,
          repeat="match", title="Проклятый",
          check=lambda m, ctx: ctx.lose_streak_ending_at(m) == 5),
    Quest("a57", 57, "anti", "Так близко", "Поражение в игре длиной 55+ минут", 15,
          repeat="day", check=lambda m, ctx: not m.is_win and m.duration >= 55 * 60),
    Quest("a58", 58, "anti", "Якорь сезона", "Стал «Дном недели» дважды за сезон", 50,
          title="Якорь сезона"),

    # ================= ПАСХАЛКИ (59–70) =================
    Quest("x59", 59, "secret", "РАМПАГА", "Пентакилл!", 200,
          needs_parse=True, repeat="match", special="rampage", title="Рампага",
          check=lambda m, ctx: m.multi_kill_max >= 5),
    Quest("x60", 60, "secret", "Ультра", "Ультра-килл (4 подряд)", 100, until="2027-01",
          needs_parse=True, repeat="match",
          check=lambda m, ctx: m.multi_kill_max == 4),
    Quest("x61", 61, "secret", "Рыцарь рапиры", "Закончил игру с Divine Rapier — и проиграл", 50, until="2027-01",
          repeat="match", check=lambda m, ctx: not m.is_win and ITEM_RAPIER in _items(m)),
    Quest("x62", 62, "secret", "Рапира победы", "Закончил победную игру с Divine Rapier", 100, until="2027-01",
          repeat="match", check=lambda m, ctx: m.is_win and ITEM_RAPIER in _items(m)),
    Quest("x63", 63, "secret", "Безупречный", "10+ убийств, 0 смертей, победа", 150,
          repeat="match", title="Безупречный",
          check=lambda m, ctx: m.is_win and m.kills >= 10 and m.deaths == 0),
    Quest("x64", 64, "secret", "Юбилейная", "Твоя сотая рейтинговая с момента привязки", 100, until="2027-01",
          check=lambda m, ctx: ctx.total_matches_all_time == 100),
    Quest("x65", 65, "secret", "Сова", "Победа в катке, начатой после трёх ночи", 50, until="2027-01",
          repeat="week", check=lambda m, ctx: m.is_win and 3 <= _hour_msk(m) < 7),
    Quest("x66", 66, "secret", "Однолюб", "3 победы подряд на одном герое", 80, until="2027-01",
          repeat="week",
          check=lambda m, ctx: m.is_win and ctx.same_hero_win_streak_ending_at(m) >= 3),
    Quest("x67", 67, "secret", "С возвращением", "Первая катка после перерыва 7+ дней", 30, until="2027-01",
          repeat="match", check=lambda m, ctx: ctx.gap_before_days(m) >= 7),
    Quest("x68", 68, "secret", "Царь горы", "Лично подобрал 2+ Аегиса за игру", 100, until="2027-01",
          needs_parse=True, repeat="match",
          check=lambda m, ctx: _extra(m, "aegis_picks", 0) >= 2),
    Quest("x69", 69, "secret", "Олигарх", "Нетворс 40 000+ за игру", 60, until="2027-01",
          repeat="week", check=lambda m, ctx: m.net_worth >= 40000),
    Quest("x70", 70, "secret", "Смурф?", "KDA 20+ за игру", 100, until="2027-01",
          repeat="week", check=lambda m, ctx: kda(m) >= 20),

    # =====================================================================
    # ОКТЯБРЬСКОЕ ПОПОЛНЕНИЕ (71–108), утверждено хозяином 30.09: хеллоуин,
    # именные ачивки по друзьям, жёсткие анти со штрафом (gas < 0).
    # =====================================================================

    # ================= ЕЖЕДНЕВКИ (71–82) =================
    # d71/d73 — хеллоуинские, с ноября 2026 retired (вместо них d109/d110)
    Quest("d71", 71, "daily", "Нежить", "Победа на герое-нежити (Pudge, Lich, Necro, WK, Undying, SF…)", 20, retired=True,
          check=lambda m, ctx: m.is_win and is_undead(m)),
    Quest("d72", 72, "daily", "Чёртова дюжина", "Ровно 13 убийств за игру", 20, until="2027-01",
          check=lambda m, ctx: m.kills == 13),
    Quest("d73", 73, "daily", "Полуночник", "Победа в катке, начатой между полуночью и тремя ночи", 20, retired=True,
          check=lambda m, ctx: m.is_win and 0 <= _hour_msk(m) < 3),
    Quest("d74", 74, "daily", "Я тебе вакцину поставлю", "Первая кровь твоя — и победа", 20,
          needs_parse=True, check=lambda m, ctx: m.is_win and m.firstblood),
    Quest("d75", 75, "daily", "Кровавая луна", "Серия из 5+ убийств без смерти", 20, until="2027-01",
          needs_parse=True, check=lambda m, ctx: m.kill_streak_max >= 5),
    Quest("d76", 76, "daily", "Гробовщик", "15+ убийств за игру", 25, until="2027-01",
          check=lambda m, ctx: m.kills >= 15),
    Quest("d77", 77, "daily", "Живучий", "Поражение в игре 40+ минут, но не больше 3 смертей", 15, until="2027-01",
          check=lambda m, ctx: not m.is_win and m.duration >= 40 * 60 and m.deaths <= 3),
    Quest("d78", 78, "daily", "Ведьмин котёл", "Победа с 5+ убийствами и 10+ ассистами", 15, until="2027-01",
          check=lambda m, ctx: m.is_win and m.kills >= 5 and m.assists >= 10),
    Quest("d79", 79, "daily", "Разоритель", "12 000+ урона по строениям", 20, until="2027-01",
          check=lambda m, ctx: m.tower_damage >= 12000),
    Quest("d80", 80, "daily", "Тьма сгущается", "Победа в игре длиной 50+ минут", 20, until="2027-01",
          check=lambda m, ctx: m.is_win and m.duration >= 50 * 60),
    Quest("d81", 81, "daily", "Кальянщик", "Купил 3+ дыма за катку", 20,
          needs_parse=True, title="Кальянщик",
          check=lambda m, ctx: m.is_parsed and _extra(m, "smokes", 0) >= 3),
    # d82 «Яшка в Тельняшке» с 03.10 — сезонное, см. блок марафонов ниже.

    # ================= ЕЖЕНЕДЕЛЬКИ (83–90) =================
    Quest("w83", 83, "weekly", "СуперГимнаст", "Победа без единой смерти в игре 40+ минут", 80, until="2027-01",
          check=lambda m, ctx: m.is_win and m.deaths == 0 and m.duration >= 40 * 60),
    Quest("w84", 84, "weekly", "Аня лечи меня, АНЯ!", "10 000+ лечения союзников за одну игру", 70,
          check=lambda m, ctx: m.hero_healing >= 10000),
    # w85–w87 — хеллоуинские, с ноября 2026 retired (вместо них w111–w113)
    Quest("w85", 85, "weekly", "Некромант", "3 победы на нежити за неделю", 70, title="Некромант", retired=True,
          check=lambda m, ctx: sum(1 for r in ctx.week_rows(m) if r.is_win and is_undead(r)) >= 3),
    Quest("w86", 86, "weekly", "Экзорцист", "Победа против 2+ героев-нежити в составе врага", 60, retired=True,
          check=lambda m, ctx: m.is_win
          and sum(1 for h in _extra(m, "enemy_heroes", []) if h in UNDEAD_HEROES) >= 2),
    Quest("w87", 87, "weekly", "Голова с плеч", "10+ убийств на герое-нежити", 60, retired=True,
          check=lambda m, ctx: is_undead(m) and m.kills >= 10),
    Quest("w88", 88, "weekly", "Восставший", "Победа сразу после 3+ поражений подряд", 60, until="2027-01",
          check=lambda m, ctx: m.is_win and ctx.lose_streak_before(m) >= 3),
    Quest("w89", 89, "weekly", "Кладбищенский сторож", "15+ вардов за игру", 50, until="2027-01",
          needs_parse=True, check=lambda m, ctx: m.is_parsed and m.wards_placed >= 15),
    Quest("w90", 90, "weekly", "Жатва", "40+ убийств суммарно за один день", 60, until="2027-01",
          check=lambda m, ctx: sum(r.kills for r in ctx.day_rows(m)) >= 40),

    # ================= МАРАФОНЫ СЕЗОНА (91–94) =================
    Quest("s91", 91, "season", "Ваня Виверна", "10 каток на Winter Wyvern за сезон", 200, title="Виверна",
          progress=lambda ctx: (sum(1 for r in ctx.rows if r.hero_id == HERO_WINTER_WYVERN), 10),
          heroes=lambda ctx, now: [r for r in ctx.rows if r.hero_id == HERO_WINTER_WYVERN],
          hero_pool=frozenset({HERO_WINTER_WYVERN})),
    # s92/s93 — хеллоуинские, с ноября 2026 retired (вместо них s114/s115)
    Quest("s92", 92, "season", "Тыквенный марафон", "13 побед на нежити за сезон", 250, retired=True,
          progress=lambda ctx: (sum(1 for r in ctx.rows if r.is_win and is_undead(r)), 13)),
    Quest("s93", 93, "season", "Ночной дозор", "10 каток, начатых после полуночи, за сезон", 150, retired=True,
          progress=lambda ctx: (sum(1 for r in ctx.rows if _night(r)), 10)),
    Quest("s94", 94, "season", "Легион", "15 каток с людьми из чата за сезон", 200, until="2027-01",
          progress=lambda ctx: (sum(1 for r in ctx.rows if (r.team_size or 0) >= 2), 15)),
    # «Яшка в Тельняшке» — переделано по просьбе хозяина 03.10: была ежедневка
    # «победа на морском герое», стало сезонное разовое (как s40): ПОБЕДА на
    # Снайпере на позиции поддержки (4/5; детекция саппорта — 5+ вардов,
    # нужен парс 📼) с положительным KDA (K+A > D, как в «Стабильности»),
    # 100 ⛽ (уточнения хозяина: победа обязательна, варды — в описание).
    # id оставлен «d82», чтобы уже полученные выполнения не пропали с полок
    # трофеев (поиск по BY_ID; категория — поле, по префиксу id ничего не
    # считается). Из пула ежедневок выбыло → ротация дня деплоя
    # перетасовалась один раз.
    Quest("d82", 82, "season", "Яшка в Тельняшке",
          "Победа на Снайпере на саппорте (4/5 позиция, 5+ вардов) с положительным KDA — раз за сезон", 100,
          needs_parse=True,
          check=lambda m, ctx: m.is_win and m.hero_id == HERO_SNIPER and is_support_game(m)
          and (m.kills + m.assists) > m.deaths),

    # ================= АНТИ-АЧИВКИ (95–100) =================
    # Две самые жёсткие — со ШТРАФОМ (gas < 0; poller не даёт уйти ниже нуля).
    Quest("a95", 95, "anti", "Чел, ну это жесть", "0–1 убийств и 15+ смертей. Я даже прибавить газа не могу тебе: −25", -25,
          repeat="day", title="Жесть",
          check=lambda m, ctx: m.kills <= 1 and m.deaths >= 15),
    Quest("a96", 96, "anti", "Ливер", "Бросил катку (abandon): −20 газа", -20,
          repeat="day", title="Ливер",
          check=lambda m, ctx: _extra(m, "leaver", 0) >= 2),
    Quest("a97", 97, "anti", "Зомби", "0 убийств и 0 ассистов за 30+ минут", 15,
          repeat="day", check=lambda m, ctx: m.duration >= 30 * 60 and m.kills == 0 and m.assists == 0),
    Quest("a98", 98, "anti", "Призрак", "GPM меньше 250 за 30+ минут", 10,
          repeat="day", check=lambda m, ctx: m.duration >= 30 * 60 and m.gpm < 250),
    Quest("a99", 99, "anti", "Пугало", "0 урона по строениям за 40+ минут", 10,
          repeat="day", check=lambda m, ctx: m.duration >= 40 * 60 and m.tower_damage == 0),
    Quest("a100", 100, "anti", "Тильт-машина", "4+ катки за день — и все проиграны", 25,
          repeat="day", title="Тильт",
          check=lambda m, ctx: len(ctx.day_rows(m)) >= 4 and not any(r.is_win for r in ctx.day_rows(m))),

    # ================= ПАСХАЛКИ (101–108) =================
    Quest("x101", 101, "secret", "Виверна, я тебя знаю", "25 каток на Winter Wyvern за сезон", 150,
          check=lambda m, ctx: sum(1 for r in ctx.season_rows_up_to(m) if r.hero_id == HERO_WINTER_WYVERN) == 25),
    # x102/x103/x105/x106 — хеллоуинские, с ноября 2026 retired (вместо них x116–x119)
    Quest("x102", 102, "secret", "Хеллоуин", "Победа вечером 31 октября (после 18:00)", 66, retired=True,
          repeat="week", check=lambda m, ctx: m.is_win and _halloween_night(m)),
    Quest("x103", 103, "secret", "Число зверя", "6 убийств, 6 смертей, 6 ассистов", 66, retired=True,
          repeat="match", check=lambda m, ctx: m.kills == 6 and m.deaths == 6 and m.assists == 6),
    Quest("x104", 104, "secret", "Восставший из фида", "Победа с 12+ смертями", 50, until="2027-01",
          repeat="week", title="Восставший из фида",
          check=lambda m, ctx: m.is_win and m.deaths >= 12),
    Quest("x105", 105, "secret", "Ночной кошмар", "3 победы за одну ночь (с полуночи до шести)", 100, retired=True,
          repeat="week", check=lambda m, ctx: sum(1 for r in ctx.day_rows(m) if r.is_win and _night(r)) >= 3),
    Quest("x106", 106, "secret", "Тыквенный король", "5 побед подряд на нежити", 150, retired=True,
          repeat="week", title="Тыквенный король",
          check=lambda m, ctx: m.is_win and is_undead(m) and ctx.undead_win_streak_ending_at(m) >= 5),
    Quest("x107", 107, "secret", "Кровавый след", "25+ убийств за игру", 100, until="2027-01",
          repeat="match", check=lambda m, ctx: m.kills >= 25),
    Quest("x108", 108, "secret", "Дым и зеркала", "5+ дымов за катку", 60, until="2027-01",
          needs_parse=True, repeat="week", check=lambda m, ctx: m.is_parsed and _extra(m, "smokes", 0) >= 5),

    # =====================================================================
    # НОЯБРЬСКОЕ ПОПОЛНЕНИЕ (109–119) — «Недрочабрь», утверждено хозяином
    # 31.10: воздержание = не фидить, терпеть до конца, не срываться. Ровно
    # вместо 11 хеллоуинских (retired выше): пулы остались 27/22/15/16/20.
    # С 01.12.2026 — retired (вместо них декабрьские d120…x130 ниже).
    # =====================================================================

    # ================= ЕЖЕДНЕВКИ (109–110) =================
    Quest("d109", 109, "daily", "Не пролил ни капли", "Победа без единой смерти", 25, retired=True,
          check=lambda m, ctx: m.is_win and m.deaths == 0),
    Quest("d110", 110, "daily", "Держался до конца", "Победа в катке 45+ минут не больше чем с 2 смертями", 20, retired=True,
          check=lambda m, ctx: m.is_win and m.duration >= 45 * 60 and m.deaths <= 2),

    # ================= ЕЖЕНЕДЕЛЬКИ (111–113) =================
    Quest("w111", 111, "weekly", "Сухая неделя", "5 каток подряд не больше чем с 3 смертями", 70, retired=True,
          check=lambda m, ctx: ctx.low_death_streak_ending_at(m, 3) >= 5),
    Quest("w112", 112, "weekly", "Три раза подряд", "3 победы подряд, в каждой не больше 3 смертей", 70, retired=True,
          check=lambda m, ctx: ctx.low_death_win_streak_ending_at(m, 3) >= 3),
    Quest("w113", 113, "weekly", "Только смотрел", "Победа на саппорте (5+ вардов) с 0 убийств и 15+ ассистами", 60, retired=True,
          needs_parse=True,
          check=lambda m, ctx: m.is_win and is_support_game(m) and m.kills == 0 and m.assists >= 15),

    # ================= МАРАФОНЫ СЕЗОНА (114–115) =================
    # s114 — прогресс = ТЕКУЩАЯ серия (может и уменьшаться после срыва)
    Quest("s114", 114, "season", "Двадцать без рук", "20 каток подряд не больше чем с 5 смертями (прогресс — текущая серия)", 250, retired=True,
          progress=lambda ctx: (ctx.season_low_death_streak(5), 20)),
    Quest("s115", 115, "season", "Месяц воздержания", "15 побед за сезон не больше чем с 3 смертями в каждой", 200, retired=True,
          progress=lambda ctx: (sum(1 for r in ctx.rows if r.is_win and r.deaths <= 3), 15)),

    # ================= ПАСХАЛКИ (116–119) =================
    Quest("x116", 116, "secret", "Первая ночь", "Победа 1 ноября", 66, retired=True,
          check=lambda m, ctx: m.is_win and _msk_date_is(m, 11, 1)),
    Quest("x117", 117, "secret", "Освобождение", "Победа 30 ноября после 20:00", 100, retired=True,
          check=lambda m, ctx: m.is_win and _msk_date_is(m, 11, 30) and _hour_msk(m) >= 20),
    Quest("x118", 118, "secret", "Железная выдержка", "5 побед подряд, в каждой не больше 2 смертей", 150, retired=True,
          repeat="week", title="Терпила",
          check=lambda m, ctx: ctx.low_death_win_streak_ending_at(m, 2) >= 5),
    Quest("x119", 119, "secret", "69", "6 убийств и 9 ассистов за игру", 69, retired=True,
          repeat="match", check=lambda m, ctx: m.kills == 6 and m.assists == 9),

    # =====================================================================
    # ДЕКАБРЬСКОЕ ПОПОЛНЕНИЕ (120–130) — «Рождество», хозяин 01.12: зимние
    # герои, подарки-ассисты, адвент, праздничные даты. Ровно вместо 11
    # ноябрьских (retired выше): пулы по-прежнему 27/22/15/16/20. Названия
    # сразу рождественские, шкурки не нужны.
    # С сезона 2027-01 — until (вместо них январские d131…x141 ниже).
    # =====================================================================

    # ================= ЕЖЕДНЕВКИ (120–121) =================
    Quest("d120", 120, "daily", "Снеговик", "Победа на зимнем герое (CM, Wyvern, Lich, AA, Tusk, Drow, Jakiro…)", 20, until="2027-01",
          check=lambda m, ctx: m.is_win and is_winter(m),
          heroes=lambda ctx, now: [r for r in ctx.day_rows_at(now) if is_winter(r)], hero_pool=WINTER_HEROES),
    Quest("d121", 121, "daily", "Дед Мороз", "Раздал подарки: 25+ ассистов за игру", 25, until="2027-01",
          check=lambda m, ctx: m.assists >= 25),

    # ================= ЕЖЕНЕДЕЛЬКИ (122–124) =================
    Quest("w122", 122, "weekly", "Ёлка во всю стену", "Победы на 7 разных героях за неделю", 80, until="2027-01",
          check=lambda m, ctx: len({r.hero_id for r in ctx.week_rows(m) if r.is_win}) >= 7,
          heroes=lambda ctx, now: [r for r in ctx.week_rows_at(now) if r.is_win]),
    Quest("w123", 123, "weekly", "Метель", "3 победы на зимних героях за неделю", 70, until="2027-01",
          check=lambda m, ctx: sum(1 for r in ctx.week_rows(m) if r.is_win and is_winter(r)) >= 3,
          heroes=lambda ctx, now: [r for r in ctx.week_rows_at(now) if is_winter(r)], hero_pool=WINTER_HEROES),
    Quest("w124", 124, "weekly", "Санта-Клаус", "Раздал подарки и не попался: 15+ ассистов и 0 смертей", 70, until="2027-01",
          check=lambda m, ctx: m.assists >= 15 and m.deaths == 0),

    # ================= МАРАФОНЫ СЕЗОНА (125–126) =================
    Quest("s125", 125, "season", "Адвент-календарь", "Сыграй хотя бы одну катку в 24 разных дня декабря", 250, until="2027-01",
          progress=lambda ctx: (len({ctx.day_key(r) for r in ctx.rows}), 24)),
    Quest("s126", 126, "season", "Снежная зима", "12 побед на зимних героях за сезон", 250, until="2027-01",
          progress=lambda ctx: (sum(1 for r in ctx.rows if r.is_win and is_winter(r)), 12),
          heroes=lambda ctx, now: [r for r in ctx.rows if r.is_win and is_winter(r)], hero_pool=WINTER_HEROES),

    # ================= ПАСХАЛКИ (127–130) =================
    Quest("x127", 127, "secret", "Сочельник", "Победа 24 декабря", 66, until="2027-01",
          check=lambda m, ctx: m.is_win and _msk_date_is(m, 12, 24)),
    Quest("x128", 128, "secret", "Проводил год", "Победа 31 декабря после 20:00", 100, until="2027-01",
          check=lambda m, ctx: m.is_win and _msk_date_is(m, 12, 31) and _hour_msk(m) >= 20),
    Quest("x129", 129, "secret", "Снежный король", "5 побед подряд на зимних героях", 150, until="2027-01",
          repeat="week", title="Снежный король",
          check=lambda m, ctx: m.is_win and is_winter(m) and ctx.pool_win_streak_ending_at(m, WINTER_HEROES) >= 5),
    Quest("x130", 130, "secret", "Куранты", "Ровно 12 убийств и 12 ассистов за игру", 120, until="2027-01",
          repeat="match", check=lambda m, ctx: m.kills == 12 and m.assists == 12),
    # =====================================================================
    # ЯНВАРСКОЕ ПОПОЛНЕНИЕ (131–141) — «Новый год», хозяин 30.12: «прям
    # новые» — не перекраска декабрьских, а свои механики: первая катка дня,
    # победа после проигрыша, хоровод героев, сумма убийств за неделю,
    # каникулы по дням, праздничные даты января (Рождество 7-го, Старый
    # Новый год, Крещение), «Ирония судьбы» — победа на незнакомом герое.
    # Ровно вместо 11 декабрьских (retired выше): пулы те же 27/22/15/16/20.
    # =====================================================================

    # ================= ЕЖЕДНЕВКИ (131–132) =================
    Quest("d131", 131, "daily", "С первого числа начну", "Победа в первой катке дня", 20, since="2027-01",
          check=lambda m, ctx: m.is_win and _first_of_day(m, ctx)),
    Quest("d132", 132, "daily", "Отходняк", "Проиграл — и тут же отыгрался: победа сразу после поражения в тот же день", 20, since="2027-01",
          check=lambda m, ctx: m.is_win and _rebound_same_day(m, ctx)),

    # ================= ЕЖЕНЕДЕЛЬКИ (133–135) =================
    Quest("w133", 133, "weekly", "Каникулы", "Победы в 4 разных дня недели", 70, since="2027-01",
          check=lambda m, ctx: len({ctx.day_key(r) for r in ctx.week_rows(m) if r.is_win}) >= 4),
    Quest("w134", 134, "weekly", "Хоровод", "3 победы подряд, каждая на новом герое", 70, since="2027-01",
          check=lambda m, ctx: m.is_win and _hero_hopping_streak(m, ctx) >= 3,
          heroes=lambda ctx, now: [r for r in ctx.week_rows_at(now) if r.is_win]),
    Quest("w135", 135, "weekly", "Фейерверк", "100+ убийств суммарно за неделю", 70, since="2027-01",
          check=lambda m, ctx: sum(r.kills for r in ctx.week_rows(m)) >= 100),

    # ================= МАРАФОНЫ СЕЗОНА (136–137) =================
    Quest("s136", 136, "season", "Каникулы по-взрослому", "Победы в 10 разных дней января", 250, since="2027-01",
          progress=lambda ctx: (len({ctx.day_key(r) for r in ctx.rows if r.is_win}), 10)),
    Quest("s137", 137, "season", "Крещение", "19 января: окунулся и вышел чистым — победа без единой смерти", 100, since="2027-01",
          check=lambda m, ctx: m.is_win and m.deaths == 0 and _msk_date_is(m, 1, 19)),

    # ================= ПАСХАЛКИ (138–141) =================
    Quest("x138", 138, "secret", "С Новым годом!", "Победа в ночь на 1 января (с полуночи до шести)", 100, since="2027-01",
          check=lambda m, ctx: m.is_win and _msk_date_is(m, 1, 1) and _hour_msk(m) < 6),
    Quest("x139", 139, "secret", "Старый Новый год", "Победа вечером 13 января после 20:00 или в ночь на 14-е", 66, since="2027-01",
          check=lambda m, ctx: m.is_win and ((_msk_date_is(m, 1, 13) and _hour_msk(m) >= 20) or (_msk_date_is(m, 1, 14) and _hour_msk(m) < 6))),
    Quest("x140", 140, "secret", "Ирония судьбы", "Попал не на того героя — и всё равно победил: первая катка на герое за 60 дней (после 10+ каток на других)", 100, since="2027-01",
          check=lambda m, ctx: m.is_win and _stranger_hero(m, ctx)),
    Quest("x141", 141, "secret", "Рождество", "Победа 7 января", 77, since="2027-01",
          check=lambda m, ctx: m.is_win and _msk_date_is(m, 1, 7)),
    # =====================================================================
    # БОЛЬШАЯ ЗАМЕНА «НОВЫЙ ГОД» (142–204), хозяин 30.12: «прям чуть ли не
    # все заменить». 63 старых (d01…d16, d72, d75…d80, w18…w30, w83, w88…w90,
    # s31…s37, s39, s40, s94, x60…x62, x64…x70, x104, x107, x108) — until
    # "2027-01" выше (в декабре ещё живут); вместо них 63 новых since
    # "2027-01" с новыми механиками. Остались: именные
    # друзей (d74, d81, d82, w17, w84, s91, x101), s38 «Восхождение» (поллер
    # сам даёт по росту медали), x59 «РАМПАГА» и x63 «Безупречный» (титулы и
    # особая карточка), командные и анти (анти ВЕЧНЫЕ — решение хозяина),
    # январские d131…x141. Пулы те же: 27/22/15/8/16/20.
    # =====================================================================

    # ================= ЕЖЕДНЕВКИ (142–164) =================
    Quest("d142", 142, "daily", "Застолье до утра", "Победа в катке, начатой после 22:00", 20, since="2027-01",
          check=lambda m, ctx: m.is_win and _hour_msk(m) >= 22),
    Quest("d143", 143, "daily", "Свет и тьма", "За день: победа за Radiant и победа за Dire", 25, since="2027-01",
          check=lambda m, ctx: any(r.is_win and r.is_radiant for r in ctx.day_rows(m)) and any(r.is_win and not r.is_radiant for r in ctx.day_rows(m))),
    Quest("d144", 144, "daily", "Утешительный приз", "25 уровень героя — в проигранной катке", 15, since="2027-01",
          check=lambda m, ctx: (not m.is_win) and m.hero_level >= 25),
    Quest("d145", 145, "daily", "Санта на саппорте", "Саппорт (5+ вардов): 15+ ассистов и не больше 3 смертей", 20, since="2027-01",
          needs_parse=True, check=lambda m, ctx: is_support_game(m) and m.assists >= 15 and m.deaths <= 3),
    Quest("d146", 146, "daily", "Крепость устояла", "Победа, не отдав ни одного барака", 20, since="2027-01",
          needs_parse=True, check=lambda m, ctx: m.is_win and m.is_parsed and _extra(m, "own_rax_lost", 0) == 0),
    Quest("d147", 147, "daily", "Дабл-дабл", "10+ убийств и 10+ ассистов в одной катке", 20, since="2027-01",
          check=lambda m, ctx: m.kills >= 10 and m.assists >= 10),
    Quest("d148", 148, "daily", "Домой до полуночи", "Победа в катке, начатой после 20:00 и закончившейся до полуночи", 15, since="2027-01",
          check=lambda m, ctx: m.is_win and _hour_msk(m) >= 20 and _end_msk(m).date() == _msk(m).date()),
    Quest("d149", 149, "daily", "Фейерверк по героям", "25 000+ урона по героям за катку", 20, since="2027-01",
          check=lambda m, ctx: m.hero_damage >= 25000),
    Quest("d150", 150, "daily", "Блиц", "Победа за 20 минут или быстрее", 25, since="2027-01",
          check=lambda m, ctx: m.is_win and m.duration <= 20 * 60),
    Quest("d151", 151, "daily", "Пересидел всех", "Катка длиной 60+ минут — любой исход", 15, since="2027-01",
          check=lambda m, ctx: m.duration >= 60 * 60),
    Quest("d152", 152, "daily", "Две тысячи двадцать семь", "Убийства + ассисты = ровно 27", 20, since="2027-01",
          check=lambda m, ctx: m.kills + m.assists == 27),
    Quest("d153", 153, "daily", "Богатый стол", "Победа с нетворсом 30 000+", 15, since="2027-01",
          check=lambda m, ctx: m.is_win and m.net_worth >= 30000),
    Quest("d154", 154, "daily", "Пришёл без подарка", "Победа с 0 убийств, но 10+ ассистами", 20, since="2027-01",
          check=lambda m, ctx: m.is_win and m.kills == 0 and m.assists >= 10),
    Quest("d155", 155, "daily", "Сменил маску", "Победы на двух разных героях за день", 25, since="2027-01",
          check=lambda m, ctx: len({r.hero_id for r in ctx.day_rows(m) if r.is_win}) >= 2,
          heroes=lambda ctx, now: [r for r in ctx.day_rows_at(now) if r.is_win]),
    Quest("d156", 156, "daily", "Отомстил за вчера", "Победа на герое, на котором вчера проиграл", 25, since="2027-01",
          check=lambda m, ctx: m.is_win and any(r.hero_id == m.hero_id and not r.is_win for r in _yesterday_rows(m, ctx))),
    Quest("d157", 157, "daily", "Трезвый день", "3 катки за день, в каждой не больше 3 смертей", 20, since="2027-01",
          check=lambda m, ctx: len(ctx.day_rows(m)) >= 3 and all(r.deaths <= 3 for r in ctx.day_rows(m))),
    Quest("d158", 158, "daily", "Сам всё сделал", "Победа с 12+ убийствами, и убийств больше, чем ассистов", 20, since="2027-01",
          check=lambda m, ctx: m.is_win and m.kills >= 12 and m.kills > m.assists),
    Quest("d159", 159, "daily", "Всё на стол", "15+ ассистов, и их втрое больше, чем убийств", 15, since="2027-01",
          check=lambda m, ctx: m.assists >= 15 and m.assists >= 3 * m.kills),
    Quest("d160", 160, "daily", "Проиграл, но чист", "Поражение без единой смерти", 15, since="2027-01",
          check=lambda m, ctx: (not m.is_win) and m.deaths == 0),
    Quest("d161", 161, "daily", "Хет-трик дня", "Три победы за день", 30, since="2027-01",
          check=lambda m, ctx: sum(1 for r in ctx.day_rows(m) if r.is_win) >= 3),
    Quest("d162", 162, "daily", "Двойной стандарт", "GPM 600+ и XPM 700+ в одной катке", 20, since="2027-01",
          check=lambda m, ctx: m.gpm >= 600 and m.xpm >= 700),
    Quest("d163", 163, "daily", "Рошан на закуску", "Команда забрала Рошана — и вы победили", 15, since="2027-01",
          needs_parse=True, check=lambda m, ctx: m.is_win and _extra(m, "team_roshans", 0) >= 1),
    Quest("d164", 164, "daily", "Щит под ёлкой", "Лично подобрал Аегис", 20, since="2027-01",
          needs_parse=True, check=lambda m, ctx: _extra(m, "aegis_picks", 0) >= 1),

    # ================= ЕЖЕНЕДЕЛЬКИ (165–181) =================
    Quest("w165", 165, "weekly", "Трипл-дабл", "10+ убийств, 10+ ассистов и 10+ денаев в одной катке", 70, since="2027-01",
          check=lambda m, ctx: m.kills >= 10 and m.assists >= 10 and m.denies >= 10),
    Quest("w166", 166, "weekly", "Десятка", "10 каток за неделю", 60, since="2027-01",
          check=lambda m, ctx: len(ctx.week_rows(m)) >= 10),
    Quest("w167", 167, "weekly", "Четыре тоста подряд", "4 победы подряд", 80, since="2027-01",
          check=lambda m, ctx: m.is_win and ctx.win_streak_ending_at(m) >= 4),
    Quest("w168", 168, "weekly", "Три роли", "За неделю победы на миде, на коре и на саппорте", 70, since="2027-01",
          needs_parse=True, check=lambda m, ctx: _roles_won(ctx.week_rows(m)) >= 3),
    Quest("w169", 169, "weekly", "Полсотни ассистов", "50+ ассистов суммарно за неделю", 60, since="2027-01",
          check=lambda m, ctx: sum(r.assists for r in ctx.week_rows(m)) >= 50),
    Quest("w170", 170, "weekly", "Снёс квартал", "30 000+ урона по строениям суммарно за неделю", 60, since="2027-01",
          check=lambda m, ctx: sum(r.tower_damage for r in ctx.week_rows(m)) >= 30000),
    Quest("w171", 171, "weekly", "Лекарь недели", "20 000+ лечения союзников суммарно за неделю", 60, since="2027-01",
          check=lambda m, ctx: sum(r.hero_healing for r in ctx.week_rows(m)) >= 20000),
    Quest("w172", 172, "weekly", "Без провалов", "7+ каток за неделю и ни разу два поражения подряд", 70, since="2027-01",
          check=lambda m, ctx: len(ctx.week_rows(m)) >= 7 and _no_two_losses_in_row(ctx.week_rows(m))),
    Quest("w173", 173, "weekly", "Ранняя пташка", "Победа в катке, начатой до 10:00", 60, since="2027-01",
          check=lambda m, ctx: m.is_win and 6 <= _hour_msk(m) < 10),
    Quest("w174", 174, "weekly", "Оба выходных", "Победа в субботу и победа в воскресенье", 60, since="2027-01",
          check=lambda m, ctx: any(r.is_win and _msk(r).weekday() == 5 for r in ctx.week_rows(m)) and any(r.is_win and _msk(r).weekday() == 6 for r in ctx.week_rows(m))),
    Quest("w175", 175, "weekly", "Четыре дабла", "4 катки с дабл-киллом за неделю", 60, since="2027-01",
          check=lambda m, ctx: sum(1 for r in ctx.week_rows(m) if r.multi_kill_max >= 2) >= 4),
    Quest("w176", 176, "weekly", "По обе стороны", "3 победы за Radiant и 3 за Dire за неделю", 70, since="2027-01",
          check=lambda m, ctx: sum(1 for r in ctx.week_rows(m) if r.is_win and r.is_radiant) >= 3 and sum(1 for r in ctx.week_rows(m) if r.is_win and not r.is_radiant) >= 3),
    Quest("w177", 177, "weekly", "Дважды по пятнадцать", "Две катки с 15+ убийствами за неделю", 70, since="2027-01",
          check=lambda m, ctx: sum(1 for r in ctx.week_rows(m) if r.kills >= 15) >= 2),
    Quest("w178", 178, "weekly", "Глаза всю неделю", "5 каток с 5+ вардов за неделю", 60, since="2027-01",
          needs_parse=True, check=lambda m, ctx: sum(1 for r in ctx.week_rows(m) if is_support_game(r)) >= 5),
    Quest("w179", 179, "weekly", "Пятнадцать рун", "15 подобранных рун суммарно за неделю", 60, since="2027-01",
          needs_parse=True, check=lambda m, ctx: sum(r.runes_picked for r in ctx.week_rows(m)) >= 15),
    Quest("w180", 180, "weekly", "Пять часов в Доте", "5 часов в катках суммарно за неделю", 70, since="2027-01",
          check=lambda m, ctx: sum(r.duration for r in ctx.week_rows(m)) >= 5 * 3600),
    Quest("w181", 181, "weekly", "Восемь масок", "Сыграл на 8 разных героях за неделю", 60, since="2027-01",
          check=lambda m, ctx: len({r.hero_id for r in ctx.week_rows(m)}) >= 8,
          heroes=lambda ctx, now: list(ctx.week_rows_at(now))),

    # ================= МАРАФОНЫ СЕЗОНА (182–191) =================
    Quest("s182", 182, "season", "Сутки в Доте", "24 часа в катках суммарно за сезон", 250, since="2027-01",
          progress=lambda ctx: (sum(r.duration for r in ctx.rows) // 3600, 24)),
    Quest("s183", 183, "season", "Пятьсот ассистов", "500 ассистов суммарно за сезон", 250, since="2027-01",
          progress=lambda ctx: (sum(r.assists for r in ctx.rows), 500)),
    Quest("s184", 184, "season", "Полмиллиона", "500 000 нетворса суммарно за сезон", 200, since="2027-01",
          progress=lambda ctx: (sum(r.net_worth for r in ctx.rows), 500000)),
    Quest("s185", 185, "season", "Триста денаев", "300 денаев суммарно за сезон", 200, since="2027-01",
          progress=lambda ctx: (sum(r.denies for r in ctx.rows), 300)),
    Quest("s186", 186, "season", "Семь тостов подряд", "Серия из 7 побед за сезон (прогресс — лучшая серия)", 300, since="2027-01",
          progress=lambda ctx: (min(_best_win_streak(ctx.rows), 7), 7)),
    Quest("s187", 187, "season", "Двадцать масок", "Победы на 20 разных героях за сезон", 300, since="2027-01",
          progress=lambda ctx: (len({r.hero_id for r in ctx.rows if r.is_win}), 20),
          heroes=lambda ctx, now: [r for r in ctx.rows if r.is_win]),
    Quest("s188", 188, "season", "Полная неделя", "Победа в каждый из семи дней недели за сезон (пн…вс)", 200, since="2027-01",
          progress=lambda ctx: (len({_msk(r).weekday() for r in ctx.rows if r.is_win}), 7)),
    Quest("s189", 189, "season", "Пять Рошанов", "Команда забрала Рошана в 5 катках за сезон", 200, since="2027-01",
          needs_parse=True, progress=lambda ctx: (sum(1 for r in ctx.rows if _extra(r, "team_roshans", 0) >= 1), 5)),
    Quest("s190", 190, "season", "Все роли за день", "За один день победы на миде, на коре и на саппорте", 150, since="2027-01",
          needs_parse=True, check=lambda m, ctx: _roles_won(ctx.day_rows(m)) >= 3),
    Quest("s191", 191, "season", "Миллион урона", "1 000 000 урона по героям суммарно за сезон", 250, since="2027-01",
          progress=lambda ctx: (sum(r.hero_damage for r in ctx.rows), 1000000)),

    # ================= ПАСХАЛКИ (192–204) =================
    Quest("x192", 192, "secret", "2027", "Ровно 20 убийств, 2 смерти и 7 ассистов", 150, since="2027-01",
          repeat="match", check=lambda m, ctx: (m.kills, m.deaths, m.assists) == (20, 2, 7)),
    Quest("x193", 193, "secret", "Зеркало", "Убийств, смертей и ассистов поровну — и не ноль", 100, since="2027-01",
          repeat="match", check=lambda m, ctx: m.kills == m.deaths == m.assists and m.kills > 0),
    Quest("x194", 194, "secret", "Чистый саппорт", "Победа без единого ластхита в катке 25+ минут", 77, since="2027-01",
          check=lambda m, ctx: m.is_win and m.last_hits == 0 and m.duration >= 25 * 60),
    Quest("x195", 195, "secret", "Комбайн-рекорд", "500+ ластхитов за одну катку", 100, since="2027-01",
          repeat="match", check=lambda m, ctx: m.last_hits >= 500),
    Quest("x196", 196, "secret", "Двойная первая кровь", "Фёрстблад в двух катках за один день", 77, since="2027-01",
          repeat="week", check=lambda m, ctx: sum(1 for r in ctx.day_rows(m) if r.firstblood) >= 2),
    Quest("x197", 197, "secret", "Сова и жаворонок", "За один день: победа до 08:00 и победа после 23:00", 100, since="2027-01",
          check=lambda m, ctx: any(r.is_win and _hour_msk(r) < 8 for r in ctx.day_rows(m)) and any(r.is_win and _hour_msk(r) >= 23 for r in ctx.day_rows(m))),
    Quest("x198", 198, "secret", "Десять подряд", "10 побед подряд", 300, since="2027-01",
          repeat="week", title="Непобедимый",
          check=lambda m, ctx: m.is_win and ctx.win_streak_ending_at(m) >= 10),
    Quest("x199", 199, "secret", "Двухсотая", "Твоя двухсотая рейтинговая с момента привязки", 200, since="2027-01",
          check=lambda m, ctx: ctx.total_matches_all_time == 200),
    Quest("x200", 200, "secret", "Ровно час", "Победа в катке длиной ровно 60 минут", 77, since="2027-01",
          repeat="match", check=lambda m, ctx: m.is_win and 3600 <= m.duration < 3660),
    Quest("x201", 201, "secret", "Полный Санта", "15 000+ лечения и ни одной смерти", 100, since="2027-01",
          repeat="match", check=lambda m, ctx: m.hero_healing >= 15000 and m.deaths == 0),
    Quest("x202", 202, "secret", "Друг Рошана", "Команда забрала 3+ Рошанов за катку", 100, since="2027-01",
          needs_parse=True, repeat="match", check=lambda m, ctx: _extra(m, "team_roshans", 0) >= 3),
    Quest("x203", 203, "secret", "Полный круг", "Победы на 4 разных героях за один день", 120, since="2027-01",
          repeat="week", check=lambda m, ctx: len({r.hero_id for r in ctx.day_rows(m) if r.is_win}) >= 4),
    Quest("x204", 204, "secret", "Невидимка", "Победа с 0 убийств, 0 смертей и 20+ ассистами", 100, since="2027-01",
          repeat="match", check=lambda m, ctx: m.is_win and m.kills == 0 and m.deaths == 0 and m.assists >= 20),
]

BY_ID: dict[str, Quest] = {q.id: q for q in QUESTS}


# Живые задания — ПО СЕЗОНУ: без retired и внутри окна since/until. Только
# они попадают в пулы, активные списки движка, бинго и /me; полки трофеев
# ходят через BY_ID. Сезон берётся у катки (m.season) или текущий — поэтому
# декабрьская катка, дошедшая до поллера 1 января, судится по декабрьскому
# набору, а январская — по январскому; деплой можно делать заранее.
def is_live(q: Quest, season: str) -> bool:
    if q.retired:
        return False
    if q.since and season < q.since:
        return False
    if q.until and season >= q.until:
        return False
    return True


_ACTIVE_CACHE: dict[str, list[Quest]] = {}


def active_quests(season: str) -> list[Quest]:
    lst = _ACTIVE_CACHE.get(season)
    if lst is None:
        lst = [q for q in QUESTS if is_live(q, season)]
        _ACTIVE_CACHE[season] = lst
    return lst


def daily_pool(season: str) -> list[str]:
    return [q.id for q in active_quests(season) if q.category == "daily"]


def weekly_pool(season: str) -> list[str]:
    return [q.id for q in active_quests(season) if q.category == "weekly"]


def secret_quests(season: str) -> list[Quest]:
    return sorted((q for q in active_quests(season) if q.category == "secret"), key=lambda q: q.num)


def _season_of_key(key: str) -> str:
    """Сезон из ключа периода: "2027-01-05" / "2027-01-W01" → "2027-01"."""
    return key[:7]


def daily_rotation(day_key: str) -> list[str]:
    """Детерминированные ежедневки на дату — переживают рестарты сервера.
    Пул — по сезону даты: 31 декабря ротация декабрьская, 1 января —
    январская."""
    rnd = random.Random(f"gandolium:daily:{day_key}")
    return sorted(rnd.sample(daily_pool(_season_of_key(day_key)), DAILY_ACTIVE))


def weekly_rotation(week_key: str) -> list[str]:
    rnd = random.Random(f"gandolium:weekly:{week_key}")
    return sorted(rnd.sample(weekly_pool(_season_of_key(week_key)), WEEKLY_ACTIVE))
