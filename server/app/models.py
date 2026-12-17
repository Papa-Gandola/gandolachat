from datetime import datetime, timedelta, timezone
from sqlalchemy import String, Boolean, ForeignKey, DateTime, Text, Integer, BigInteger, Table, Column, UniqueConstraint, Index, text, JSON
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.database import Base

chat_members = Table(
    "chat_members",
    Base.metadata,
    Column("chat_id", Integer, ForeignKey("chats.id", ondelete="CASCADE"), primary_key=True),
    Column("user_id", Integer, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
    Column("joined_at", DateTime(timezone=True), default=lambda: datetime.now(timezone.utc)),
)


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(primary_key=True)
    username: Mapped[str] = mapped_column(String(50), unique=True, index=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    avatar_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    status: Mapped[str | None] = mapped_column(String(50), nullable=True)
    about: Mapped[str | None] = mapped_column(String(500), nullable=True)
    grammar_errors: Mapped[int] = mapped_column(default=0)
    is_approved: Mapped[bool] = mapped_column(default=False)
    is_admin: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    # Бот с нейросетью (app/ai.py, миграция 0017): один на инстанс, под ним
    # никто не логинится, пуши/звонки ему не нужны.
    is_bot: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    last_seen: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    # === Steam / Dota link (компендиум + звание в профиле) ===
    # steam_id64 kept as a string: the value exceeds JS Number.MAX_SAFE_INTEGER,
    # so it must travel as a string end-to-end anyway.
    steam_id64: Mapped[str | None] = mapped_column(String(20), nullable=True)
    # BigInteger: свежие аккаунты Steam уже около 1.9 млрд — порог signed
    # int32 (2.147 млрд) близко. Unique — один дота-аккаунт на одного юзера.
    dota_account_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True, index=True, unique=True)
    dota_rank_tier: Mapped[int | None] = mapped_column(Integer, nullable=True)
    dota_leaderboard_rank: Mapped[int | None] = mapped_column(Integer, nullable=True)
    dota_rank_updated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # «🎮 в Доте сейчас»: показывать себя (невидимка = False). По умолчанию вкл.
    dota_presence_visible: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    # База недельного среза grammar_errors: «Граммар-наци недели» = разница
    grammar_wk_base: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    # Matches started before this moment are ignored by the compendium poller —
    # everyone starts collecting from the moment they link, no retro-farming.
    dota_linked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # === Косметика Гандолиума (открывается уровнями, навсегда) ===
    # comp_max_level — высший достигнутый уровень за всё время (не сбрасывается
    # с сезоном): по нему считаются разблокировки. Остальное — выбор игрока.
    comp_max_level: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    comp_badge: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")  # ⛽ у ника (ур.2)
    comp_title: Mapped[str | None] = mapped_column(String(40), nullable=True)   # титул из заработанных (ур.4)
    comp_color: Mapped[str | None] = mapped_column(String(7), nullable=True)    # цвет ника из палитры (ур.6)
    comp_frame: Mapped[str | None] = mapped_column(String(16), nullable=True)   # рамка: lime (ур.8) | animated (ур.12) | legend (ур.25) | gold/silver/bronze (подиум)
    # Косметика октября-2026 (уровни 13–30) одним JSON, чтобы не плодить колонки:
    # {badge_emoji, glow, bubble, custom_title, star} — см. api.compendium.UNLOCKS
    comp_extra: Mapped[dict | None] = mapped_column(JSON, nullable=True)

    messages: Mapped[list["Message"]] = relationship(back_populates="sender", cascade="all, delete-orphan")
    chats: Mapped[list["Chat"]] = relationship(secondary=chat_members, back_populates="members")


class Chat(Base):
    __tablename__ = "chats"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str | None] = mapped_column(String(100), nullable=True)
    is_group: Mapped[bool] = mapped_column(Boolean, default=False)
    created_by: Mapped[int] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    # Group flag: when False the group becomes a "channel" — only the creator can post,
    # everyone else can read and react. Default True so existing groups stay open.
    allow_all_write: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    avatar_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    description: Mapped[str | None] = mapped_column(String(1000), nullable=True)
    # JSON-encoded list of user_ids granted admin powers (creator is always implicit owner).
    admin_ids: Mapped[str | None] = mapped_column(String(500), nullable=True)
    # Компендиум: quest-completion cards from the Dota poller land in every
    # group that has this flag on (toggled by the creator in group settings).
    compendium_enabled: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    # Личный чат «Заметки» (сам с собой): один на юзера, создаётся лениво.
    is_notes: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")

    members: Mapped[list["User"]] = relationship(secondary=chat_members, back_populates="chats")
    messages: Mapped[list["Message"]] = relationship(back_populates="chat", cascade="all, delete-orphan")


class Message(Base):
    __tablename__ = "messages"

    id: Mapped[int] = mapped_column(primary_key=True)
    chat_id: Mapped[int] = mapped_column(ForeignKey("chats.id", ondelete="CASCADE"), index=True)
    sender_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    content: Mapped[str | None] = mapped_column(Text, nullable=True)
    file_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    file_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    is_edited: Mapped[bool] = mapped_column(default=False)
    reply_to_id: Mapped[int | None] = mapped_column(ForeignKey("messages.id", ondelete="SET NULL"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), index=True)
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True, index=True)
    # Кого упомянули (`@ник`, `@все`, ответ на сообщение) — список user_id,
    # считает сервер (app/mentions.py, миграция 0019). Пусто/NULL = никого.
    mention_ids: Mapped[list[int] | None] = mapped_column(JSONB, nullable=True)
    # When user attaches up to 10 files in one go, every resulting Message gets the
    # same media_group_id so the client can render them together as a mosaic.
    media_group_id: Mapped[str | None] = mapped_column(String(40), nullable=True, index=True)

    reply_to: Mapped["Message | None"] = relationship(remote_side=[id], foreign_keys=[reply_to_id])
    chat: Mapped["Chat"] = relationship(back_populates="messages")
    sender: Mapped["User"] = relationship(back_populates="messages")
    reactions: Mapped[list["Reaction"]] = relationship(back_populates="message", cascade="all, delete-orphan")

    @property
    def mentions(self) -> list[int]:
        return list(self.mention_ids or [])

class Reaction(Base):
    __tablename__ = "reactions"

    id: Mapped[int] = mapped_column(primary_key=True)
    message_id: Mapped[int] = mapped_column(ForeignKey("messages.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    emoji: Mapped[str] = mapped_column(String(10))

    message: Mapped["Message"] = relationship(back_populates="reactions")


# Track last read message per user per chat
read_receipts = Table(
    "read_receipts",
    Base.metadata,
    Column("user_id", Integer, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
    Column("chat_id", Integer, ForeignKey("chats.id", ondelete="CASCADE"), primary_key=True),
    Column("last_read_message_id", Integer, ForeignKey("messages.id", ondelete="SET NULL"), nullable=True),
)


# === Poker (sit-and-go Texas Hold'em tournaments) ===
class PokerTable(Base):
    __tablename__ = "poker_tables"

    id: Mapped[int] = mapped_column(primary_key=True)
    chat_id: Mapped[int] = mapped_column(ForeignKey("chats.id", ondelete="CASCADE"), index=True)
    created_by: Mapped[int] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    # Lifecycle: lobby (waiting to start) | playing | finished
    status: Mapped[str] = mapped_column(String(16), default="lobby")
    starting_stack: Mapped[int] = mapped_column(default=30000)
    starting_small_blind: Mapped[int] = mapped_column(default=100)
    starting_big_blind: Mapped[int] = mapped_column(default=200)
    blind_increase_minutes: Mapped[int] = mapped_column(default=7)
    max_seats: Mapped[int] = mapped_column(default=6)
    # Режим стола: chips — обычный на фишки; gas — «за газ ⛽»: все платят
    # энтри при посадке, вылетевшие докупаются (ре-энтри), победитель
    # забирает весь котёл. Окно докупки — пока blind_level < reentry_until_level.
    mode: Mapped[str] = mapped_column(String(8), default="chips")
    entry_gas: Mapped[int] = mapped_column(default=0)
    max_reentries: Mapped[int] = mapped_column(default=2)
    reentry_until_level: Mapped[int] = mapped_column(default=3)
    gas_pot: Mapped[int] = mapped_column(default=0)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    seats: Mapped[list["PokerSeat"]] = relationship(back_populates="table", cascade="all, delete-orphan")


class Reminder(Base):
    """Напоминание из «Заметок»: в remind_at юзеру прилетает пуш и сообщение
    «⏰ …» в его личный чат. message_id — карточка `/reminder` в Заметках
    (для отмены и пометки «сработало»)."""
    __tablename__ = "reminders"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    text: Mapped[str] = mapped_column(String(500))
    remind_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    fired: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    message_id: Mapped[int | None] = mapped_column(
        ForeignKey("messages.id", ondelete="SET NULL"), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))


class SeasonPrize(Base):
    """Пул призов чемпиону сезона (Аркана, Dota Plus, сет...). Правит админ
    из клиента. Приложение только выбирает и объявляет — дарит хозяин руками."""
    __tablename__ = "season_prizes"

    id: Mapped[int] = mapped_column(primary_key=True)
    title: Mapped[str] = mapped_column(String(120))
    hint1: Mapped[str | None] = mapped_column(String(200), nullable=True)
    hint2: Mapped[str | None] = mapped_column(String(200), nullable=True)
    hint3: Mapped[str | None] = mapped_column(String(200), nullable=True)
    weight: Mapped[int] = mapped_column(Integer, default=1)   # вес выпадения
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_by: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))


class SeasonPrizeDraw(Base):
    """Розыгрыш приза на сезон — один на сезон (уникально). Снапшот названия и
    подсказок: пул потом могут править, а тизер и финал должны стоять.
    До финала клиенты видят только открытые по неделям подсказки; revealed
    ставит финал вместе с победителем."""
    __tablename__ = "season_prize_draws"

    id: Mapped[int] = mapped_column(primary_key=True)
    season: Mapped[str] = mapped_column(String(7), unique=True, index=True)
    prize_id: Mapped[int | None] = mapped_column(ForeignKey("season_prizes.id", ondelete="SET NULL"), nullable=True)
    title: Mapped[str] = mapped_column(String(120))
    hint1: Mapped[str | None] = mapped_column(String(200), nullable=True)
    hint2: Mapped[str | None] = mapped_column(String(200), nullable=True)
    hint3: Mapped[str | None] = mapped_column(String(200), nullable=True)
    drawn_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    drawn_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    revealed: Mapped[bool] = mapped_column(Boolean, default=False)
    winner_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    winner_username: Mapped[str | None] = mapped_column(String(50), nullable=True)


class SeasonResult(Base):
    """Итог сезона Гандолиума: снапшот финальной таблицы на момент закрытия
    месяца (ники меняются, привязки отвязываются — а история должна стоять).
    place=1..N по газу; топ-3 открывают рамки gold/silver/bronze, первое
    место — титул «Чемпион <месяца>»."""
    __tablename__ = "season_results"
    __table_args__ = (UniqueConstraint("season", "user_id", name="uq_season_user"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    season: Mapped[str] = mapped_column(String(7), index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    place: Mapped[int] = mapped_column(Integer)
    username: Mapped[str] = mapped_column(String(50))
    gas: Mapped[int] = mapped_column(Integer, default=0)
    level: Mapped[int] = mapped_column(Integer, default=1)
    quests_done: Mapped[int] = mapped_column(Integer, default=0)
    anti_count: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))


class Bet(Base):
    """Ставка ⛽ на катки друга (Гандолиум-социалка).

    Рынки: match (победа/поражение следующей рейтинговой), kills (убийств
    ≥ line — линию считает СЕРВЕР от средних игрока, анти-«принтер»),
    roshan (рошанов своей стороны ≥ line, нужен парс), streak (line побед
    подряд, выплата stake × 2^line). Газ списывается при ставке (эскроу),
    выплата/возврат — атомарным UPDATE в профиль сезона катки.

    Анти-руин: на себя ставить нельзя; если ставивший сам оказался в катке
    (любая сторона) — ставка аннулируется с возвратом. Разрешает поллер:
    первая рейтинговая катка цели с started_at > placed_at. match_id
    заполняется у roshan-ставок, ожидающих парса конкретной катки.
    Возвраты по TTL: обычные 24ч без катки, streak 7 дней, roshan без
    парса 48ч."""
    __tablename__ = "bets"
    __table_args__ = (
        # Одна ОТКРЫТАЯ ставка на пару — щит от гонки параллельных POST
        Index("uq_bets_open_pair", "bettor_id", "target_id",
              unique=True, postgresql_where=text("status = 'open'")),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    bettor_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    target_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    season: Mapped[str] = mapped_column(String(7), index=True)  # сезон на момент ставки
    market: Mapped[str] = mapped_column(String(10))  # match | kills | roshan | streak
    side: Mapped[str] = mapped_column(String(6))     # win/lose | over/under
    line: Mapped[int] = mapped_column(Integer, default=0)
    stake: Mapped[int] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String(8), default="open", index=True)  # open|won|lost|refunded
    match_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True)  # roshan: ждём парс этой катки
    progress: Mapped[int] = mapped_column(Integer, default=0)      # streak: побед подряд
    progress_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    payout: Mapped[int] = mapped_column(Integer, default=0)        # зачислено при won (или stake при возврате)
    placed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class Poll(Base):
    """Опрос в чате. Носитель — обычное сообщение с маркером `/poll {id}`
    (создаётся ТОЛЬКО сервером в одной транзакции с опросом; клиент
    рендерит карточку по данным опроса и сверяет poll.chat_id с чатом —
    спуф руками покажет просто текст). Требование хозяина: участники
    могут ДОПИСЫВАТЬ свои варианты (allow_add)."""
    __tablename__ = "polls"

    id: Mapped[int] = mapped_column(primary_key=True)
    chat_id: Mapped[int] = mapped_column(ForeignKey("chats.id", ondelete="CASCADE"), index=True)
    message_id: Mapped[int | None] = mapped_column(
        ForeignKey("messages.id", ondelete="SET NULL"), nullable=True
    )
    question: Mapped[str] = mapped_column(String(300))
    allow_multi: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    allow_add: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    created_by: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class PollOption(Base):
    __tablename__ = "poll_options"

    id: Mapped[int] = mapped_column(primary_key=True)
    poll_id: Mapped[int] = mapped_column(ForeignKey("polls.id", ondelete="CASCADE"), index=True)
    text: Mapped[str] = mapped_column(String(100))
    position: Mapped[int] = mapped_column(Integer, default=0)
    # Кто дописал вариант (для «свой вариант от Васи»); у стартовых — автор опроса
    created_by: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))


class PollVote(Base):
    """Голос. Один юзер — один голос за вариант (unique); при одиночном
    выборе прошлые голоса юзера в опросе снимаются на сервере."""
    __tablename__ = "poll_votes"
    __table_args__ = (UniqueConstraint("option_id", "user_id", name="uq_poll_vote"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    poll_id: Mapped[int] = mapped_column(ForeignKey("polls.id", ondelete="CASCADE"), index=True)
    option_id: Mapped[int] = mapped_column(ForeignKey("poll_options.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    voted_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))


class PinnedMessage(Base):
    """Закреп в чате. Несколько на чат; плашка показывает последний.
    Права в группах — создатель чата и админы (admin_ids), в ЛС — оба."""
    __tablename__ = "pinned_messages"
    __table_args__ = (UniqueConstraint("chat_id", "message_id", name="uq_pin"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    chat_id: Mapped[int] = mapped_column(ForeignKey("chats.id", ondelete="CASCADE"), index=True)
    message_id: Mapped[int] = mapped_column(ForeignKey("messages.id", ondelete="CASCADE"))
    pinned_by: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    pinned_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))


class PushToken(Base):
    """Expo push token registered by a mobile client. Multiple tokens per
    user are allowed (multi-device). Same token can only belong to one user
    at a time — re-registration moves it via the endpoint."""
    __tablename__ = "push_tokens"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    token: Mapped[str] = mapped_column(String(255), unique=True)
    platform: Mapped[str] = mapped_column(String(16), default="android")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
    )


class WebPushSubscription(Base):
    """Web Push подписка PWA (айфоны). Endpoint уникален глобально —
    повторная подписка того же браузера перепривязывается к текущему юзеру
    (как push_tokens). Протухшие (404/410) вычищает app/webpush.py."""
    __tablename__ = "web_push_subscriptions"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    endpoint: Mapped[str] = mapped_column(Text, unique=True)
    p256dh: Mapped[str] = mapped_column(String(255))
    auth: Mapped[str] = mapped_column(String(255))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))


class PokerSeat(Base):
    __tablename__ = "poker_seats"
    # Одно место на юзера за столом (миграция 0015): дабл-тап «Сесть» давал
    # два места и двойное списание энтри; теперь второй INSERT — IntegrityError
    __table_args__ = (UniqueConstraint("table_id", "user_id", name="uq_poker_seat_user"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    table_id: Mapped[int] = mapped_column(ForeignKey("poker_tables.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    seat_index: Mapped[int] = mapped_column()  # 0..max_seats-1
    stack: Mapped[int] = mapped_column(default=0)
    is_active: Mapped[bool] = mapped_column(default=True)  # false = busted out of tournament
    # Режим «за газ»: сколько раз докупался и сколько всего газа занёс
    # (энтри + докупки) — по gas_paid возвращаем, если стол закрыли до конца.
    reentries: Mapped[int] = mapped_column(default=0)
    gas_paid: Mapped[int] = mapped_column(default=0)
    joined_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

    table: Mapped["PokerTable"] = relationship(back_populates="seats")


# === Компендиум (Гандолиум): сезонный баттлпас по рейтинговым каткам ===
class DotaMatch(Base):
    """One processed ranked match for one linked user. The quest engine works
    off these rows, so a season's aggregates (streaks, sums, distinct heroes)
    are recomputable at any time. `data` keeps the trimmed OpenDota player
    slice as JSON for parse-only facts (wards, multikills, roles...)."""
    __tablename__ = "dota_matches"
    __table_args__ = (UniqueConstraint("match_id", "user_id", name="uq_dota_match_user"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    match_id: Mapped[int] = mapped_column(BigInteger, index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    season: Mapped[str] = mapped_column(String(7), index=True)  # "2026-09" (МСК)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    duration: Mapped[int] = mapped_column(default=0)  # seconds
    hero_id: Mapped[int] = mapped_column(default=0)
    is_win: Mapped[bool] = mapped_column(default=False)
    is_radiant: Mapped[bool] = mapped_column(default=True)
    kills: Mapped[int] = mapped_column(default=0)
    deaths: Mapped[int] = mapped_column(default=0)
    assists: Mapped[int] = mapped_column(default=0)
    gpm: Mapped[int] = mapped_column(default=0)
    xpm: Mapped[int] = mapped_column(default=0)
    last_hits: Mapped[int] = mapped_column(default=0)
    denies: Mapped[int] = mapped_column(default=0)
    hero_damage: Mapped[int] = mapped_column(default=0)
    tower_damage: Mapped[int] = mapped_column(default=0)
    hero_healing: Mapped[int] = mapped_column(default=0)
    hero_level: Mapped[int] = mapped_column(default=0)
    net_worth: Mapped[int] = mapped_column(default=0)
    # Replay-parse facts (0 until the parse lands): wards = obs + sentry placed.
    wards_placed: Mapped[int] = mapped_column(default=0)
    camps_stacked: Mapped[int] = mapped_column(default=0)
    runes_picked: Mapped[int] = mapped_column(default=0)
    multi_kill_max: Mapped[int] = mapped_column(default=0)   # 5 = рампага
    kill_streak_max: Mapped[int] = mapped_column(default=0)
    firstblood: Mapped[bool] = mapped_column(default=False)
    lane_role: Mapped[int | None] = mapped_column(Integer, nullable=True)  # 1 safe / 2 mid / 3 off / 4 jungle
    # Chat-mates who played this match on the same team: "3-7-12" (sorted user
    # ids, self included) — filled in once a second linked player's row lands.
    team_key: Mapped[str | None] = mapped_column(String(120), nullable=True)
    team_size: Mapped[int] = mapped_column(default=0)
    is_parsed: Mapped[bool] = mapped_column(default=False)
    parse_attempts: Mapped[int] = mapped_column(default=0)
    data: Mapped[str | None] = mapped_column(Text, nullable=True)  # JSON: trimmed player slice + match extras
    processed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))


class CompendiumProfile(Base):
    """Per-user per-season wallet: gas total and the season-start rank baseline
    (for the «Восхождение» marathon). Level is derived: level = gas // 100 + 1."""
    __tablename__ = "compendium_profiles"
    __table_args__ = (UniqueConstraint("user_id", "season", name="uq_compendium_user_season"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    season: Mapped[str] = mapped_column(String(7), index=True)
    gas: Mapped[int] = mapped_column(default=0)
    start_rank_tier: Mapped[int | None] = mapped_column(Integer, nullable=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
    )


class QuestCompletion(Base):
    """One earned quest (or anti-achievement / secret). period_key scopes
    repeatability: dailies use the МСК date, weeklies the ISO week, marathons
    the season, per-match repeatables the match_id — a unique constraint keeps
    every (user, quest, period) single-shot."""
    __tablename__ = "quest_completions"
    __table_args__ = (UniqueConstraint("user_id", "quest_id", "period_key", name="uq_quest_period"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    season: Mapped[str] = mapped_column(String(7), index=True)
    quest_id: Mapped[str] = mapped_column(String(40), index=True)
    period_key: Mapped[str] = mapped_column(String(20))
    gas: Mapped[int] = mapped_column(default=0)
    match_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    completed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))


# === «Ёлка» Гандолиума (декабрь-2026, хозяин 01.12) ===========================
class XmasTree(Base):
    """Личная ёлка игрока на год: тип (ель/сосна/туя…) и раскладка игрушек
    (JSON-список {uid, key, x, y, from_id?, from_name?}; x/y — доли 0..1
    от области ёлки, свободная развеска — выбор хозяина). 1 января все ёлки
    года «сгорают» (burned), ёлка победителя голосования остаётся в архиве
    (archived). Игрушки-экземпляры — XmasOrnament; открытые за задания,
    уровни и титулы НЕ хранятся, считаются на лету (compendium/tree.py)."""
    __tablename__ = "xmas_trees"
    __table_args__ = (UniqueConstraint("user_id", "year", name="uq_xmas_tree_user_year"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    year: Mapped[int] = mapped_column(Integer, index=True)
    tree_type: Mapped[str] = mapped_column(String(24), default="spruce")
    layout: Mapped[list] = mapped_column(JSON, default=list)
    burned: Mapped[bool] = mapped_column(Boolean, default=False)
    archived: Mapped[bool] = mapped_column(Boolean, default=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
    )


class XmasOrnament(Base):
    """Экземпляр игрушки у игрока: купленная за газ (shop), подаренная
    другом (gift, from_user_id), купленная ёлка (tree — key = тип ёлки) или
    золотая игрушка победителя (contest). Одна строка = одна штука."""
    __tablename__ = "xmas_ornaments"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    year: Mapped[int] = mapped_column(Integer, index=True)
    key: Mapped[str] = mapped_column(String(40))
    source: Mapped[str] = mapped_column(String(16))          # shop | gift | tree | contest
    from_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    from_username: Mapped[str | None] = mapped_column(String(50), nullable=True)
    acquired_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))


class XmasVote(Base):
    """Голос за ёлку года: один на голосующего в год, за себя нельзя."""
    __tablename__ = "xmas_votes"
    __table_args__ = (UniqueConstraint("year", "voter_id", name="uq_xmas_vote_year_voter"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    year: Mapped[int] = mapped_column(Integer, index=True)
    voter_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    tree_user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))


class XmasContest(Base):
    """Итог конкурса ёлок за год: победитель (титул «Ёлка года» выводится
    отсюда, золотая игрушка — строка XmasOrnament source=contest)."""
    __tablename__ = "xmas_contests"

    id: Mapped[int] = mapped_column(primary_key=True)
    year: Mapped[int] = mapped_column(Integer, unique=True)
    winner_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    winner_username: Mapped[str | None] = mapped_column(String(50), nullable=True)
    votes: Mapped[int] = mapped_column(Integer, default=0)
    resolved_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
