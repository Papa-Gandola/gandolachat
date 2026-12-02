"""API «Ёлки» Гандолиума (см. compendium/tree.py): своя ёлка, коллекция,
каталог, магазин за газ, подарки друзьям, галерея чужих ёлок, голосование
«Ёлка года», архив победителей. Префикс /api/compendium/tree."""
from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import select, func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models import User, CompendiumProfile, XmasTree, XmasOrnament, XmasVote, XmasContest
from app.auth import get_current_user
from app.compendium import tree as T
from app.compendium import bets
from app.compendium.engine import current_season

router = APIRouter(prefix="/api/compendium/tree", tags=["xmas-tree"])


def _tree_dict(t: XmasTree | None, username: str | None = None) -> dict:
    if t is None:
        return {"type": "spruce", "layout": [], "burned": False, "archived": False, "year": T.tree_year()}
    layout = []
    for it in (t.layout or []):
        info = T.ornament_info(str(it.get("key", "")))
        layout.append({**it, "emoji": info["emoji"], "name": info["name"]})
    return {"type": t.tree_type, "layout": layout, "burned": t.burned, "archived": t.archived,
            "year": t.year, "updated_at": t.updated_at.isoformat() if t.updated_at else None,
            **({"username": username} if username else {})}


async def _gas(db: AsyncSession, user_id: int) -> int:
    prof = (await db.execute(
        select(CompendiumProfile).where(CompendiumProfile.user_id == user_id, CompendiumProfile.season == current_season())
    )).scalar_one_or_none()
    return prof.gas if prof else 0


@router.get("")
async def my_tree(db: AsyncSession = Depends(get_db), current_user: User = Depends(get_current_user)):
    year = T.tree_year()
    ph = T.phase()
    tree = (await db.execute(
        select(XmasTree).where(XmasTree.user_id == current_user.id, XmasTree.year == year)
    )).scalar_one_or_none()
    coll = await collection_or_empty(db, current_user, year)
    placed = {it.get("uid") for it in ((tree.layout if tree else None) or [])}
    for c in coll:
        c["placed"] = c["uid"] in placed
    owned = await T.owned_trees(db, current_user.id)
    unlocked = {c["key"] for c in coll if c["source"] in ("quest", "cat", "level", "title")}
    catalog = []
    for o in T._ORN:
        d = T.ornament_info(o.key)
        d["unlocked"] = o.key in unlocked if o.source != "shop" else None
        catalog.append(d)
    vote = (await db.execute(
        select(XmasVote).where(XmasVote.year == year, XmasVote.voter_id == current_user.id)
    )).scalar_one_or_none()
    contest = (await db.execute(select(XmasContest).where(XmasContest.year == year))).scalar_one_or_none()
    return {
        "year": year,
        "phase": ph,
        "tree": _tree_dict(tree),
        "collection": coll,
        "catalog": catalog,
        "trees": [{"key": t.key, "name": t.name, "price": t.price, "desc": t.desc, "owned": t.key in owned}
                  for t in T.TREE_TYPES.values()],
        "gas": await _gas(db, current_user.id),
        "gift_fee": T.GIFT_FEE,
        "max_placed": T.MAX_PLACED,
        "vote": {"open": ph == "voting", "from_day": T.VOTE_DAY_FROM, "voted_for": vote.tree_user_id if vote else None},
        "contest": ({"winner_user_id": contest.winner_user_id, "winner_username": contest.winner_username,
                     "votes": contest.votes} if contest else None),
    }


async def collection_or_empty(db: AsyncSession, user: User, year: int) -> list[dict]:
    return await T.collection(db, user, year)


class LayoutItem(BaseModel):
    uid: str
    x: float
    y: float


class TreeIn(BaseModel):
    tree_type: str | None = None
    layout: list[LayoutItem] | None = None


@router.put("")
async def save_tree(data: TreeIn, db: AsyncSession = Depends(get_db), current_user: User = Depends(get_current_user)):
    year = T.tree_year()
    if T.phase() not in ("decorate", "voting"):
        raise HTTPException(409, "Ёлку можно наряжать только в декабре")
    tree = await T.get_or_create_tree(db, current_user.id, year)
    if tree.burned:
        raise HTTPException(409, "Ёлка сгорела")
    if data.tree_type is not None:
        if data.tree_type not in T.TREE_TYPES:
            raise HTTPException(400, "Нет такой ёлки")
        if data.tree_type not in await T.owned_trees(db, current_user.id):
            raise HTTPException(400, "Эта ёлка не куплена")
        tree.tree_type = data.tree_type
    if data.layout is not None:
        coll = await T.collection(db, current_user, year)
        tree.layout = T.validate_layout([i.model_dump() for i in data.layout], coll, tree.layout or [])
    tree.updated_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(tree)
    return _tree_dict(tree)


class BuyIn(BaseModel):
    item: str            # "tree:<key>" | "orn:<key>"


@router.post("/buy")
async def buy(data: BuyIn, db: AsyncSession = Depends(get_db), current_user: User = Depends(get_current_user)):
    if T.phase() not in ("decorate", "voting"):
        raise HTTPException(409, "Магазин открыт только в декабре")
    year = T.tree_year()
    await T.lock_user(db, current_user.id)      # «уже есть» + списание — атомарно
    kind, _, key = data.item.partition(":")
    if kind == "tree":
        t = T.TREE_TYPES.get(key)
        if not t:
            raise HTTPException(400, "Нет такой ёлки")
        if key in await T.owned_trees(db, current_user.id):
            raise HTTPException(400, "Уже есть")
        price, source = t.price, "tree"
    elif kind == "orn":
        o = T.ORNAMENTS.get(key)
        if not o or o.source != "shop":
            raise HTTPException(400, "Эта игрушка не продаётся")
        price, source = o.price or 0, "shop"
    else:
        raise HTTPException(400, "item: tree:<key> или orn:<key>")
    if price > 0 and not await bets.try_debit(db, current_user.id, current_season(), price):
        raise HTTPException(400, f"Не хватает газа: нужно {price}⛽")
    row = XmasOrnament(user_id=current_user.id, year=year, key=key, source=source)
    db.add(row)
    await db.commit()
    await db.refresh(row)
    return {"ok": True, "uid": f"i{row.id}", "key": key, "gas": await _gas(db, current_user.id)}


class GiftIn(BaseModel):
    to_user_id: int
    key: str


@router.post("/gift")
async def gift(data: GiftIn, db: AsyncSession = Depends(get_db), current_user: User = Depends(get_current_user)):
    """Купить игрушку другу: цена + GIFT_FEE, вешается на его ёлку сразу,
    снять он её не может (двигать — может)."""
    if T.phase() not in ("decorate", "voting"):
        raise HTTPException(409, "Подарки только в декабре")
    if data.to_user_id == current_user.id:
        raise HTTPException(400, "Себе — через магазин")
    o = T.ORNAMENTS.get(data.key)
    if not o or o.source != "shop":
        raise HTTPException(400, "Дарить можно только игрушки из магазина")
    to_user = await db.get(User, data.to_user_id)
    if not to_user or not to_user.is_approved or to_user.is_bot:
        raise HTTPException(404, "Кому дарим?")
    year = T.tree_year()
    price = (o.price or 0) + T.GIFT_FEE
    await T.lock_user(db, current_user.id)
    if not await bets.try_debit(db, current_user.id, current_season(), price):
        raise HTTPException(400, f"Не хватает газа: нужно {price}⛽")
    row = XmasOrnament(user_id=to_user.id, year=year, key=o.key, source="gift",
                       from_user_id=current_user.id, from_username=current_user.username)
    db.add(row)
    await db.flush()
    tree = await T.get_or_create_tree(db, to_user.id, year)
    x, y = T.random_spot()
    tree.layout = [*(tree.layout or []), {"uid": f"i{row.id}", "key": o.key, "x": x, "y": y,
                                          "from_id": current_user.id, "from_name": current_user.username}]
    tree.updated_at = datetime.now(timezone.utc)
    await db.commit()
    try:
        from app.push import send_push
        await send_push(db, [to_user.id], "🎄 Подарок на ёлку",
                        f"{current_user.username} повесил на твою ёлку: {o.emoji} {o.name}",
                        {"type": "xmas_gift", "from_user_id": current_user.id})
    except Exception as e:
        print(f"[xmas] пуш о подарке не ушёл: {type(e).__name__}: {e}")
    return {"ok": True, "gas": await _gas(db, current_user.id)}


@router.get("/gallery")
async def gallery(db: AsyncSession = Depends(get_db), current_user: User = Depends(get_current_user)):
    """Все ёлки года (для просмотра, подарков и голосования). Голоса видны
    только после подведения итогов."""
    year = T.tree_year()
    rows = (await db.execute(
        select(XmasTree, User.username).join(User, User.id == XmasTree.user_id).where(XmasTree.year == year)
        .order_by(XmasTree.updated_at.desc())
    )).all()
    contest = (await db.execute(select(XmasContest).where(XmasContest.year == year))).scalar_one_or_none()
    votes = await T.votes_by_tree(db, year) if contest else {}
    out = []
    for t, name in rows:
        out.append({"user_id": t.user_id, "username": name, "type": t.tree_type,
                    "ornaments": len(t.layout or []), "burned": t.burned, "archived": t.archived,
                    **({"votes": votes.get(t.user_id, 0)} if contest else {})})
    # друзья без ёлки — чтобы можно было подарить первую игрушку
    users = (await db.execute(
        select(User.id, User.username).where(User.is_approved.is_(True), User.is_bot.is_(False))
    )).all()
    have = {o["user_id"] for o in out}
    others = [{"user_id": uid, "username": name} for uid, name in users if uid not in have and uid != current_user.id]
    return {"year": year, "phase": T.phase(), "trees": out, "without_tree": others,
            "contest": ({"winner_user_id": contest.winner_user_id, "winner_username": contest.winner_username,
                         "votes": contest.votes} if contest else None)}


@router.get("/archive")
async def archive(db: AsyncSession = Depends(get_db), current_user: User = Depends(get_current_user)):
    """Ёлки победителей прошлых лет (archived=True)."""
    rows = (await db.execute(
        select(XmasTree, User.username, XmasContest.votes)
        .join(User, User.id == XmasTree.user_id)
        .join(XmasContest, XmasContest.year == XmasTree.year)
        .where(XmasTree.archived.is_(True)).order_by(XmasTree.year.desc())
    )).all()
    return [{**_tree_dict(t, name), "votes": v} for t, name, v in rows]


@router.get("/user/{user_id}")
async def user_tree(user_id: int, db: AsyncSession = Depends(get_db), current_user: User = Depends(get_current_user)):
    user = await db.get(User, user_id)
    if not user:
        raise HTTPException(404, "User not found")
    year = T.tree_year()
    tree = (await db.execute(
        select(XmasTree).where(XmasTree.user_id == user_id, XmasTree.year == year)
    )).scalar_one_or_none()
    return {"user_id": user_id, "username": user.username, "phase": T.phase(), **_tree_dict(tree, user.username)}


class VoteIn(BaseModel):
    user_id: int


@router.post("/vote")
async def vote(data: VoteIn, db: AsyncSession = Depends(get_db), current_user: User = Depends(get_current_user)):
    if T.phase() != "voting":
        raise HTTPException(409, f"Голосование — с {T.VOTE_DAY_FROM} декабря до Нового года")
    if data.user_id == current_user.id:
        raise HTTPException(400, "За свою ёлку нельзя")
    year = T.tree_year()
    target = (await db.execute(
        select(XmasTree).where(XmasTree.user_id == data.user_id, XmasTree.year == year)
    )).scalar_one_or_none()
    if not target:
        raise HTTPException(404, "У него нет ёлки")
    existing = (await db.execute(
        select(XmasVote).where(XmasVote.year == year, XmasVote.voter_id == current_user.id)
    )).scalar_one_or_none()
    if existing:
        existing.tree_user_id = data.user_id
    else:
        db.add(XmasVote(year=year, voter_id=current_user.id, tree_user_id=data.user_id))
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise HTTPException(409, "Повтори")
    return {"ok": True, "voted_for": data.user_id}
