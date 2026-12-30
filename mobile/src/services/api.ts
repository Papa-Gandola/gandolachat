import axios, { AxiosError, AxiosInstance } from "axios";
import { Platform } from "react-native";
import * as SecureStore from "./secureStorage";

import { API_URL } from "./config";
import { logEvent } from "./logBuffer";

export interface UserOut {
  id: number;
  username: string;
  avatar_url: string | null;
  status?: string | null;
  about?: string | null;
  grammar_errors?: number;
  is_admin?: boolean;
  last_seen?: string | null;
  // Steam/Dota (Гандолиум); steam_id64 строкой — в number не влезает
  steam_id64?: string | null;
  dota_account_id?: number | null;
  dota_rank_tier?: number | null;
  dota_leaderboard_rank?: number | null;
  dota_presence_visible?: boolean;
  // Косметика Гандолиума
  comp_max_level?: number;
  comp_badge?: boolean;
  comp_title?: string | null;
  comp_color?: string | null;
  comp_frame?: string | null;
  // Косметика уровней 13–30 (октябрь 2026), см. CompExtra
  comp_extra?: CompExtra | null;
}

// Косметика уровней 13–30: сервер хранит одним JSON (users.comp_extra)
export interface CompExtra {
  badge_emoji?: string;   // ур.13 — свой значок у ника вместо ⛽
  glow?: boolean;         // ур.15 — свечение ника
  bubble?: string;        // ур.17 — цвет обводки своих сообщений
  custom_title?: string;  // ур.19 — свой титул (≤20 символов)
  star?: boolean;         // ур.30 — звезда легенды
  card_back?: string;     // ур.16 — рубашка карт в покере (из card_backs)
}

// ==== Гандолиум (компендиум) — зеркало десктопных типов ====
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
  active?: boolean;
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
  days: number;           // дней с последнего срыва (без срывов — с 1-го числа)
  slips: number[];        // номера дней месяца со срывом (10+ смертей за катку)
  today: number;
  days_in_month: number;
  games: number;
}

export interface AdventStats {
  played: number[];       // номера дней месяца с хотя бы одной каткой
  won: number[];          // дни с победой
  today: number;
  days_in_month: number;
  games: number;
}

export interface CompendiumMe {
  linked: boolean;
  cosmetics?: CompendiumCosmetics;
  season: string;
  theme?: string | null;       // "halloween" в октябре — паутина; "nonut" в ноябре — счётчик воздержания; "xmas" в декабре — адвент-календарь
  intro_version?: string;
  abstinence?: AbstinenceStats; // «Недрочабрь», рисуется при theme === "nonut"
  advent?: AdventStats;         // «Рождество»/«Новый год», рисуется при theme === "xmas" | "newyear"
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
  daily_pool?: CompendiumQuest[];
  weekly_pool?: CompendiumQuest[];
  season_quests?: CompendiumQuest[];
  team?: CompendiumQuest[];
  anti?: CompendiumQuest[];
  trophies?: CompendiumTrophy[];
  bingo?: CompendiumBingoCell[];   // «Бинго» тайных — только своё, за всё время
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
  created_at: string;
  media_group_id?: string | null;
  reactions?: Array<{ emoji: string; user_id: number }>;
  // Кружок, файл которого удалён по сроку (21 день) — клиент рисует плитку
  file_expired?: boolean;
  /** кадр-превью кружка `/uploads/circles/<uuid>.jpg` (сервер, app/circles.py) */
  poster_url?: string | null;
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

export interface TokenResponse {
  access_token: string;
  token_type: string;
  user: UserOut;
}

export interface ChatStats {
  media_count: number;
  link_count: number;
  file_count: number;
}

const TOKEN_KEY = "gandola.token";

let instance: AxiosInstance | null = null;

// The auth interceptor pulls the token from SecureStore on every request. We
// could cache it, but the win is tiny and the source-of-truth simplicity is
// worth it — token can change (login/logout/refresh) and we never get stale.
function getInstance(): AxiosInstance {
  if (instance) return instance;
  const api = axios.create({ baseURL: API_URL, timeout: 15000 });
  api.interceptors.request.use(async (config) => {
    const token = await SecureStore.getItemAsync(TOKEN_KEY);
    if (token) {
      config.headers = config.headers ?? {};
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (config.headers as any).Authorization = `Bearer ${token}`;
    }
    return config;
  });
  // Неудачные запросы — в буфер «Нашёл баг» (метод, путь, статус, detail)
  api.interceptors.response.use(
    (r) => r,
    (err: AxiosError<{ detail?: string }>) => {
      try {
        const m = (err?.config?.method || "?").toUpperCase();
        const u = err?.config?.url || "?";
        const st = err?.response?.status ?? err?.code ?? "ERR";
        logEvent(`api ${m} ${u} → ${st}`, err?.response?.data?.detail);
      } catch { /* лог не должен ломать ошибку */ }
      return Promise.reject(err);
    },
  );
  instance = api;
  return api;
}

// Human-friendly error text for UI banners. FastAPI returns { detail: "..." }
// on 4xx/5xx; surface that, falling back to a generic message.
export function apiErrorMessage(err: unknown): string {
  if (axios.isAxiosError(err)) {
    const ax = err as AxiosError<{ detail?: string }>;
    if (ax.response?.data?.detail) return ax.response.data.detail;
    if (ax.code === "ECONNABORTED") return "Сервер не отвечает";
    if (!ax.response) return "Нет связи с сервером";
    return `Ошибка ${ax.response.status}`;
  }
  if (err instanceof Error && err.message) return err.message;
  return "Неизвестная ошибка";
}

export const authApi = {
  register: (username: string, password: string) =>
    getInstance().post<{ status?: string; message?: string } | TokenResponse>("/api/auth/register", {
      username,
      password,
    }),
  login: (username: string, password: string) =>
    getInstance().post<TokenResponse>("/api/auth/login", { username, password }),
  changePassword: (oldPassword: string, newPassword: string) =>
    getInstance().post("/api/auth/change-password", { old_password: oldPassword, new_password: newPassword }),
  getPendingUsers: () =>
    getInstance().get<{ id: number; username: string; created_at: string }[]>("/api/auth/pending-users"),
  approveUser: (userId: number) => getInstance().post(`/api/auth/approve-user/${userId}`),
  rejectUser: (userId: number) => getInstance().post(`/api/auth/reject-user/${userId}`),
};

export const userApi = {
  me: () => getInstance().get<TokenResponse>("/api/users/me"),
  // «Нашёл баг»: описание + хвост логов → файл в ЛС админу (services/logBuffer.ts)
  sendBugReport: (data: { note: string; log: string; meta: Record<string, unknown> }) =>
    getInstance().post<{ ok: boolean; chat_ids: number[]; file_name: string }>("/api/users/bug-report", data),
  getUser: (userId: number) => getInstance().get<UserOut>(`/api/users/${userId}`),
  search: (q: string) => getInstance().get<UserOut[]>(`/api/users/search?q=${encodeURIComponent(q)}`),
  updateProfile: (data: { username?: string; status?: string; about?: string; dota_presence_visible?: boolean }) =>
    getInstance().patch<UserOut>("/api/users/me", data),
  // Steam/Dota: ссылка на профиль, steamID64 или Friend ID из Доты
  linkSteam: (input: string) => getInstance().post<UserOut>("/api/users/me/steam", { input }),
  unlinkSteam: () => getInstance().delete<UserOut>("/api/users/me/steam"),
  refreshSteam: () => getInstance().post<UserOut>("/api/users/me/steam/refresh"),
  registerPushToken: (token: string, platform = "android") =>
    getInstance().post("/api/users/push-token", { token, platform }),
  unregisterPushToken: (token: string) =>
    getInstance().delete("/api/users/push-token", { data: { token } }),
  // Web Push (PWA/айфоны)
  webPushKey: () => getInstance().get<{ key: string }>("/api/users/web-push/key"),
  registerWebPush: (sub: { endpoint: string; keys: { p256dh: string; auth: string } }) =>
    getInstance().post("/api/users/web-push", sub),
  unregisterWebPush: (endpoint: string) =>
    getInstance().delete("/api/users/web-push", { data: { endpoint, keys: {} } }),
  // Аватар — через XMLHttpRequest, как все файлы (см. uploadFileImpl): с SDK 57
  // подменённый fetch не принимает RN-часть {uri, name, type} —
  // «Unsupported FormDataPart implementation», на телефоне «не могу поставить
  // аву» (хозяин 14.12; голосовые на этом же ловили в 0.9.0).
  uploadAvatar: async (file: { uri: string; name: string; type: string }): Promise<UserOut> => {
    const token = await SecureStore.getItemAsync(TOKEN_KEY);
    const form = new FormData();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    form.append("file", file as any);
    return xhrUpload<UserOut>(`${API_URL}/api/users/avatar`, form, token);
  },
};

export const chatApi = {
  list: () => getInstance().get<ChatOut[]>("/api/chats"),
  createDm: (userId: number) =>
    getInstance().post<ChatOut>(`/api/chats/dm?target_user_id=${userId}`),
  createGroup: (name: string, memberIds: number[], allowAllWrite = true) =>
    getInstance().post<ChatOut>("/api/chats/group", {
      name,
      member_ids: memberIds,
      allow_all_write: allowAllWrite,
    }),
  update: (chatId: number, data: { name?: string; description?: string; admin_ids?: number[] }) =>
    getInstance().patch<ChatOut>(`/api/chats/${chatId}`, data),
  addMember: (chatId: number, userId: number) =>
    getInstance().post(`/api/chats/${chatId}/members`, { user_id: userId }),
  kickMember: (chatId: number, userId: number) =>
    getInstance().delete<ChatOut>(`/api/chats/${chatId}/members/${userId}`),
  leaveChat: (chatId: number) => getInstance().post(`/api/chats/${chatId}/leave`),
  deleteChat: (chatId: number) => getInstance().delete(`/api/chats/${chatId}`),
  adminDeleteOldMessages: (beforeDays: number) =>
    getInstance().delete<{ deleted: number; before: string }>(`/api/chats/admin/messages/old?before_days=${beforeDays}`),
  stats: (chatId: number) => getInstance().get<ChatStats>(`/api/chats/${chatId}/stats`),
  // Аватар группы — тоже XHR, а не fetch (см. userApi.uploadAvatar)
  uploadGroupAvatar: async (chatId: number, file: { uri: string; name: string; type: string }): Promise<ChatOut> => {
    const token = await SecureStore.getItemAsync(TOKEN_KEY);
    const form = new FormData();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    form.append("file", file as any);
    return xhrUpload<ChatOut>(`${API_URL}/api/chats/${chatId}/avatar`, form, token);
  },
  getMessages: (chatId: number, limit = 50, beforeId?: number) => {
    const params = new URLSearchParams({ limit: String(limit) });
    if (beforeId) params.append("before_id", String(beforeId));
    return getInstance().get<MessageOut[]>(`/api/chats/${chatId}/messages?${params}`);
  },
  getUnreadCounts: () => getInstance().get<Record<string, number>>("/api/chats/unread/counts"),
  // {chat_id: непрочитанные упоминания меня} — бейдж «@» в списке чатов
  getMentionCounts: () => getInstance().get<Record<string, number>>("/api/chats/mentions/counts"),
  getOnlineUsers: () => getInstance().get<{ online_user_ids: number[] }>("/api/chats/online/users"),
  getReadStatus: (chatId: number) =>
    getInstance().get<Array<{ user_id: number; last_read_message_id: number | null }>>(
      `/api/chats/${chatId}/read-status`,
    ),
  uploadFile: uploadFileImpl,
};

/** POST multipart через XMLHttpRequest (см. комментарий в uploadFile).
 *  Ошибку сервера разворачиваем в её `detail`, сетевой сбой — в
 *  «Network request failed», чтобы вызывающий ретраил только его. */
function xhrUpload<T = MessageOut>(url: string, form: FormData, token: string | null): Promise<T> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url);
    if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    xhr.onload = () => {
      const raw = typeof xhr.response === "string" ? xhr.response : xhr.responseText;
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(raw) as T);
        } catch {
          reject(new Error("Сервер вернул не JSON"));
        }
        return;
      }
      let detail = `Ошибка ${xhr.status}`;
      try {
        const body = JSON.parse(raw) as { detail?: string };
        if (body.detail) detail = body.detail;
      } catch {
        // non-JSON error body
      }
      reject(new Error(detail));
    };
    xhr.onerror = () => reject(new Error("Network request failed"));
    xhr.ontimeout = () => reject(new Error("Network request failed"));
    xhr.send(form as unknown as Document);
  });
}

async function uploadFileImpl(
  chatId: number,
  file: { uri: string; name: string; type: string; blob?: Blob },
  caption = "",
  mediaGroupId?: string,
): Promise<MessageOut> {
    // Multipart НЕ через fetch и НЕ через axios.
    //
    // axios на RN регулярно падал «Network request failed» на файловых
    // частях. А с Expo SDK 54+ глобальный fetch — СВОЙ (expo/winter): он
    // умеет только строки, Blob и File, а RN-часть `{uri, name, type}`
    // отвергает с «Unsupported FormDataPart implementation» (ровно эта
    // ошибка и вылезала на голосовых в 0.9.0). Плюс он собирает всё тело
    // в памяти JS — для видео до 50 МБ это заведомо плохо.
    //
    // XMLHttpRequest остаётся РОДНОЙ реализацией React Native: нативный
    // NetworkingModule сам стримит файл с диска по uri. Поэтому грузим им.
    const token = await SecureStore.getItemAsync(TOKEN_KEY);
    const params: string[] = [];
    if (caption) params.push(`caption=${encodeURIComponent(caption)}`);
    if (mediaGroupId) params.push(`media_group_id=${encodeURIComponent(mediaGroupId)}`);
    const qs = params.length ? `?${params.join("&")}` : "";
    const url = `${API_URL}/api/chats/${chatId}/files${qs}`;

    // RN's multipart upload over cleartext HTTP is occasionally flaky and
    // fails with "Network request failed" before the request completes —
    // retry a couple of times with a short backoff. Each attempt rebuilds the
    // FormData since a body can't be reused.
    let lastErr: unknown;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const form = new FormData();
        if (Platform.OS === "web") {
          // Браузерный FormData RN-часть {uri, name, type} не понимает
          // (append превращает объект в строку) — кладём настоящий Blob:
          // переданный (кружок из MediaRecorder) или скачанный по blob:/data:
          // uri (голосовое из expo-audio, фото из ImagePicker).
          const blob = file.blob ?? (await (await fetch(file.uri)).blob());
          form.append("file", blob, file.name);
        } else {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          form.append("file", file as any);
        }
        if (caption) form.append("caption", caption);
        if (mediaGroupId) form.append("media_group_id", mediaGroupId);
        return await xhrUpload(url, form, token);
      } catch (err) {
        lastErr = err;
        // Only retry transient network failures, not server-side rejections.
        const msg = err instanceof Error ? err.message : "";
        if (!/network request failed/i.test(msg)) throw err;
        await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
      }
    }
  throw lastErr;
}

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

export interface PokerHandSummary {
  winner_user_ids: number[];
  winning_hand?: string | null;
  pot: number;
  reason: string;
  community: string[];
  showdown: { user_id: number; hole: string[]; hand: string }[];
}

export interface PokerGameView {
  table_id: number;
  small_blind: number;
  big_blind: number;
  blind_level: number;
  next_blind_at: number;
  finished: boolean;
  winner_user_id: number | null;
  last_summary: PokerHandSummary | null;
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

export const pokerApi = {
  list: (chatId: number) => getInstance().get<PokerTableOut[]>(`/api/poker?chat_id=${chatId}`),
  create: (chatId: number, settings: PokerTableSettings = { max_seats: 6 }) =>
    getInstance().post<PokerTableOut>("/api/poker", { chat_id: chatId, ...settings }),
  settings: (tableId: number, patch: PokerTableSettings) =>
    getInstance().patch<PokerTableOut>(`/api/poker/${tableId}/settings`, patch),
  join: (tableId: number) => getInstance().post<PokerTableOut>(`/api/poker/${tableId}/join`),
  leave: (tableId: number) => getInstance().post<PokerTableOut | null>(`/api/poker/${tableId}/leave`),
  start: (tableId: number) => getInstance().post<PokerTableOut>(`/api/poker/${tableId}/start`),
  close: (tableId: number) => getInstance().post<{ ok: boolean }>(`/api/poker/${tableId}/close`),
  /** Докупка в режиме «за газ» (вылетел → энтри ещё раз → стартовый стек) */
  reentry: (tableId: number) => getInstance().post<PokerTableOut>(`/api/poker/${tableId}/reentry`),
  /** «Сыграть ещё»: новый стол с теми же настройками и людьми, старый удаляется */
  restart: (tableId: number) => getInstance().post<PokerTableOut>(`/api/poker/${tableId}/restart`),
  history: (tableId: number) => getInstance().get<PokerHistory>(`/api/poker/${tableId}/history`),
};

export const notesApi = {
  open: () => getInstance().get<ChatOut>("/api/chats/notes"),
  createReminder: (text: string, remindAtIso: string) =>
    getInstance().post<ReminderOut & { message_id: number; chat_id: number }>("/api/notes/reminders", {
      text,
      remind_at: remindAtIso,
    }),
  listReminders: () => getInstance().get<ReminderOut[]>("/api/notes/reminders"),
  cancelReminder: (id: number) => getInstance().delete(`/api/notes/reminders/${id}`),
};

// === Ставки Гандолиума ===
export interface BetOut {
  id: number;
  bettor_id: number;
  bettor: string;
  target_id: number;
  target: string;
  market: string;
  side: string;
  line: number;
  label: string;
  stake: number;
  status: string;
  progress: number;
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
  kda_line: number;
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

// === Опросы и закрепы ===
export interface PollOptionOut {
  id: number;
  text: string;
  votes: number;
  // Кто голосовал за вариант — mine каждое устройство считает само
  voter_ids?: number[];
  mine: boolean;
  author: string | null;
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
    getInstance().post<PollOut>(`/api/chats/${chatId}/polls`, data),
  get: (pollId: number) => getInstance().get<PollOut>(`/api/polls/${pollId}`),
  vote: (pollId: number, optionId: number) =>
    getInstance().post<PollOut>(`/api/polls/${pollId}/vote`, { option_id: optionId }),
  addOption: (pollId: number, text: string) =>
    getInstance().post<PollOut>(`/api/polls/${pollId}/options`, { text }),
  close: (pollId: number) => getInstance().post<PollOut>(`/api/polls/${pollId}/close`),
};

export const pinsApi = {
  list: (chatId: number) => getInstance().get<PinOut[]>(`/api/chats/${chatId}/pins`),
  pin: (chatId: number, messageId: number) =>
    getInstance().post<PinOut[]>(`/api/chats/${chatId}/pin`, { message_id: messageId }),
  unpin: (chatId: number, messageId: number) =>
    getInstance().delete<PinOut[]>(`/api/chats/${chatId}/pin/${messageId}`),
};

/** Тизер приза сезона: до финала — только открытые подсказки, после — название и чемпион. */
export interface SeasonPrizeTeaser {
  season: string;
  drawn: boolean;
  revealed: boolean;
  hints: string[];
  hints_total: number;
  next_hint_day: number | null;
  title: string | null;
  winner: string | null;
  last: { season: string; title: string; winner: string | null } | null;
}

export const compendiumApi = {
  me: () => getInstance().get<CompendiumMe>("/api/compendium/me"),
  prize: () => getInstance().get<SeasonPrizeTeaser>("/api/compendium/prize"),
  season: () =>
    getInstance().get<{ season: string; rows: CompendiumSeasonRow[]; me: number }>("/api/compendium/season"),
  seasons: () => getInstance().get<SeasonArchive[]>("/api/compendium/seasons"),
  bets: () => getInstance().get<BetsOverview>("/api/compendium/bets"),
  // all_in: весь газ сезона одной ставкой (stake сервер берёт сам), в чат уходит объявление
  placeBet: (data: { target_id: number; market: string; side: string; line?: number; stake: number; all_in?: boolean }) =>
    getInstance().post<{ bet: BetOut; my_gas: number; all_in?: boolean }>("/api/compendium/bets", data),
  user: (userId: number) =>
    getInstance().get<{
      user_id: number;
      username: string;
      season: string;
      gas: number;
      level: number;
      trophies: CompendiumTrophy[];
      rank_tier: number | null;
      leaderboard_rank: number | null;
    }>(`/api/compendium/user/${userId}`),
  // ""/false = снять; надеть можно только открытое уровнем
  updateCosmetics: (data: { badge?: boolean; title?: string; color?: string; frame?: string; extra?: Partial<CompExtra> }) =>
    getInstance().patch<CompendiumCosmetics>("/api/compendium/cosmetics", data),
};

// === «Ёлка» Гандолиума (декабрь): своя ёлка, коллекция, магазин за газ,
// подарки, голосование «Ёлка года», архив (api/tree.py) ===
export interface TreeOrnamentInfo {
  key: string; name: string; emoji: string; source: string; desc: string; price?: number; unlocked?: boolean | null;
}
export interface TreeCollectionItem extends TreeOrnamentInfo {
  uid: string; gift: boolean; from_name?: string; from_id?: number; placed?: boolean;
}
export interface TreeLayoutItem {
  uid: string; key: string; x: number; y: number; from_id?: number; from_name?: string; emoji?: string; name?: string;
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
  get: () => getInstance().get<TreeState>("/api/compendium/tree"),
  save: (data: { tree_type?: string; layout?: { uid: string; x: number; y: number }[] }) => getInstance().put<TreeData>("/api/compendium/tree", data),
  buy: (item: string) => getInstance().post<{ ok: boolean; uid: string; key: string; gas: number }>("/api/compendium/tree/buy", { item }),
  gift: (to_user_id: number, key: string) => getInstance().post<{ ok: boolean; gas: number }>("/api/compendium/tree/gift", { to_user_id, key }),
  gallery: () => getInstance().get<TreeGallery>("/api/compendium/tree/gallery"),
  archive: () => getInstance().get<TreeData[]>("/api/compendium/tree/archive"),
  user: (userId: number) => getInstance().get<TreeData & { user_id: number; phase: string }>(`/api/compendium/tree/user/${userId}`),
  vote: (user_id: number) => getInstance().post<{ ok: boolean; voted_for: number }>("/api/compendium/tree/vote", { user_id }),
};
