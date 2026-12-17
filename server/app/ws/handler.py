from fastapi import WebSocket, WebSocketDisconnect
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func, update
from datetime import datetime, timedelta, timezone
import asyncio
import re
import time
from app.models import Chat, Message, User, Reaction, read_receipts, chat_members
from app.markers import humanize
from app.mentions import extract_mentions
from app.ws.manager import manager
from app.config import settings


# Ephemeral "who pressed Играть" state for /dota_call cards, keyed by the
# card's message_id: {message_id: {"users": {user_id: username}, "at": ts}}.
# In-memory on purpose — a game call is a right-now thing; losing the list on
# a server restart is fine, and messages themselves expire in 2 days anyway.
_dota_ready: dict[int, dict] = {}
_DOTA_READY_TTL = 3 * 3600  # seconds — prune calls older than 3 hours


def _touch_dota_ready(message_id: int) -> dict:
    now = time.time()
    for stale in [m for m, e in _dota_ready.items() if now - e["at"] > _DOTA_READY_TTL]:
        _dota_ready.pop(stale, None)
    entry = _dota_ready.setdefault(message_id, {"users": {}, "at": now})
    entry["at"] = now
    return entry


# asyncio only keeps WEAK references to tasks created via create_task — if no
# one holds a strong ref, a sleeping task can be GC'd before it fires. This
# bit us: a folded hand scheduled the next-hand timer, function returned, task
# got collected, next hand never started. Hold strong refs here until done.
_bg_tasks: set[asyncio.Task] = set()

def _spawn(coro):
    t = asyncio.create_task(coro)
    _bg_tasks.add(t)
    t.add_done_callback(_bg_tasks.discard)
    return t


async def websocket_endpoint(websocket: WebSocket, user_id: int, db: AsyncSession):
    # Load user's chat IDs
    result = await db.execute(
        select(Chat).join(Chat.members).where(User.id == user_id)
    )
    chats = result.scalars().all()
    chat_ids = [c.id for c in chats]

    is_first_connection = await manager.connect(websocket, user_id, chat_ids)

    # Broadcast online status only when this is the user's first device — avoids
    # spurious "online" flaps when they open a second device.
    if is_first_connection:
        for cid in chat_ids:
            await manager.broadcast_to_chat(cid, {
                "type": "user_online",
                "user_id": user_id,
            }, exclude_user=user_id)

    # Снимок «кто сейчас в Доте» — presence летит только при смене состава.
    from app import steam_presence
    try:
        await websocket.send_json({
            "type": "dota_presence",
            "playing": steam_presence.playing_ids(),
        })
    except Exception:
        pass

    # Снимок идущих звонков по чатам юзера. Без него открывший приложение
    # ПОСРЕДИ разговора не узнал бы о нём: call_active летит только на
    # сигналах, а в устоявшемся звонке сигналов нет (медиа ходит P2P).
    for cid in chat_ids:
        parts = manager.active_calls.get(cid)
        if parts:
            try:
                await websocket.send_json({
                    "type": "call_active",
                    "chat_id": cid,
                    "participants": list(parts),
                })
            except Exception:
                break

    try:
        while True:
            data = await websocket.receive_json()
            event = data.get("type")

            # Per-message in-log so we can spot mobile WS going silent during a
            # call (no pings, no signals → socket is wedged on the client side).
            # Skip pings to avoid drowning the log; they're frequent and noisy.
            if event != "ping":
                print(f"[ws][in] user={user_id} event={event}")

            if event == "ping":
                await websocket.send_json({"type": "pong", "t": data.get("t")})

            elif event == "message":
                await handle_message(data, user_id, db)

            elif event == "typing":
                chat_id = data.get("chat_id")
                await manager.broadcast_to_chat(chat_id, {
                    "type": "typing",
                    "user_id": user_id,
                    "chat_id": chat_id,
                }, exclude_user=user_id)

            elif event == "dota_ready":
                # "Играть" pressed on a /dota_call card — record the player in
                # the ephemeral ready-list and fan the fresh list out to the
                # chat so every open card updates live.
                chat_id = data.get("chat_id")
                msg_id = data.get("message_id")
                if chat_id and msg_id:
                    member = await db.execute(
                        select(chat_members).where(
                            chat_members.c.chat_id == chat_id,
                            chat_members.c.user_id == user_id,
                        )
                    )
                    if member.first() is not None:
                        u_res = await db.execute(select(User).where(User.id == user_id))
                        u_row = u_res.scalar_one_or_none()
                        entry = _touch_dota_ready(msg_id)
                        entry["users"][user_id] = u_row.username if u_row else "?"
                        await manager.broadcast_to_chat(chat_id, {
                            "type": "dota_ready_update",
                            "chat_id": chat_id,
                            "message_id": msg_id,
                            "ready": [
                                {"user_id": uid, "username": name}
                                for uid, name in entry["users"].items()
                            ],
                        })

            elif event == "dota_ready_request":
                # A freshly-rendered card asking for the current ready-list —
                # answer only the requesting socket, no broadcast needed.
                msg_id = data.get("message_id")
                chat_id = data.get("chat_id")
                if msg_id:
                    entry = _dota_ready.get(msg_id)
                    await websocket.send_json({
                        "type": "dota_ready_update",
                        "chat_id": chat_id,
                        "message_id": msg_id,
                        "ready": [
                            {"user_id": uid, "username": name}
                            for uid, name in entry["users"].items()
                        ] if entry else [],
                    })

            elif event == "forward_message":
                target_chat_id = data.get("target_chat_id")
                # Карточка/опрос/созыв пересылаются текстом (маркер в середине
                # строки карточкой не рисуется — человек видел бы JSON)
                original_content = humanize(data.get("content", ""), detailed=True) or ""
                original_author = data.get("original_author", "")
                if target_chat_id and original_content:
                    # Verify the sender is actually a member of the target chat —
                    # without this any logged-in user could push messages anywhere.
                    membership = await db.execute(
                        select(Chat).join(Chat.members).where(
                            Chat.id == target_chat_id, User.id == user_id
                        )
                    )
                    target_chat = membership.scalar_one_or_none()
                    if target_chat is None:
                        continue
                    # Channel mode: only creator can post
                    if target_chat.is_group and not target_chat.allow_all_write and target_chat.created_by != user_id:
                        continue
                    sender_result = await db.execute(select(User).where(User.id == user_id))
                    sender = sender_result.scalar_one()
                    fwd_content = f"[Переслано от {original_author}]\n{original_content}"
                    msg = Message(
                        chat_id=target_chat_id,
                        sender_id=user_id,
                        content=fwd_content,
                    )
                    db.add(msg)
                    await db.commit()
                    await db.refresh(msg)
                    await manager.broadcast_to_chat(target_chat_id, {
                        "type": "message",
                        "id": msg.id,
                        "chat_id": target_chat_id,
                        "sender_id": user_id,
                        "sender_username": sender.username,
                        "sender_avatar": sender.avatar_url,
                        "content": fwd_content,
                        "file_url": None,
                        "file_name": None,
                        "is_edited": False,
                        "created_at": msg.created_at.isoformat(),
                        "reply_to_id": None,
                        "reply_to_username": None,
                        "reply_to_content": None,
                    })

            elif event == "reaction":
                msg_id = data.get("message_id")
                emoji = data.get("emoji", "")
                chat_id = data.get("chat_id")
                if msg_id and emoji and chat_id:
                    reaction = Reaction(message_id=msg_id, user_id=user_id, emoji=emoji)
                    db.add(reaction)
                    await db.commit()
                    await manager.broadcast_to_chat(chat_id, {
                        "type": "reaction",
                        "message_id": msg_id,
                        "chat_id": chat_id,
                        "user_id": user_id,
                        "emoji": emoji,
                    })

            elif event == "remove_reaction":
                msg_id = data.get("message_id")
                emoji = data.get("emoji", "")
                chat_id = data.get("chat_id")
                if msg_id and emoji and chat_id:
                    result = await db.execute(
                        select(Reaction).where(
                            Reaction.message_id == msg_id,
                            Reaction.user_id == user_id,
                            Reaction.emoji == emoji,
                        ).limit(1)
                    )
                    r = result.scalar_one_or_none()
                    if r:
                        await db.delete(r)
                        await db.commit()
                        await manager.broadcast_to_chat(chat_id, {
                            "type": "reaction_removed",
                            "message_id": msg_id,
                            "chat_id": chat_id,
                            "user_id": user_id,
                            "emoji": emoji,
                        })

            elif event == "dota_client_presence":
                # Десктоп сам увидел запущенный dota2.exe (или его закрытие).
                # Работает при стим-невидимке; наша невидимка уважается внутри.
                from app import steam_presence as _sp
                await _sp.set_client_presence(user_id, bool(data.get("running")), db)

            elif event == "mark_read":
                chat_id = data.get("chat_id")
                msg_id = data.get("message_id")
                if chat_id and msg_id:
                    await db.execute(
                        read_receipts.delete().where(
                            read_receipts.c.user_id == user_id,
                            read_receipts.c.chat_id == chat_id,
                        )
                    )
                    await db.execute(
                        read_receipts.insert().values(
                            user_id=user_id, chat_id=chat_id, last_read_message_id=msg_id,
                        )
                    )
                    await db.commit()
                    # БЕЗ exclude_user: событие нужно и ДРУГИМ устройствам
                    # читателя — по нему они гасят свой бейдж непрочитанного
                    # (Sidebar на десктопе, useChats на мобилке). exclude_user
                    # вырезает ВСЕ сокеты юзера, а не только приславший, и
                    # кросс-девайс прочитанность из-за этого не работала.
                    await manager.broadcast_to_chat(chat_id, {
                        "type": "message_read",
                        "chat_id": chat_id,
                        "user_id": user_id,
                        "last_read_message_id": msg_id,
                    })
                    # Сквозное гашение уведомлений (03.10): PWA/айфону с
                    # закрытой страницей — тихий Web Push «прочитано», если
                    # туда недавно уходил пуш о сообщении (см. push.py).
                    try:
                        from app.push import send_read_sync
                        await send_read_sync(db, user_id, chat_id)
                    except Exception as e:
                        print(f"[push][read-sync] {type(e).__name__}: {e}")

            elif event == "video_status":
                chat_id = data.get("chat_id")
                await manager.broadcast_to_chat(chat_id, {
                    "type": "video_status",
                    "user_id": user_id,
                    "chat_id": chat_id,
                    "video_off": data.get("video_off", False),
                }, exclude_user=user_id)

            elif event == "screen_share_status":
                chat_id = data.get("chat_id")
                await manager.broadcast_to_chat(chat_id, {
                    "type": "screen_share_status",
                    "user_id": user_id,
                    "chat_id": chat_id,
                    "sharing": data.get("sharing", False),
                }, exclude_user=user_id)

            elif event == "mute_status":
                chat_id = data.get("chat_id")
                await manager.broadcast_to_chat(chat_id, {
                    "type": "mute_status",
                    "user_id": user_id,
                    "chat_id": chat_id,
                    "muted": data.get("muted", False),
                }, exclude_user=user_id)

            elif event == "edit_message":
                await handle_edit_message(data, user_id, db)

            elif event == "delete_message":
                await handle_delete_message(data, user_id, db)

            elif event == "poker_action":
                await handle_poker_action(data, user_id, db)

            elif event == "poker_request_state":
                from app.poker_game import game_store, public_view
                table_id = data.get("table_id")
                g = game_store.get(table_id) if table_id else None
                if g and user_id in g.players:
                    await manager.send_to_user(user_id, {
                        "type": "poker_game_state",
                        "table_id": table_id,
                        "state": public_view(g, user_id),
                    })

            elif event == "call_signal":
                target_id = data.get("target_user_id")
                chat_id = data.get("chat_id")
                if target_id and chat_id:
                    # Verify target is a member of the chat.
                    # chat_users is an in-memory cache populated at connect-time
                    # and on join/add_member. It can drift in corner cases —
                    # rapid mobile reconnects, partial multi-device disconnect,
                    # a member added while their other socket holds an older
                    # chat_ids snapshot. When the cache says "not subscribed",
                    # consult the DB before giving up — if they really are a
                    # member, repair the cache and pass the signal through.
                    if target_id not in manager.chat_users.get(chat_id, set()):
                        membership = await db.execute(
                            select(chat_members.c.user_id).where(
                                chat_members.c.chat_id == chat_id,
                                chat_members.c.user_id == target_id,
                            ).limit(1)
                        )
                        if not membership.first():
                            print(f"[ws][call_signal] dropped: target={target_id} NOT a member of chat={chat_id} (sender={user_id})")
                            continue
                        # Cache was stale — heal it. send_to_user is a no-op if
                        # the target has no active sockets, which is fine.
                        manager.chat_users[chat_id].add(target_id)
                        print(f"[ws][call_signal] healed stale chat_users for target={target_id} chat={chat_id}")
                    # Check DM call limit (max 2 participants)
                    chat_result = await db.execute(
                        select(Chat).where(Chat.id == chat_id)
                    )
                    chat_obj = chat_result.scalar_one_or_none()
                    if chat_obj and not chat_obj.is_group:
                        active = manager.active_calls.get(chat_id, set())
                        if len(active) >= 2 and user_id not in active:
                            continue  # DM call full, reject
                    # Запоминаем и СОКЕТ: по нему звонок переживает смерть
                    # одного устройства (см. manager.call_sockets).
                    is_new_to_call = manager.join_call(chat_id, user_id, websocket)
                    # Track call meta for history
                    just_created_meta = chat_id not in manager.call_meta
                    if just_created_meta:
                        import time as _t
                        manager.call_meta[chat_id] = {
                            "started_at": _t.time(),
                            "initiator": user_id,
                            "all_participants": {user_id},
                            "answered": False,
                        }
                        # First signal of the call — wake the callee(s) with a
                        # high-priority push so a backgrounded/killed app rings.
                        # Wrapped: push is best-effort, must never bring down
                        # the call_signal handler (would close the WS socket).
                        try:
                            from app.push import send_push
                            from sqlalchemy.orm import selectinload
                            chat_res = await db.execute(
                                select(Chat).options(selectinload(Chat.members)).where(Chat.id == chat_id)
                            )
                            chat_full = chat_res.scalar_one_or_none()
                            if chat_full:
                                caller_res = await db.execute(select(User).where(User.id == user_id))
                                caller = caller_res.scalar_one_or_none()
                                caller_name = caller.username if caller else "Кто-то"
                                recipients = [m.id for m in chat_full.members if m.id != user_id]
                                # For DM, give the mobile deeplink enough info
                                # to land on the right Chat screen with userId
                                # set (otherwise mobile treats it as a group).
                                # Собеседник ПОЛУЧАТЕЛЯ пуша = звонящий (раньше
                                # слали «не звонящего» — самого получателя).
                                peer_user_id = None if chat_full.is_group else user_id
                                await send_push(
                                    db,
                                    recipients,
                                    title="Входящий звонок",
                                    body=f"{caller_name} звонит" + (f" в {chat_full.name}" if chat_full.is_group and chat_full.name else ""),
                                    data={
                                        "type": "call",
                                        "chat_id": chat_id,
                                        "from_user_id": user_id,
                                        "is_group": chat_full.is_group,
                                        "peer_user_id": peer_user_id,
                                        # У ЛС имени нет — деп-линк открывал чат «Чат»
                                        "chat_name": chat_full.name or caller_name,
                                        "notification_tag": f"call-{chat_id}",
                                    },
                                    channel_id="calls",
                                    priority="high",
                                )
                        except Exception as _push_err:
                            print(f"[push][call] failed: {type(_push_err).__name__}: {_push_err}")
                    meta = manager.call_meta[chat_id]
                    meta["all_participants"].add(user_id)
                    if is_new_to_call and user_id != meta["initiator"]:
                        meta["answered"] = True
                    if is_new_to_call:
                        # Этот юзер теперь В звонке на каком-то устройстве —
                        # его ОСТАЛЬНЫЕ устройства должны перестать звонить и
                        # игнорировать дальнейший трафик этого звонка (иначе
                        # у них до конца разговора висит «входящий»).
                        await manager.send_to_user(user_id, {
                            "type": "call_taken",
                            "chat_id": chat_id,
                        })
                    # If this was the very first signal of the call, schedule a 60-sec
                    # "missed" timeout — finalises the call as missed if nobody picks up.
                    # Таймер привязан к ЗАПИСИ ЭТОГО звонка — см. _missed_call_timeout.
                    if just_created_meta:
                        _spawn(_missed_call_timeout(chat_id, manager.call_meta[chat_id]))
                    # call_active — только когда СОСТАВ изменился (не на каждый
                    # ICE-кандидат: это десятки рассылок за первые секунды
                    # звонка и лишние ререндеры у всех участников чата).
                    # Изменения состава: первый сигнал юзера, join, выходы,
                    # снапшот при коннекте — все покрыты.
                    if is_new_to_call or just_created_meta:
                        await manager.broadcast_to_chat(chat_id, {
                            "type": "call_active",
                            "chat_id": chat_id,
                            "participants": list(manager.active_calls[chat_id]),
                        })
                    # Surface what kind of signal we're forwarding + whether
                    # the target actually has any active sockets — invaluable
                    # for debugging "ICE stuck on checking" reports.
                    sig = data.get("signal") or {}
                    sig_kind = sig.get("type") if isinstance(sig, dict) else "?"
                    target_sockets = len(manager.active.get(target_id, set()))
                    print(f"[ws][call_signal] forward from={user_id} target={target_id} (sockets={target_sockets}) chat={chat_id} sig={sig_kind}")
                    await manager.send_to_user(target_id, {
                        "type": "call_signal",
                        "from_user_id": user_id,
                        "chat_id": chat_id,
                        "signal": data.get("signal"),
                        "purpose": data.get("purpose", "webcam"),
                        "role": data.get("role"),
                    })

            elif event == "call_join":
                # Присоединение к УЖЕ идущему звонку: плашка «в созвоне» или
                # кнопка звонка при живом созвоне (в т.ч. после 20с тишины
                # входящего). Сервер лишь регистрирует участника и рассылает
                # call_active — mesh дособирают клиенты обычным tie-break'ом
                # (меньший id офферит), глейр исключён.
                chat_id = data.get("chat_id")
                if chat_id is None or chat_id not in manager.active_calls:
                    if chat_id is not None:
                        # Звонок уже мёртв: адресный пустой call_active гасит
                        # плашку у нажавшего; его подвисший «пустой» звонок
                        # добьёт клиентский сторожок.
                        await manager.send_to_user(user_id, {
                            "type": "call_active", "chat_id": chat_id, "participants": [],
                        })
                    continue
                member_res = await db.execute(
                    select(Chat.id).join(Chat.members).where(Chat.id == chat_id, User.id == user_id)
                )
                if member_res.first() is None:
                    continue
                chat_result = await db.execute(select(Chat).where(Chat.id == chat_id))
                chat_obj = chat_result.scalar_one_or_none()
                # ПЕРЕЧИТЫВАЕМ состояние после db-await'ов: за это время звонок
                # мог кончиться (гонка «войти» с последним отбоем).
                active = manager.active_calls.get(chat_id)
                if not active:
                    await manager.send_to_user(user_id, {
                        "type": "call_active", "chat_id": chat_id, "participants": [],
                    })
                    continue
                if user_id in active:
                    # Уже в этом звонке (другое устройство) — второй вход тем
                    # же user_id ломает mesh, соединения ключуются по юзеру.
                    continue
                if chat_obj and not chat_obj.is_group and len(active) >= 2:
                    continue  # ЛС-звонок полон
                manager.join_call(chat_id, user_id, websocket)
                meta = manager.call_meta.get(chat_id)
                if meta is None:
                    import time as _t
                    manager.call_meta[chat_id] = meta = {
                        "started_at": _t.time(),
                        "initiator": user_id,
                        "all_participants": set(),
                        "answered": False,
                    }
                meta["all_participants"].add(user_id)
                if user_id != meta["initiator"]:
                    # Вход инициатора со второго устройства «ответом» не
                    # считается — иначе неотвеченный звонок ложится в историю
                    # как «completed» и 60с-таймаут обезврежен.
                    meta["answered"] = True
                await manager.send_to_user(user_id, {
                    "type": "call_taken",
                    "chat_id": chat_id,
                })
                await manager.broadcast_to_chat(chat_id, {
                    "type": "call_active",
                    "chat_id": chat_id,
                    "participants": list(active),
                })

            elif event == "call_end":
                chat_id = data.get("chat_id")
                declined = bool(data.get("declined"))
                manager.leave_call(chat_id, user_id)
                if chat_id not in manager.active_calls:
                    # Last person left → finalise the call and persist a history record
                    await _persist_call_record(chat_id, db, ended_by=user_id, declined=declined)
                await manager.broadcast_to_chat(chat_id, {
                    "type": "call_end",
                    "from_user_id": user_id,
                    "chat_id": chat_id,
                }, exclude_user=user_id)
                # exclude_user выше отсекает ВСЕ сокеты завершившего — а его
                # другим устройствам событие тоже нужно (отклонил звонок на
                # одном — входящий должен погаснуть везде). Шлём адресно; своё
                # же эхо устройство-отправитель игнорирует (оно уже вне звонка).
                await manager.send_to_user(user_id, {
                    "type": "call_end",
                    "from_user_id": user_id,
                    "chat_id": chat_id,
                })
                # Актуальный состав созвона для плашки «в созвоне» (пустой
                # список = звонок кончился, плашка гаснет).
                await manager.broadcast_to_chat(chat_id, {
                    "type": "call_active",
                    "chat_id": chat_id,
                    "participants": list(manager.active_calls.get(chat_id, set())),
                })

    except WebSocketDisconnect:
        # Update last_seen
        sender_result = await db.execute(select(User).where(User.id == user_id))
        user_obj = sender_result.scalar_one_or_none()
        if user_obj:
            user_obj.last_seen = datetime.now(timezone.utc)
            await db.commit()

        # Only this socket goes away; the user may still be connected from
        # another device. fully_offline is True only when no sockets remain.
        fully_offline = manager.disconnect(user_id, chat_ids, websocket)

        # Звонки чистим ПО СОКЕТУ, а не по «юзер ушёл совсем»: отвалившийся
        # телефон обязан выйти из звонка, даже когда тот же юзер сидит с
        # компа. Иначе он висел в составе до конца звонка — на компе вечное
        # «вы в звонке с другого устройства», и входящие по этому чату там
        # молчали (подавление «я уже в этом звонке» смотрит в тот же состав).
        left_call_chats = manager.drop_call_socket(user_id, websocket)
        if fully_offline:
            # Подстраховка для звонков без известного сокета (старые записи).
            left_call_chats += [
                cid for cid, users in manager.active_calls.items()
                if user_id in users and cid not in left_call_chats
            ]
        for cid in dict.fromkeys(left_call_chats):
            manager.leave_call(cid, user_id)
            if cid not in manager.active_calls:
                await _persist_call_record(cid, db, ended_by=user_id, declined=False)
            await manager.broadcast_to_chat(cid, {
                "type": "call_end",
                "from_user_id": user_id,
                "chat_id": cid,
            }, exclude_user=user_id)
            # exclude_user выше режет ВСЕ сокеты юзера — а другим его
            # устройствам знать об отвале тоже нужно (гасят входящий/плашку).
            await manager.send_to_user(user_id, {
                "type": "call_end",
                "from_user_id": user_id,
                "chat_id": cid,
            })
            await manager.broadcast_to_chat(cid, {
                "type": "call_active",
                "chat_id": cid,
                "participants": list(manager.active_calls.get(cid, set())),
            })

        if fully_offline:
            # Broadcast offline status
            last_seen_iso = user_obj.last_seen.isoformat() if user_obj and user_obj.last_seen else None
            for cid in chat_ids:
                await manager.broadcast_to_chat(cid, {
                    "type": "user_offline",
                    "user_id": user_id,
                    "last_seen": last_seen_iso,
                })


def count_grammar_errors(text: str) -> int:
    """Simple Russian grammar error counter - dictionary-based."""
    import re
    if not text:
        return 0
    errors = 0
    lower = text.lower()
    # Common misspellings
    patterns = [
        r'\bчто\s?бы\b(?!\s+(?:было|было|будет|стало))',  # чтобы vs что бы
        r'\bтоже\s+(?:самое|самая)\b',  # то же самое
        r'\bпо(?:чему|тому)\s+что\b',  # false positive check
        r'жы|шы|чя|щя|чю|щю',  # жи-ши правило
        r'\bне\s?знаю\b',  # just count usage
    ]
    # Count stupid patterns
    stupid = [
        r'\bща\b', r'\bщас\b', r'\bчо\b', r'\bчё\b', r'\bтя\b',
        r'\bпоч\b', r'\bспс\b', r'\bнзч\b', r'\bкстат\b',
    ]
    for p in patterns[:4]:
        errors += len(re.findall(p, lower))
    for p in stupid:
        errors += len(re.findall(p, lower))
    return errors


async def handle_message(data: dict, sender_id: int, db: AsyncSession):
    chat_id = data.get("chat_id")
    content = data.get("content", "").strip()
    reply_to_id = data.get("reply_to_id")
    temp_id = data.get("_temp_id")  # client-supplied correlation id, echoed back

    if not chat_id or not content:
        return

    # Карточки компендиума создаёт только поллер. Руками набитый /quest_card
    # отрисовался бы как настоящая ачивка — фейковые достижения режем на входе.
    if content.startswith("/quest_card") or re.match(r"^/poll \d+$", content):
        # /poll — носитель опроса, создаётся ТОЛЬКО сервером (polls.py);
        # рукописный маркер с СУЩЕСТВУЮЩИМ опросом этого чата рисовал бы
        # вторую живую карточку от чужого имени (грабля №6, 4-е место)
        return

    from sqlalchemy.orm import selectinload
    result = await db.execute(
        select(Chat).options(selectinload(Chat.members)).join(Chat.members).where(Chat.id == chat_id, User.id == sender_id)
    )
    chat = result.scalar_one_or_none()
    if not chat:
        return

    # Channel mode: only the creator can post in a group whose allow_all_write is off.
    if chat.is_group and not chat.allow_all_write and chat.created_by != sender_id:
        return

    sender_result = await db.execute(select(User).where(User.id == sender_id))
    sender = sender_result.scalar_one()

    # Build reply info
    reply_to_username = None
    reply_to_content = None
    reply_to_sender_id = None
    if reply_to_id:
        reply_result = await db.execute(
            select(Message, User).join(User, Message.sender_id == User.id).where(Message.id == reply_to_id)
        )
        row = reply_result.first()
        if row:
            reply_msg, reply_user = row
            reply_to_username = reply_user.username
            reply_to_content = humanize(reply_msg.content)
            reply_to_sender_id = reply_user.id

    # Упоминания: `@ник` участников, `@все`, ответ на чужое сообщение
    mention_ids = extract_mentions(content, [(m.id, m.username) for m in chat.members], sender_id, reply_to_sender_id)

    msg = Message(
        chat_id=chat_id,
        sender_id=sender_id,
        content=content,
        reply_to_id=reply_to_id,
        mention_ids=mention_ids or None,
    )
    db.add(msg)

    # Count grammar errors
    errors = count_grammar_errors(content)
    if errors > 0:
        sender.grammar_errors = (sender.grammar_errors or 0) + errors

    await db.commit()
    await db.refresh(msg)

    payload = {
        "type": "message",
        "id": msg.id,
        "chat_id": chat_id,
        "sender_id": sender_id,
        "sender_username": sender.username,
        "sender_avatar": sender.avatar_url,
        "content": content,
        "file_url": None,
        "file_name": None,
        "is_edited": False,
        "created_at": msg.created_at.isoformat(),
        "reply_to_id": reply_to_id,
        "reply_to_username": reply_to_username,
        "reply_to_content": reply_to_content,
        "mentions": mention_ids,
        "_temp_id": temp_id,
    }
    await manager.broadcast_to_chat(chat_id, payload)

    # Бот с нейросетью (app/ai.py): ЛС с ботом или /ai в группе — ответ
    # отдельной задачей, WS-цикл не ждёт
    try:
        from app import ai as _ai
        _ai.on_user_message(chat_id, msg.id, sender_id, content, reply_to_id)
    except Exception as _ai_err:
        print(f"[ai] hook failed: {type(_ai_err).__name__}: {_ai_err}")
    # Push notification to every chat member except the sender. Cuts long
    # messages so the OS doesn't render an awkward ellipsis halfway.
    # Wrapped: push is best-effort, must never break message sending.
    try:
        from app.push import send_push, should_throttle_message_push
        from sqlalchemy.orm import selectinload
        chat_with_members = await db.execute(
            select(Chat).options(selectinload(Chat.members)).where(Chat.id == chat_id)
        )
        chat_full = chat_with_members.scalar_one_or_none()
        if chat_full:
            # Anti-spam: if we already pushed for this chat within the last
            # PUSH_THROTTLE_SEC seconds, skip — the user already has a
            # notification card in the shade and will see new messages when
            # they open the chat. Prevents the "ding ding ding" experience
            # when someone fires 20 messages in a row.
            # Упомянутым — пуш ВСЕГДА (мимо троттлинга 15с/чат и мимо мьюта на
            # клиенте: data.mention=True), остальным — как раньше
            throttled = should_throttle_message_push(chat_id)
            mentioned = [uid for uid in mention_ids if uid != sender_id]
            if mentioned:
                body_text = (content[:140] + "…") if len(content) > 140 else content
                peer_user_id = None if chat_full.is_group else sender_id
                await send_push(
                    db,
                    mentioned,
                    title=f"@ {sender.username}" + (f" · {chat_full.name}" if chat_full.is_group and chat_full.name else ""),
                    body=body_text,
                    data={
                        "type": "message",
                        "chat_id": chat_id,
                        "message_id": msg.id,
                        "is_group": chat_full.is_group,
                        "peer_user_id": peer_user_id,
                        "chat_name": chat_full.name or sender.username,
                        "notification_tag": f"chat-{chat_id}",
                        "mention": True,
                    },
                    channel_id="messages",
                )
            if throttled:
                pass
            else:
                recipients = [m.id for m in chat_full.members if m.id != sender_id and m.id not in mentioned]
                body_text = (content[:140] + "…") if len(content) > 140 else content
                title = chat_full.name if chat_full.is_group else sender.username
                sub_body = f"{sender.username}: {body_text}" if chat_full.is_group else body_text
                # Compute peer for DM so the mobile deeplink can open the Chat
                # screen with the right userId (otherwise mobile thinks it's a
                # group). For groups peer_user_id stays None. Собеседник
                # ПОЛУЧАТЕЛЯ пуша = отправитель: раньше брали «не отправителя»,
                # и получателю прилетал его же id — шапка чата из пуша тянула
                # свою аватарку, а звонок из неё шёл бы себе.
                peer_user_id = None if chat_full.is_group else sender_id
                await send_push(
                    db,
                    recipients,
                    title=title,
                    body=sub_body,
                    data={
                        "type": "message",
                        "chat_id": chat_id,
                        "message_id": msg.id,
                        "is_group": chat_full.is_group,
                        "peer_user_id": peer_user_id,
                        # У ЛС имени нет (chat.name=NULL) — тап по пушу открывал
                        # чат с заголовком «Чат»; для ЛС имя = отправитель
                        "chat_name": chat_full.name or sender.username,
                        # Stable identifier so the mobile side can collapse
                        # all notifications from the same chat into one.
                        "notification_tag": f"chat-{chat_id}",
                    },
                    channel_id="messages",
                )
    except Exception as _push_err:
        print(f"[push][message] failed: {type(_push_err).__name__}: {_push_err}")


async def handle_edit_message(data: dict, user_id: int, db: AsyncSession):
    msg_id = data.get("message_id")
    new_content = data.get("content", "").strip()
    if not msg_id or not new_content:
        return

    # Тот же щит, что и на новых сообщениях: карточку компендиума нельзя
    # получить и через «отправил безобидное — отредактировал в /quest_card».
    if new_content.startswith("/quest_card") or re.match(r"^/poll \d+$", new_content):
        return

    result = await db.execute(select(Message).where(Message.id == msg_id, Message.sender_id == user_id))
    msg = result.scalar_one_or_none()
    if not msg:
        return

    msg.content = new_content
    msg.is_edited = True
    # Упоминания пересчитываем по новому тексту (ответ-упоминание остаётся)
    try:
        from sqlalchemy.orm import selectinload
        chat_m = (await db.execute(select(Chat).options(selectinload(Chat.members)).where(Chat.id == msg.chat_id))).scalar_one_or_none()
        reply_sender = None
        if msg.reply_to_id:
            reply_sender = (await db.execute(select(Message.sender_id).where(Message.id == msg.reply_to_id))).scalar_one_or_none()
        if chat_m:
            msg.mention_ids = extract_mentions(new_content, [(m.id, m.username) for m in chat_m.members], user_id, reply_sender) or None
    except Exception as _m_err:
        print(f"[mentions][edit] failed: {type(_m_err).__name__}: {_m_err}")
    await db.commit()

    await manager.broadcast_to_chat(msg.chat_id, {
        "type": "message_edited",
        "message_id": msg_id,
        "chat_id": msg.chat_id,
        "content": new_content,
        "mentions": list(msg.mention_ids or []),
    })


async def handle_delete_message(data: dict, user_id: int, db: AsyncSession):
    msg_id = data.get("message_id")
    if not msg_id:
        return

    result = await db.execute(select(Message).where(Message.id == msg_id, Message.sender_id == user_id))
    msg = result.scalar_one_or_none()
    if not msg:
        return

    chat_id = msg.chat_id
    # Закреплённое? Каскад БД снесёт пин, но клиентам нужен свежий список —
    # иначе плашка показывает удалённое до перезахода в чат
    from app.models import PinnedMessage
    was_pinned = (await db.execute(
        select(PinnedMessage.id).where(
            PinnedMessage.chat_id == chat_id, PinnedMessage.message_id == msg_id
        ).limit(1)
    )).first() is not None
    await db.delete(msg)
    await db.commit()

    # ondelete="SET NULL" may have NULLed read_receipts rows that pointed to
    # the deleted message. Update them to the current last message in the chat
    # so the user doesn't appear to have read nothing.
    new_last_result = await db.execute(
        select(func.max(Message.id)).where(Message.chat_id == chat_id)
    )
    new_last_id = new_last_result.scalar()
    await db.execute(
        update(read_receipts)
        .where(read_receipts.c.chat_id == chat_id, read_receipts.c.last_read_message_id == None)
        .values(last_read_message_id=new_last_id)
    )
    await db.commit()

    await manager.broadcast_to_chat(chat_id, {
        "type": "message_deleted",
        "message_id": msg_id,
        "chat_id": chat_id,
    })

    if was_pinned:
        try:
            from app.api.polls import _broadcast_pins
            await _broadcast_pins(db, chat_id)
        except Exception as e:
            print(f"[pins] broadcast after delete failed: {type(e).__name__}: {e}")


async def handle_poker_action(data: dict, user_id: int, db: AsyncSession):
    """Apply a poker action and broadcast updated state to all seated players."""
    from app.poker_game import game_store, apply_action, ActionError, start_hand, public_view
    from app.models import PokerTable, PokerSeat
    from sqlalchemy.orm import selectinload

    table_id = data.get("table_id")
    action = data.get("action")
    amount = int(data.get("amount") or 0)
    if not table_id or not action:
        return
    g = game_store.get(table_id)
    if not g:
        await manager.send_to_user(user_id, {
            "type": "poker_error",
            "table_id": table_id,
            "message": "Игра не запущена",
        })
        return
    try:
        result = apply_action(g, user_id, action, amount)
    except ActionError as e:
        await manager.send_to_user(user_id, {
            "type": "poker_error",
            "table_id": table_id,
            "message": str(e),
        })
        return

    await broadcast_and_continue(table_id, g, db=db)


async def broadcast_and_continue(table_id: int, g, db=None) -> None:
    """Хвост любого изменения игры: разослать состояние всем сидящим и
    довести раздачу — фаст-форвард при всеобщем all-in, конец раздачи →
    стеки / следующая раздача / финал. Общий для действия игрока
    (handle_poker_action) и «встать» посреди турнира (API leave_table)."""
    from app.poker_game import game_store, public_view, needs_fast_forward, deal_next_street_or_finish

    # Broadcast new individualised game state to all seated players
    for uid in list(g.players.keys()):
        await manager.send_to_user(uid, {
            "type": "poker_game_state",
            "table_id": table_id,
            "state": public_view(g, uid),
        })

    # Fast-forward: if everyone still in the hand is all-in, deal remaining streets
    # one at a time with a short pause between them so the UI shows cards appearing.
    # Один таймер на раздачу: «встать» во время фаст-форварда не должно
    # запускать второй (двойная сдача улиц).
    if needs_fast_forward(g) and not g.fast_forwarding:
        g.fast_forwarding = True

        async def _ff():
            try:
                # Small initial pause before the first reveal so the last action stays on screen
                await asyncio.sleep(0.7)
                while True:
                    live = game_store.get(table_id)
                    if live is not g or g.finished:
                        return
                    if g.hand is None or g.hand.street == "done":
                        # Раздачу закончили без нас (последний соперник встал
                        # из-за стола) — довести её всё равно надо; финализация
                        # идемпотентна по номеру раздачи.
                        if g.hand is not None:
                            await _finish_hand_and_maybe_next(table_id, g)
                        return
                    deal_next_street_or_finish(g)
                    for uid in list(g.players.keys()):
                        await manager.send_to_user(uid, {
                            "type": "poker_game_state",
                            "table_id": table_id,
                            "state": public_view(g, uid),
                        })
                    if g.hand and g.hand.street == "done":
                        # Hand-end path below in the regular flow handles stacks/next hand,
                        # but we're inside a background task so we need to do it ourselves.
                        await _finish_hand_and_maybe_next(table_id, g)
                        return
                    await asyncio.sleep(0.85)
            except Exception as exc:
                print(f"[poker] fast-forward task failed: {exc}")
            finally:
                g.fast_forwarding = False
        _spawn(_ff())
        return  # don't run the normal "hand ended" branch — _ff() will do it

    # Hand ended via the normal action flow (someone folded, or final showdown).
    if g.hand and g.hand.street == "done":
        await _finish_hand_and_maybe_next(table_id, g, db=db)


async def _finish_hand_and_maybe_next(table_id: int, g, db=None):
    """Persist stacks, end tournament if only one player has chips left, otherwise
    schedule the next hand. Safe to call from a background task (opens its own
    DB session if `db` is not provided)."""
    from app.database import AsyncSessionLocal
    from app.poker_game import start_hand, game_store, public_view
    from sqlalchemy import select as _select
    from app.models import PokerSeat as _PokerSeat, PokerTable as _PokerTable

    # Стол закрыли/снесли, пока доигрывалась раздача (кнопка «Закрыть»,
    # автозакрытие, «сыграть ещё») — эта игра уже никому не принадлежит
    if game_store.get(table_id) is not g:
        return
    # Каждую раздачу доводим ровно один раз: сюда приходят и обычный поток
    # действий, и фаст-форвард, и «встать» из-за стола — второй проход
    # ставил бы второй таймер следующей раздачи (двойная сдача).
    if g.hand is None or g.hand.hand_no == g.finalized_hand_no:
        return
    g.finalized_hand_no = g.hand.hand_no
    own_session = db is None
    if own_session:
        db = AsyncSessionLocal()
    try:
        rows = await db.execute(_select(_PokerSeat).where(_PokerSeat.table_id == table_id))
        seats = rows.scalars().all()
        for seat in seats:
            p = g.players.get(seat.user_id)
            if p:
                seat.stack = p.stack
                if p.stack <= 0:
                    seat.is_active = False
        await db.commit()

        alive = [p for p in g.players.values() if p.stack > 0]
        if len(alive) <= 1:
            # Режим «за газ»: фишки остались у одного, но вылетевшие ещё
            # вправе докупиться — даём им паузу, турнир не закрываем. Иначе
            # в игре на двоих докупка была бы невозможна в принципе.
            from app.poker_game import reentry_candidates
            if reentry_candidates(g):
                if g.reentry_open_until is None:
                    g.reentry_open_until = time.time() + REENTRY_GRACE_SECONDS
                    _spawn(_grace_watch(table_id, g))
                await _broadcast_state(table_id, g)
                return
            await _finish_tournament(table_id, g, db)
            return
        g.reentry_open_until = None

        # Schedule the next hand after a short pause. The pause is longer at showdown
        # (5s — players want to see who had what) and shorter on uncalled wins (3s).
        wait = 5.0 if (g.last_summary and g.last_summary.get("reason") == "showdown") else 3.0
        async def _next():
            try:
                await asyncio.sleep(wait)
                live = game_store.get(table_id)
                if live is not g or g.finished:
                    return
                start_hand(g)
                for uid in list(g.players.keys()):
                    await manager.send_to_user(uid, {
                        "type": "poker_game_state",
                        "table_id": table_id,
                        "state": public_view(g, uid),
                    })
                if g.finished:
                    # Между раздачами кто-то встал из-за стола (стек сгорел),
                    # и start_hand объявил финал сам — выплата и статус стола
                    # всё равно наши.
                    await _finish_tournament(table_id, g)
            except Exception as exc:
                print(f"[poker] next-hand task failed: {exc}")
        _spawn(_next())
    finally:
        if own_session:
            await db.close()


# Сколько ждём докупку, когда фишки остались у одного (режим «за газ»).
REENTRY_GRACE_SECONDS = 30


async def _broadcast_state(table_id: int, g) -> None:
    from app.poker_game import public_view
    for uid in list(g.players.keys()):
        await manager.send_to_user(uid, {
            "type": "poker_game_state",
            "table_id": table_id,
            "state": public_view(g, uid),
        })


async def post_chat_text(db: AsyncSession, chat_id: int, sender: User, text: str) -> None:
    """Обычное текстовое сообщение от имени юзера + бродкаст (как /call_record)."""
    msg = Message(chat_id=chat_id, sender_id=sender.id, content=text)
    db.add(msg)
    await db.commit()
    await db.refresh(msg)
    await manager.broadcast_to_chat(chat_id, {
        "type": "message",
        "id": msg.id,
        "chat_id": chat_id,
        "sender_id": sender.id,
        "sender_username": sender.username,
        "sender_avatar": sender.avatar_url,
        "content": text,
        "file_url": None,
        "file_name": None,
        "is_edited": False,
        "created_at": msg.created_at.isoformat(),
        "reply_to_id": None,
        "reply_to_username": None,
        "reply_to_content": None,
        "_temp_id": None,
    })


async def _finish_tournament(table_id: int, g, db=None) -> None:
    """Закрыть турнир: победитель, статус стола; в режиме «за газ» — котёл
    победителю (в профиль ТЕКУЩЕГО сезона, как выплаты ставок) + строка в
    чат + profile_updated, чтобы ⛽ у ника обновился сразу."""
    from app.database import AsyncSessionLocal
    from app.models import PokerTable as _PokerTable
    from app.poker_game import game_store
    from sqlalchemy.orm import selectinload
    own = db is None
    if own:
        db = AsyncSessionLocal()
    try:
        alive = [p for p in g.players.values() if p.stack > 0]
        g.finished = True
        g.reentry_open_until = None
        g.winner_user_id = alive[0].user_id if len(alive) == 1 else None
        # FOR UPDATE, как в api/poker: параллельное «Закрыть стол» либо
        # дождётся нашего коммита и увидит finished (ничего не возвращая
        # поверх котла), либо успело раньше — тогда стола уже нет и котёл
        # платить нельзя: всем уже вернули gas_paid.
        t = (await db.execute(
            select(_PokerTable).options(selectinload(_PokerTable.seats))
            .where(_PokerTable.id == table_id).with_for_update()
        )).scalar_one_or_none()
        if t is None or game_store.get(table_id) is not g:
            await db.rollback()
            await _broadcast_state(table_id, g)
            return
        t.status = "finished"
        t.finished_at = datetime.now(timezone.utc)
        t.gas_pot = g.gas_pot
        from app.compendium.bets import _credit
        from app.compendium.engine import current_season
        if g.mode == "gas":
            # Место, которого нет в игре (сел в лобби в самый момент старта):
            # его энтри в котёл не попал — назад, а не в никуда
            for s in t.seats:
                if s.user_id not in g.players and s.gas_paid > 0:
                    await _credit(db, s.user_id, current_season(), s.gas_paid)
                    s.gas_paid = 0
        payout = g.mode == "gas" and g.gas_pot > 0 and g.winner_user_id is not None
        if payout:
            await _credit(db, g.winner_user_id, current_season(), g.gas_pot)
        await db.commit()
        # Клиенты гейтят «Сыграть ещё» (и прячут «Закрыть») по status стола —
        # без этого бродкаста у всех он оставался бы «playing»
        try:
            from app.api.poker import _broadcast_table
            await _broadcast_table(db, t, "poker_table_updated")
        except Exception as exc:
            print(f"[poker] finished-table broadcast failed: {exc}")
        if payout:
            winner = (await db.execute(select(User).where(User.id == g.winner_user_id))).scalar_one_or_none()
            if winner:
                try:
                    await post_chat_text(
                        db, g.chat_id, winner,
                        f"🏆 Покер, стол #{table_id}: {winner.username} забирает котёл {g.gas_pot} ⛽",
                    )
                    from app.api.users import _broadcast_profile
                    await _broadcast_profile(db, winner)
                except Exception as exc:
                    print(f"[poker] payout announce failed: {exc}")
        await _broadcast_state(table_id, g)
    finally:
        if own:
            await db.close()


async def _grace_watch(table_id: int, g) -> None:
    """Дождаться дедлайна паузы докупки: если снова ≥2 с фишками —
    следующая раздача, иначе турнир окончен. Досрочно игру возобновляет
    resume_after_reentry (дедлайн обнуляется — мы выходим)."""
    from app.poker_game import game_store, start_hand
    try:
        while True:
            deadline = g.reentry_open_until
            if deadline is None:
                return
            await asyncio.sleep(max(0.2, deadline - time.time()))
            if game_store.get(table_id) is not g or g.finished or g.reentry_open_until is None:
                return
            if time.time() < g.reentry_open_until:
                continue
            alive = [p for p in g.players.values() if p.stack > 0]
            if len(alive) >= 2:
                g.reentry_open_until = None
                start_hand(g)
                await _broadcast_state(table_id, g)
            else:
                await _finish_tournament(table_id, g)
            return
    except Exception as exc:
        print(f"[poker] grace watch failed: {exc}")


async def resume_after_reentry(table_id: int, g) -> None:
    """После докупки (API): если шла пауза и фишки снова у двоих —
    продолжаем сразу, не дожидаясь дедлайна. Иначе игрок просто зайдёт со
    следующей раздачи (start_hand сдаёт всем, у кого stack > 0)."""
    from app.poker_game import start_hand
    alive = [p for p in g.players.values() if p.stack > 0]
    if (g.reentry_open_until is not None and len(alive) >= 2 and not g.finished
            and (g.hand is None or g.hand.street == "done")):
        g.reentry_open_until = None
        start_hand(g)
    await _broadcast_state(table_id, g)


# Сколько ждать ответа на звонок, прежде чем закрыть его как пропущенный.
MISSED_CALL_SECONDS = 60


async def _missed_call_timeout(chat_id: int, meta: dict) -> None:
    """60с никто не взял → закрыть звонок как пропущенный.

    `meta` — запись ТОГО звонка, под который ставился таймер. Сверяем по
    identity, а не просто «в чате есть звонок»: за минуту первый звонок мог
    кончиться, а в том же чате начаться СЛЕДУЮЩИЙ, ещё не отвеченный — и
    старый таймер закрывал его через пару секунд после начала, с карточкой
    «пропущенный» в чат (баг-репорт хозяина 02.10: таймеры двух его звонков
    по очереди прибили два встречных звонка друга). Сессия БД — своя: `db`
    хендлера за 60с закрывается."""
    await asyncio.sleep(MISSED_CALL_SECONDS)
    m = manager.call_meta.get(chat_id)
    if m is None or m is not meta:
        return  # тот звонок уже кончился (в чате, возможно, идёт другой)
    if m.get("answered"):
        return  # someone picked up before the timeout
    # Force-end the call as missed
    for uid in list(manager.active_calls.get(chat_id, set())):
        await manager.send_to_user(uid, {
            "type": "call_end",
            "from_user_id": m["initiator"],
            "chat_id": chat_id,
            "timeout": True,
        })
    manager.end_call(chat_id)
    # Плашки «в созвоне» у всего чата должны погаснуть —
    # иначе неотвеченный звонок «висит» в шапке вечно.
    await manager.broadcast_to_chat(chat_id, {
        "type": "call_active",
        "chat_id": chat_id,
        "participants": [],
    })
    from app.database import AsyncSessionLocal as _ASL
    async with _ASL() as session:
        await _persist_call_record(chat_id, session, ended_by=m["initiator"], declined=False)


async def _persist_call_record(chat_id: int, db: AsyncSession, ended_by: int, declined: bool):
    """Drop a system message into the chat describing how the call ended.
    Content format: /call_record kind|duration_seconds|participant_count|initiator_id
    kind ∈ {completed, missed, declined, cancelled}.
    Reads + pops manager.call_meta[chat_id] so each call produces exactly one record."""
    import time as _t
    meta = manager.call_meta.pop(chat_id, None)
    if not meta:
        return
    started_at = meta["started_at"]
    initiator = meta["initiator"]
    answered = meta["answered"]
    participants = meta["all_participants"]
    duration = max(0, int(_t.time() - started_at))

    if not answered:
        # Nobody besides the caller joined → either they hung up (cancelled) or
        # the receiver pressed Reject (declined). DMs use declined flag from client.
        kind = "declined" if declined else ("cancelled" if ended_by == initiator else "missed")
    else:
        kind = "completed"

    content = f"/call_record {kind}|{duration}|{len(participants)}|{initiator}"
    sender_result = await db.execute(select(User).where(User.id == initiator))
    sender = sender_result.scalar_one_or_none()
    if not sender:
        return
    msg = Message(chat_id=chat_id, sender_id=initiator, content=content)
    db.add(msg)
    await db.commit()
    await db.refresh(msg)
    await manager.broadcast_to_chat(chat_id, {
        "type": "message",
        "id": msg.id,
        "chat_id": chat_id,
        "sender_id": initiator,
        "sender_username": sender.username,
        "sender_avatar": sender.avatar_url,
        "content": content,
        "file_url": None,
        "file_name": None,
        "is_edited": False,
        "created_at": msg.created_at.isoformat(),
        "reply_to_id": None,
        "reply_to_username": None,
        "reply_to_content": None,
        "_temp_id": None,
    })
