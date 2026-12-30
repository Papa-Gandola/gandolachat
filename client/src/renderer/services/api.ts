import axios from "axios";
import { logEvent } from "./logbuffer";

// Production fallback — keeps us safe if VITE_API_URL ever ships empty (which
// is what happened to v2.1.8: GH Actions secrets still held the old
// http://2.26.117.77:8000 value, so the desktop bundle baked it in and the
// client hit a closed port). Override in client/.env for local dev.
const BASE_URL = import.meta.env.VITE_API_URL || "https://2-26-117-77.sslip.io";

const api = axios.create({ baseURL: BASE_URL });

api.interceptors.request.use((config) => {
  const token = localStorage.getItem("token") || sessionStorage.getItem("token");
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});
// Неудачные запросы — в буфер «Нашёл баг» (метод, путь, статус, detail)
api.interceptors.response.use(
  (r) => r,
  (err) => {
    try {
      const m = (err?.config?.method || "?").toUpperCase();
      const u = err?.config?.url || "?";
      const st = err?.response?.status ?? err?.code ?? "ERR";
      logEvent(`api ${m} ${u} → ${st}`, err?.response?.data?.detail);
    } catch { /* лог не должен ломать ошибку */ }
    return Promise.reject(err);
  },
);

export interface UserOut {
  id: number;
  username: string;
  email?: string;
  avatar_url: string | null;
  status?: string | null;
  about?: string | null;
  grammar_errors?: number;
  is_admin?: boolean;
  last_seen?: string | null;
  // Steam/Dota (компендиум); steam_id64 строкой — в number не влезает
  steam_id64?: string | null;
  dota_account_id?: number | null;
  dota_rank_tier?: number | null;
  dota_leaderboard_rank?: number | null;
  // Косметика Гандолиума (разблокировки навсегда по comp_max_level)
  comp_max_level?: number;
  comp_badge?: boolean;
  comp_title?: string | null;
  comp_color?: string | null;
  comp_frame?: string | null; // "lime" | "animated" | "legend" | подиумные
  // Косметика уровней 13–30 (октябрь 2026), см. CompExtra
  comp_extra?: CompExtra | null;
  // «🎮 в Доте сейчас»: показывать себя (невидимка = false)
  dota_presence_visible?: boolean;
}

export interface MessageOut {
  id: number;
  chat_id: number;
  sender_id: number;
  sender_username: string;
  sender_avatar: string | null;
  content: string | null;
  file_url: string | null;
  file_name: string | null;
  is_edited?: boolean;
  reply_to_id?: number | null;
  reply_to_username?: string | null;
  reply_to_content?: string | null;
  // Кого упомянули (`@ник`, `@все`, ответ на сообщение) — user_id, считает сервер
  mentions?: number[];
  // Кружок, файл которого удалён по сроку (21 день) — плитка «Всё куку»
  file_expired?: boolean;
  /** кадр-превью кружка `/uploads/circles/<uuid>.jpg` (сервер, app/circles.py) */
  poster_url?: string | null;
  created_at: string;
  media_group_id?: string | null;
}

export interface ChatOut {
  id: number;
  name: string | null;
  is_group: boolean;
  created_by?: number;
  members: UserOut[];
  last_message: MessageOut | null;
  allow_all_write?: boolean;
  avatar_url?: string | null;
  description?: string | null;
  admin_ids?: number[];
  compendium_enabled?: boolean;
  is_notes?: boolean;
}

export interface ReminderOut {
  id: number;
  text: string;
  remind_at: string;
}

export const notesApi = {
  open: () => api.get<ChatOut>("/api/chats/notes"),
  createReminder: (text: string, remindAtIso: string) =>
    api.post<ReminderOut & { message_id: number; chat_id: number }>("/api/notes/reminders", {
      text,
      remind_at: remindAtIso,
    }),
  listReminders: () => api.get<ReminderOut[]>("/api/notes/reminders"),
  cancelReminder: (id: number) => api.delete(`/api/notes/reminders/${id}`),
};

export interface ChatStats {
  media_count: number;
  link_count: number;
  file_count: number;
}

export const authApi = {
  register: (username: string, password: string) =>
    api.post("/api/auth/register", { username, password }),
  login: (username: string, password: string) =>
    api.post("/api/auth/login", { username, password }),
  changePassword: (oldPassword: string, newPassword: string) =>
    api.post("/api/auth/change-password", { old_password: oldPassword, new_password: newPassword }),
  getPendingUsers: () => api.get<Array<{ id: number; username: string; created_at: string }>>("/api/auth/pending-users"),
  approveUser: (userId: number) => api.post(`/api/auth/approve-user/${userId}`),
  rejectUser: (userId: number) => api.post(`/api/auth/reject-user/${userId}`),
};

export interface TokenResponse {
  access_token: string;
  token_type: string;
  user: UserOut;
}

export const userApi = {
  me: () => api.get<TokenResponse>("/api/users/me"),
  // «Нашёл баг»: описание + хвост логов → файл в ЛС админу (services/logbuffer.ts)
  sendBugReport: (data: { note: string; log: string; meta: Record<string, unknown> }) =>
    api.post<{ ok: boolean; chat_ids: number[]; file_name: string }>("/api/users/bug-report", data),
  search: (q: string) => api.get<UserOut[]>(`/api/users/search?q=${encodeURIComponent(q)}`),
  updateProfile: (data: { username?: string; status?: string; about?: string; dota_presence_visible?: boolean }) =>
    api.patch<UserOut>("/api/users/me", data),
  getUser: (userId: number) => api.get<UserOut>(`/api/users/${userId}`),
  uploadAvatar: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return api.post<UserOut>("/api/users/avatar", form);
  },
  // Steam/Dota: принимает ссылку на профиль, steamID64 или Friend ID
  linkSteam: (input: string) => api.post<UserOut>("/api/users/me/steam", { input }),
  unlinkSteam: () => api.delete<UserOut>("/api/users/me/steam"),
  refreshSteam: () => api.post<UserOut>("/api/users/me/steam/refresh"),
};

// ==== Компендиум (Гандолиум) ====
// Косметика уровней 13–30: сервер хранит одним JSON (users.comp_extra)
export interface CompExtra {
  badge_emoji?: string;   // ур.13 — свой значок у ника вместо ⛽ (из badge_emojis)
  glow?: boolean;         // ур.15 — свечение ника
  bubble?: string;        // ур.17 — цвет обводки своих сообщений
  custom_title?: string;  // ур.19 — свой титул (≤20 символов)
  star?: boolean;         // ур.30 — звезда легенды
  card_back?: string;     // ур.16 — рубашка карт в покере (из card_backs)
}

export interface CompendiumQuest {
  id: string;
  num: number;
  name: string;
  desc: string;
  gas: number;
  cat: "daily" | "weekly" | "season" | "team" | "anti" | "secret";
  needs_parse: boolean;
  done: boolean;
  progress?: number;
  target?: number;
  title?: string;
  active?: boolean; // для элементов *_pool: в сегодняшней/этой недели ротации
  // Задания про героев: на ком уже сыграл (в периоде задания) и пул героев
  heroes?: QuestHeroes;
}

export interface QuestHero { id: number; name: string; games: number; wins: number }
export interface QuestHeroes {
  played: QuestHero[];
  pool?: { id: number; name: string }[];
}

export interface CompendiumTrophy {
  quest_id: string;
  name: string;
  cat: string;
  desc?: string;
  gas: number;
  completed_at: string;
  title?: string;
}

// Клетка «Бинго» тайных: закрытая несёт только id/num (пасхалка — тайна),
// открытая — название, описание, газ, дата первого открытия и сколько раз
export interface CompendiumBingoCell {
  id: string;
  num: number;
  open: boolean;
  name?: string;
  desc?: string;
  gas?: number;
  title?: string;
  first_at?: string;
  count?: number;
}

export interface CompendiumCosmetics {
  max_level: number;
  level_cap?: number;          // потолок уровней (30 с октября 2026)
  badge: boolean;
  title: string | null;
  color: string | null;
  frame: string | null;
  extra?: CompExtra;           // косметика 13–30
  earned_titles: string[];
  palette: string[];
  palette2?: string[];         // вторая палитра (ур.14)
  badge_emojis?: string[];     // набор значков-эмодзи (ур.13)
  card_backs?: string[];       // рубашки карт в покере (ур.16)
  unlocks: Record<string, number>;
  // Рамки за подиум финала сезона (место 1/2/3 в любом сезоне)
  podium_frames?: { gold: boolean; silver: boolean; bronze: boolean };
}

// Архив закрытых сезонов (снапшот финальной таблицы)
export interface SeasonArchiveRow {
  place: number;
  user_id: number;
  username: string;
  gas: number;
  level: number;
  quests_done: number;
  anti_count: number;
}

export interface SeasonArchive {
  season: string;       // "2026-08"
  season_name: string;  // «августа»
  rows: SeasonArchiveRow[];
}

export interface AbstinenceStats {
  days: number;
  slips: number[];
  today: number;
  days_in_month: number;
  games: number;
}

export interface AdventStats {
  played: number[];       // номера дней месяца, в которые была хотя бы одна катка
  won: number[];          // дни с победой
  today: number;          // сегодняшнее число (МСК)
  days_in_month: number;
  games: number;
}

export interface CompendiumMe {
  linked: boolean;
  cosmetics?: CompendiumCosmetics;
  season: string;
  // Тема сезона ("halloween" в октябре, "nonut" — «Недрочабрь» в ноябре) и
  // отпечаток ролика-заставки: сменился → заставку показать заново, даже
  // кто её отключал
  theme?: string | null;
  intro_version?: string;
  // «Недрочабрь»: дни с последнего срыва (катка с 10+ смертями) и календарь
  // срывов — рисуется при theme === "nonut" (components/NonutDecor.tsx)
  abstinence?: AbstinenceStats;
  // «Рождество»: адвент-календарь — дни с каткой / с победой; рисуется при
  // theme === "xmas" или "newyear" (январь — «каникулы», components/XmasDecor.tsx)
  advent?: AdventStats;
  gas?: number;
  level?: number;
  level_progress?: number;
  level_target?: number;
  level_cap?: number;
  matches?: number;
  wins?: number;
  rank_tier?: number | null;
  leaderboard_rank?: number | null;
  daily?: CompendiumQuest[];
  weekly?: CompendiumQuest[];
  // Полные пулы с флагом active — для разворота «показать все»
  daily_pool?: CompendiumQuest[];
  weekly_pool?: CompendiumQuest[];
  season_quests?: CompendiumQuest[];
  team?: CompendiumQuest[];
  anti?: CompendiumQuest[];
  trophies?: CompendiumTrophy[];
  bingo?: CompendiumBingoCell[];   // «Бинго» тайных — только своё, за всё время
}

export interface CompendiumSeasonRow {
  user_id: number;
  username: string;
  avatar_url: string | null;
  gas: number;
  level: number;
  quests_done: number;
  anti_count: number;
  rank_tier: number | null;
  leaderboard_rank: number | null;
  comp_title?: string | null;
  comp_color?: string | null;
  comp_frame?: string | null;
  comp_badge?: boolean;
  comp_extra?: CompExtra | null;
}

// === Ставки Гандолиума ===
export interface BetOut {
  id: number;
  bettor_id: number;
  bettor: string;
  target_id: number;
  target: string;
  market: string;   // match | kills | kda | roshan | streak
  side: string;     // win/lose | over/under
  line: number;     // kda — ×10
  label: string;    // готовая подпись с сервера
  stake: number;
  status: string;   // open | won | lost | refunded
  progress: number; // streak: побед подряд
  payout: number;
  placed_at: string;
  resolved_at: string | null;
  pending_parse: boolean;
}

export interface BetTarget {
  user_id: number;
  username: string;
  avatar_url: string | null;
  kills_line: number;
  kda_line: number;  // ×10
  roshan_line: number;
  is_me: boolean;
}

export interface BetsOverview {
  season: string;
  my_gas: number;
  linked: boolean;
  stake_min: number;
  stake_max: number;
  streak_stake_max: Record<string, number>;
  targets: BetTarget[];
  open: BetOut[];
  my_recent: BetOut[];
}

/** Тизер приза сезона: до финала — только открытые подсказки, после — название и чемпион. */
export interface SeasonPrizeTeaser {
  season: string;
  drawn: boolean;
  revealed: boolean;
  hints: string[];
  hints_total: number;
  /** число месяца (МСК), когда откроется следующая подсказка; null — больше нечего ждать */
  next_hint_day: number | null;
  title: string | null;
  winner: string | null;
  last: { season: string; title: string; winner: string | null } | null;
}
export interface SeasonPrize {
  id: number;
  title: string;
  hint1: string | null;
  hint2: string | null;
  hint3: string | null;
  weight: number;
  active: boolean;
}
export type SeasonPrizeIn = Partial<Omit<SeasonPrize, "id">>;

export const compendiumApi = {
  me: () => api.get<CompendiumMe>("/api/compendium/me"),
  prize: () => api.get<SeasonPrizeTeaser>("/api/compendium/prize"),
  // --- админ: пул призов и розыгрыш ---
  prizes: () => api.get<SeasonPrize[]>("/api/compendium/prizes"),
  createPrize: (data: SeasonPrizeIn) => api.post<SeasonPrize>("/api/compendium/prizes", data),
  updatePrize: (id: number, data: SeasonPrizeIn) => api.patch<SeasonPrize>(`/api/compendium/prizes/${id}`, data),
  deletePrize: (id: number) => api.delete<{ ok: boolean }>(`/api/compendium/prizes/${id}`),
  drawPrize: () => api.post<SeasonPrizeTeaser>("/api/compendium/prize/draw"),
  // ""/false = снять; надеть можно только открытое уровнем. extra — частичное
  // обновление косметики 13–30 (пустое значение ключа = снять)
  updateCosmetics: (data: { badge?: boolean; title?: string; color?: string; frame?: string; extra?: Partial<CompExtra> }) =>
    api.patch<CompendiumCosmetics>("/api/compendium/cosmetics", data),
  season: () => api.get<{ season: string; rows: CompendiumSeasonRow[]; me: number }>("/api/compendium/season"),
  seasons: () => api.get<SeasonArchive[]>("/api/compendium/seasons"),
  bets: () => api.get<BetsOverview>("/api/compendium/bets"),
  // all_in: весь газ сезона одной ставкой (stake сервер берёт сам), в чат уходит объявление
  placeBet: (data: { target_id: number; market: string; side: string; line?: number; stake: number; all_in?: boolean }) =>
    api.post<{ bet: BetOut; my_gas: number; all_in?: boolean }>("/api/compendium/bets", data),
  user: (userId: number) =>
    api.get<{ user_id: number; username: string; season: string; gas: number; level: number; trophies: CompendiumTrophy[]; rank_tier: number | null; leaderboard_rank: number | null }>(
      `/api/compendium/user/${userId}`
    ),
};

// === Опросы и закрепы ===
export interface PollOptionOut {
  id: number;
  text: string;
  votes: number;
  // Кто голосовал за вариант — mine каждое устройство считает само
  voter_ids?: number[];
  mine: boolean;
  author: string | null; // у дописанных вариантов — кто добавил
}

export interface PollOut {
  id: number;
  chat_id: number;
  message_id: number | null;
  question: string;
  allow_multi: boolean;
  allow_add: boolean;
  closed: boolean;
  created_by: number;
  creator: string;
  total_voters: number;
  options: PollOptionOut[];
}

export interface PinOut {
  message_id: number;
  content: string | null;
  file_name: string | null;
  sender_username: string;
  pinned_by: number;
  pinned_at: string;
}

export const pollsApi = {
  create: (chatId: number, data: { question: string; options: string[]; allow_multi: boolean; allow_add: boolean }) =>
    api.post<PollOut>(`/api/chats/${chatId}/polls`, data),
  get: (pollId: number) => api.get<PollOut>(`/api/polls/${pollId}`),
  vote: (pollId: number, optionId: number) =>
    api.post<PollOut>(`/api/polls/${pollId}/vote`, { option_id: optionId }),
  addOption: (pollId: number, text: string) =>
    api.post<PollOut>(`/api/polls/${pollId}/options`, { text }),
  close: (pollId: number) => api.post<PollOut>(`/api/polls/${pollId}/close`),
};

export const pinsApi = {
  list: (chatId: number) => api.get<PinOut[]>(`/api/chats/${chatId}/pins`),
  pin: (chatId: number, messageId: number) =>
    api.post<PinOut[]>(`/api/chats/${chatId}/pin`, { message_id: messageId }),
  unpin: (chatId: number, messageId: number) =>
    api.delete<PinOut[]>(`/api/chats/${chatId}/pin/${messageId}`),
};

export const chatApi = {
  list: () => api.get<ChatOut[]>("/api/chats"),
  createDm: (userId: number) =>
    api.post<ChatOut>(`/api/chats/dm?target_user_id=${userId}`),
  createGroup: (name: string, memberIds: number[], allowAllWrite = true) =>
    api.post<ChatOut>("/api/chats/group", { name, member_ids: memberIds, allow_all_write: allowAllWrite }),
  addMember: (chatId: number, userId: number) =>
    api.post(`/api/chats/${chatId}/members`, { user_id: userId }),
  getMessages: (chatId: number, limit = 50, beforeId?: number) =>
    api.get<MessageOut[]>(
      `/api/chats/${chatId}/messages?limit=${limit}${beforeId ? `&before_id=${beforeId}` : ""}`
    ),
  leaveChat: (chatId: number) => api.post(`/api/chats/${chatId}/leave`),
  deleteChat: (chatId: number) => api.delete(`/api/chats/${chatId}`),
  searchMessages: (chatId: number, q: string) =>
    api.get<MessageOut[]>(`/api/chats/${chatId}/search?q=${encodeURIComponent(q)}`),
  uploadFile: (chatId: number, file: File, caption = "", mediaGroupId?: string) => {
    const form = new FormData();
    form.append("file", file);
    if (caption) form.append("caption", caption);
    if (mediaGroupId) form.append("media_group_id", mediaGroupId);
    return api.post<MessageOut>(`/api/chats/${chatId}/files`, form);
  },
  getReadStatus: (chatId: number) => api.get<Array<{ user_id: number; last_read_message_id: number }>>(`/api/chats/${chatId}/read-status`),
  getUnreadCounts: () => api.get<Record<string, number>>("/api/chats/unread/counts"),
  // {chat_id: непрочитанные упоминания меня} — чип «@ мне» и бейджи
  getMentionCounts: () => api.get<Record<string, number>>("/api/chats/mentions/counts"),
  getOnlineUsers: () => api.get<{ online_user_ids: number[] }>("/api/chats/online/users"),
  uploadGroupAvatar: (chatId: number, file: File) => {
    const form = new FormData();
    form.append("file", file);
    return api.post<ChatOut>(`/api/chats/${chatId}/avatar`, form);
  },
  stats: (chatId: number) => api.get<ChatStats>(`/api/chats/${chatId}/stats`),
  update: (chatId: number, data: { name?: string; description?: string; admin_ids?: number[]; compendium_enabled?: boolean }) =>
    api.patch<ChatOut>(`/api/chats/${chatId}`, data),
  kickMember: (chatId: number, userId: number) =>
    api.delete<ChatOut>(`/api/chats/${chatId}/members/${userId}`),
  adminDeleteOldMessages: (opts: { beforeDays?: number; beforeDate?: string }) => {
    const params = new URLSearchParams();
    if (opts.beforeDays) params.set("before_days", String(opts.beforeDays));
    if (opts.beforeDate) params.set("before_date", opts.beforeDate);
    return api.delete<{ deleted: number; before: string }>(`/api/chats/admin/messages/old?${params}`);
  },
};

export interface PokerSeatOut {
  id: number;
  user_id: number;
  username: string;
  avatar_url: string | null;
  seat_index: number;
  stack: number;
  is_active: boolean;
  reentries: number;
  gas_paid: number;
  card_back?: string | null;   // рубашка карт хозяина места (косметика ур.16)
}

export interface PokerTableOut {
  id: number;
  chat_id: number;
  created_by: number;
  status: "lobby" | "playing" | "finished";
  starting_stack: number;
  starting_small_blind: number;
  starting_big_blind: number;
  blind_increase_minutes: number;
  max_seats: number;
  /** chips — обычный на фишки; gas — «за газ ⛽»: энтри, докупки, котёл победителю */
  mode: "chips" | "gas";
  entry_gas: number;
  max_reentries: number;
  reentry_until_level: number;
  gas_pot: number;
  seats: PokerSeatOut[];
  started_at: string | null;
  finished_at: string | null;
  created_at: string;
}

/** Настройки стола — создатель задаёт при создании и правит в лобби. */
export interface PokerTableSettings {
  max_seats?: number;
  starting_stack?: number;
  starting_small_blind?: number;
  blind_increase_minutes?: number;
  mode?: "chips" | "gas";
  entry_gas?: number;
  max_reentries?: number;
  reentry_until_level?: number;
}

export interface PokerHistoryAction { user_id: number; action: string; to: number; all_in: boolean }
export interface PokerHistoryStreet { street: string; community: string[]; actions: PokerHistoryAction[] }
export interface PokerHistoryHand {
  hand_no: number;
  blinds: [number, number];
  players: Array<{ user_id: number; seat: number; stack: number }>;
  streets: PokerHistoryStreet[];
  pot: number;
  reason: string;
  winners: number[];
  winning_hand: string | null;
  community: string[];
  showdown: Array<{ user_id: number; hole: string[]; hand: string | null }>;
}
export interface PokerHistory { table_id: number; names: Record<string, string>; hands: PokerHistoryHand[] }

export interface PokerPlayerView {
  user_id: number;
  seat_index: number;
  stack: number;
  bet: number;
  has_folded: boolean;
  is_all_in: boolean;
  reentries: number;
  can_reenter: boolean;
  /** Встал из-за стола посреди турнира: место не рисуем, панели действий нет */
  left?: boolean;
  is_my_turn: boolean;
  hole: string[];
}

export interface PokerHandView {
  hand_no: number;
  button_seat: number;
  community: string[];
  pot: number;
  current_bet: number;
  min_raise: number;
  to_act_seat: number | null;
  street: "preflop" | "flop" | "turn" | "river" | "showdown" | "done";
  last_action: { user_id: number; action: string; amount: number } | null;
}

export interface PokerGameView {
  table_id: number;
  small_blind: number;
  big_blind: number;
  blind_level: number;
  next_blind_at: number;
  finished: boolean;
  winner_user_id: number | null;
  last_summary: any;
  starting_stack: number;
  mode: "chips" | "gas";
  entry_gas: number;
  gas_pot: number;
  max_reentries: number;
  reentry_until_level: number;
  /** epoch-секунды дедлайна паузы «докупись или всё» (режим за газ), иначе null */
  reentry_open_until: number | null;
  history_len: number;
  hand: PokerHandView | null;
  players: PokerPlayerView[];
}

export const dotaApi = {
  // Typing /dota in a chat -> server drops a "/dota_call" card message into
  // the chat and pushes everyone's phones.
  call: (chatId: number) => api.post<{ message_id: number }>("/api/dota/call", { chat_id: chatId }),
};

export const pokerApi = {
  list: (chatId: number) => api.get<PokerTableOut[]>(`/api/poker?chat_id=${chatId}`),
  // Где есть живые столы: {chat_id: "lobby" | "playing"} — значок в сайдбаре
  active: () => api.get<Record<string, "lobby" | "playing">>("/api/poker/active"),
  create: (chatId: number, settings: PokerTableSettings = { max_seats: 6 }) =>
    api.post<PokerTableOut>("/api/poker", { chat_id: chatId, ...settings }),
  settings: (tableId: number, patch: PokerTableSettings) =>
    api.patch<PokerTableOut>(`/api/poker/${tableId}/settings`, patch),
  join: (tableId: number) => api.post<PokerTableOut>(`/api/poker/${tableId}/join`),
  leave: (tableId: number) => api.post<PokerTableOut | null>(`/api/poker/${tableId}/leave`),
  start: (tableId: number) => api.post<PokerTableOut>(`/api/poker/${tableId}/start`),
  close: (tableId: number) => api.post<{ ok: boolean }>(`/api/poker/${tableId}/close`),
  /** Докупка в режиме «за газ» (вылетел → энтри ещё раз → стартовый стек) */
  reentry: (tableId: number) => api.post<PokerTableOut>(`/api/poker/${tableId}/reentry`),
  /** «Сыграть ещё»: новый стол с теми же настройками и людьми, старый удаляется */
  restart: (tableId: number) => api.post<PokerTableOut>(`/api/poker/${tableId}/restart`),
  history: (tableId: number) => api.get<PokerHistory>(`/api/poker/${tableId}/history`),
};

export const getFileUrl = (url: string) => `${BASE_URL}${url}`;
export default api;

// === «Ёлка» Гандолиума (декабрь): своя ёлка, коллекция игрушек, магазин за
// газ, подарки друзьям, голосование «Ёлка года», архив (api/tree.py) ===
export interface TreeOrnamentInfo {
  key: string; name: string; emoji: string;
  source: string;            // shop | quest | cat | level | title | contest
  desc: string; price?: number;
  unlocked?: boolean | null; // в каталоге: открыта ли (магазинные — null)
}
export interface TreeCollectionItem extends TreeOrnamentInfo {
  uid: string;               // экземпляр: "i<id>" у купленных/подарков, key у открытых
  gift: boolean; from_name?: string; from_id?: number; placed?: boolean;
}
export interface TreeLayoutItem {
  uid: string; key: string; x: number; y: number;   // x/y — доли области ёлки
  from_id?: number; from_name?: string; emoji?: string; name?: string;
}
export interface TreeData {
  type: string; layout: TreeLayoutItem[]; burned: boolean; archived: boolean; year: number;
  username?: string; votes?: number; updated_at?: string | null;
}
export interface TreeState {
  year: number;
  phase: "decorate" | "voting" | "burned" | "off";
  tree: TreeData;
  collection: TreeCollectionItem[];
  catalog: TreeOrnamentInfo[];
  trees: { key: string; name: string; price: number; desc: string; owned: boolean }[];
  gas: number; gift_fee: number; max_placed: number;
  vote: { open: boolean; from_day: number; voted_for: number | null };
  contest: { winner_user_id: number | null; winner_username: string | null; votes: number } | null;
}
export interface TreeGalleryRow { user_id: number; username: string; type: string; ornaments: number; burned: boolean; archived: boolean; votes?: number }
export interface TreeGallery {
  year: number; phase: TreeState["phase"]; trees: TreeGalleryRow[];
  without_tree: { user_id: number; username: string }[];
  contest: TreeState["contest"];
}
export const treeApi = {
  get: () => api.get<TreeState>("/api/compendium/tree"),
  save: (data: { tree_type?: string; layout?: { uid: string; x: number; y: number }[] }) => api.put<TreeData>("/api/compendium/tree", data),
  buy: (item: string) => api.post<{ ok: boolean; uid: string; key: string; gas: number }>("/api/compendium/tree/buy", { item }),
  gift: (to_user_id: number, key: string) => api.post<{ ok: boolean; gas: number }>("/api/compendium/tree/gift", { to_user_id, key }),
  gallery: () => api.get<TreeGallery>("/api/compendium/tree/gallery"),
  archive: () => api.get<TreeData[]>("/api/compendium/tree/archive"),
  user: (userId: number) => api.get<TreeData & { user_id: number; phase: string }>(`/api/compendium/tree/user/${userId}`),
  vote: (user_id: number) => api.post<{ ok: boolean; voted_for: number }>("/api/compendium/tree/vote", { user_id }),
};
