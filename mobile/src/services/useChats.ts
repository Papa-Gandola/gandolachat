import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { ChatRowData } from "../components/ChatRow";
import { apiErrorMessage, chatApi, ChatOut } from "./api";
import { useAuth } from "./AuthContext";
import { dismissChatNotifications, pruneReadNotifications } from "./notifications";
import { publishCounts } from "../v2/shellStore";
import { wsService } from "./ws";

// Deterministic palette per chat id — same chat keeps the same avatar tint
// across sessions. Matches the desktop client's approach informally.
const PALETTE = [
  "#ef5350",
  "#7c4dff",
  "#ffa726",
  "#26a69a",
  "#ec407a",
  "#5c6bc0",
  "#ff7043",
  "#8d6e63",
  "#3949ab",
  "#66bb6a",
];

function colorFor(id: number): string {
  return PALETTE[id % PALETTE.length];
}

// Служебные маркеры → человеческое превью (иначе в списке чатов светился бы
// сырой "/quest_card {json}" от поллера Гандолиума). Зеркало десктопного
// client/src/renderer/services/markers.ts.
// Превью файлового сообщения в списке чатов — как markers.ts на десктопе
// (голосовое/фото/видео — словом, остальное — именем файла).
export function filePreview(name: string): string {
  if (/^voice_\d+\./i.test(name)) return "🎤 Голосовое";
  if (/^circle_\d+\./i.test(name)) return "🎬 Кружок";
  if (/\.(jpe?g|png|gif|webp|bmp|heic)$/i.test(name)) return "🖼 Фото";
  if (/\.(mp4|mov|m4v|webm|mkv|3gp)$/i.test(name)) return "🎬 Видео";
  return `📎 ${name}`;
}

export function markerPreview(content: string): string | null {
  if (content.startsWith("/quest_card ")) {
    try {
      const p = JSON.parse(content.slice(12));
      if (p.kind === "season_final") return `🏆 Итоги сезона: чемпион — ${p.podium?.[0]?.username ?? "?"}`;
      if (p.kind === "bet_result") return `🎲 Ставки: катка ${p.target ?? "?"}`;
      if (p.kind === "week_recap") return "📅 Итоги недели";
      if (p.special === "rampage") return `🚨 РАМПАГА: ${p.username}!`;
      if (p.special === "fullstack") return "🏆 СТАК ПОБЕДИЛ";
      if (p.kind === "anti") return `💀 Прожарка: ${p.username}`;
      if (p.kind === "team") return `🤝 ${(p.who || p.names || []).join(" + ")}`;
      return `⛽ ${p.username} закрыл задание`;
    } catch {
      return "⛽ Компендиум";
    }
  }
  if (content === "/dota_call") return "⚔️ Газуем в дотан";
  if (/^\/poll \d+$/.test(content)) return "📊 Опрос";
  if (content.startsWith("/reminder ")) return "⏰ Напоминание";
  if (/^\/poker_table \d+$/.test(content)) return "🃏 Покерный стол";
  if (/^\/call_record (completed|missed|declined|cancelled)\|/.test(content)) return "📞 Звонок";
  return null;
}

function letterFor(name: string | null): string {
  if (!name) return "?";
  const first = name.trim()[0] ?? "?";
  return first.toUpperCase();
}

function formatTs(iso: string | undefined | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  if (sameDay) {
    return `${d.getHours().toString().padStart(2, "0")}:${d.getMinutes().toString().padStart(2, "0")}`;
  }
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return "вчера";
  return `${d.getDate()}.${(d.getMonth() + 1).toString().padStart(2, "0")}`;
}

interface ChatsState {
  chats: ChatRowData[];
  raw: ChatOut[];
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
}

export function useChats(): ChatsState {
  const { user, token } = useAuth();
  const [raw, setRaw] = useState<ChatOut[]>([]);
  const [unread, setUnread] = useState<Record<string, number>>({});
  // Непрочитанные упоминания меня (`@ник`, `@все`, ответы мне) по чатам
  const [mentions, setMentions] = useState<Record<string, number>>({});
  const [online, setOnline] = useState<Set<number>>(new Set());
  const [typingChats, setTypingChats] = useState<Set<number>>(new Set());
  const typingTimersRef = useRef<Map<number, ReturnType<typeof setTimeout>>>(new Map());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const doRefresh = useCallback(async (silent: boolean) => {
    if (!user) return;
    // `silent` skips toggling `loading`. WS-driven background refreshes use
    // it so the chats list doesn't flash its pull-to-refresh spinner every
    // time a friend sends a message — the user already sees the chat row
    // update with the new last-message text, no need to also draw a loader.
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    // allSettled so one failing endpoint (e.g. unread counts) doesn't wipe out
    // the chat list or online status.
    const [chatsRes, unreadRes, onlineRes, mentionRes] = await Promise.allSettled([
      chatApi.list(),
      chatApi.getUnreadCounts(),
      chatApi.getOnlineUsers(),
      chatApi.getMentionCounts(),
    ]);
    if (mentionRes.status === "fulfilled") setMentions(mentionRes.value.data);
    if (chatsRes.status === "fulfilled") setRaw(chatsRes.value.data);
    else if (!silent) setError(apiErrorMessage(chatsRes.reason));
    if (unreadRes.status === "fulfilled") {
      setUnread(unreadRes.value.data);
      // Уведомления чатов, прочитанных с другого устройства, пока нас не
      // было (холодный старт, возврат из фона → _ws_open) — снимаем.
      void pruneReadNotifications(unreadRes.value.data);
    }
    if (onlineRes.status === "fulfilled") setOnline(new Set(onlineRes.value.data.online_user_ids));
    if (!silent) setLoading(false);
  }, [user]);

  // User-initiated refresh (pull-to-refresh, first mount) — shows the spinner.
  const refresh = useCallback(() => doRefresh(false), [doRefresh]);
  // Background refresh triggered by WS events — never shows the spinner.
  const refreshSilent = useCallback(() => doRefresh(true), [doRefresh]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // Live updates via WebSocket — refresh the chat list on any event that
  // could change it. Cheap because /api/chats is paginated server-side.
  useEffect(() => {
    if (!token) return;
    const onNewChat = () => refreshSilent();
    const onMessage = () => refreshSilent();
    const onChatUpdated = () => refreshSilent();
    const onChatDeleted = () => refreshSilent();
    const onUserOnline = (data: Record<string, unknown>) => {
      const uid = data.user_id as number | undefined;
      if (typeof uid === "number") setOnline((prev) => new Set(prev).add(uid));
    };
    const onUserOffline = (data: Record<string, unknown>) => {
      const uid = data.user_id as number | undefined;
      if (typeof uid === "number")
        setOnline((prev) => {
          const next = new Set(prev);
          next.delete(uid);
          return next;
        });
    };
    // On (re)connect, re-pull the online snapshot — WS-only tracking would
    // miss friends who were already online before we connected.
    const onWsOpen = () => refreshSilent();
    const clearTyping = (cid: number) => {
      const t = typingTimersRef.current.get(cid);
      if (t) { clearTimeout(t); typingTimersRef.current.delete(cid); }
      setTypingChats((prev) => {
        if (!prev.has(cid)) return prev;
        const next = new Set(prev);
        next.delete(cid);
        return next;
      });
    };
    const onTyping = (data: Record<string, unknown>) => {
      const cid = data.chat_id as number | undefined;
      const uid = data.user_id as number | undefined;
      if (typeof cid !== "number" || uid === user?.id) return;
      setTypingChats((prev) => prev.has(cid) ? prev : new Set(prev).add(cid));
      const existing = typingTimersRef.current.get(cid);
      if (existing) clearTimeout(existing);
      typingTimersRef.current.set(cid, setTimeout(() => clearTyping(cid), 4000));
    };
    // A real message means typing has ended — drop the indicator immediately.
    const onMessageClearTyping = (data: Record<string, unknown>) => {
      const cid = data.chat_id as number | undefined;
      if (typeof cid === "number") clearTyping(cid);
    };
    // Прочитал на другом своём устройстве (комп) — сервер бродкастит
    // message_read и нашим сокетам; гасим бейдж (зеркало десктопного фикса)
    const onReadSync = (m: { user_id?: number; chat_id?: number }) => {
      if (m?.user_id === user?.id && m?.chat_id) {
        setUnread((prev) =>
          prev[String(m.chat_id)] ? { ...prev, [String(m.chat_id)]: 0 } : prev,
        );
        setMentions((prev) =>
          prev[String(m.chat_id)] ? { ...prev, [String(m.chat_id)]: 0 } : prev,
        );
        // …и уведомление этого чата в шторке (прочитали на компе — или тут)
        void dismissChatNotifications(Number(m.chat_id));
      }
    };
    wsService.on("message_read", onReadSync);
    wsService.on("new_chat", onNewChat);
    wsService.on("message", onMessage);
    wsService.on("message", onMessageClearTyping);
    wsService.on("typing", onTyping);
    wsService.on("chat_updated", onChatUpdated);
    wsService.on("chat_deleted", onChatDeleted);
    wsService.on("user_online", onUserOnline);
    wsService.on("user_offline", onUserOffline);
    wsService.on("_ws_open", onWsOpen);
    // cleanup ниже снимает и onReadSync
    return () => {
      typingTimersRef.current.forEach((t) => clearTimeout(t));
      typingTimersRef.current.clear();
      wsService.off("message_read", onReadSync);
      wsService.off("typing", onTyping);
      wsService.off("message", onMessageClearTyping);
      wsService.off("new_chat", onNewChat);
      wsService.off("message", onMessage);
      wsService.off("chat_updated", onChatUpdated);
      wsService.off("chat_deleted", onChatDeleted);
      wsService.off("user_online", onUserOnline);
      wsService.off("user_offline", onUserOffline);
      wsService.off("_ws_open", onWsOpen);
    };
  }, [token, refreshSilent]);

  // Transform raw API chats → flat rows the ChatRow component expects,
  // sorted by most recent activity (newest message first) so a chat you just
  // wrote in jumps to the top.
  const chats = useMemo<ChatRowData[]>(() => {
    if (!user) return [];
    const activityTs = (c: ChatOut): number => {
      const iso = c.last_message?.created_at;
      const t = iso ? new Date(iso).getTime() : NaN;
      return Number.isNaN(t) ? 0 : t;
    };
    const sorted = [...raw].sort((a, b) => activityTs(b) - activityTs(a));
    return sorted.map((c) => {
      const isGroup = c.is_group;
      // For a DM the row should display the OTHER participant — not "Pavel ↔
      // Marina", just "Marina". For groups, show the group name.
      const counterpart = isGroup ? null : c.members.find((m) => m.id !== user.id) ?? c.members[0];
      // «Заметки» — ЛС без собеседника: без этой ветки чат назывался бы
      // именем самого юзера.
      const displayName = c.is_notes
        ? c.name ?? "Заметки"
        : isGroup
          ? c.name ?? "Группа"
          : counterpart?.username ?? "Без имени";
      const isOnline = !isGroup && counterpart ? online.has(counterpart.id) : false;
      const avatarUrl = isGroup ? c.avatar_url ?? null : counterpart?.avatar_url ?? null;
      const last = c.last_message;
      const lastText = last?.content
        ? (markerPreview(last.content) ?? last.content)
        : last?.file_name
          ? filePreview(last.file_name)
          : "";
      const senderPrefix =
        isGroup && last && last.sender_id !== user.id && last.sender_username
          ? `${last.sender_username}: `
          : "";
      return {
        id: String(c.id),
        name: displayName,
        letter: letterFor(displayName),
        color: colorFor(counterpart?.id ?? c.id),
        last: senderPrefix + lastText,
        ts: formatTs(last?.created_at),
        unread: unread[String(c.id)] ?? 0,
        mentioned: (mentions[String(c.id)] ?? 0) > 0,
        // Заметки — «сам с собой»: без зелёной точки, своего аватара и
        // peerId (иначе шапка открывала бы собственный профиль).
        online: c.is_notes ? false : isOnline,
        group: isGroup,
        peerId: c.is_notes ? undefined : counterpart?.id,
        avatarUrl: c.is_notes ? null : avatarUrl,
        createdBy: c.created_by,
        allowAllWrite: c.allow_all_write,
        isNotes: !!c.is_notes,
        typing: typingChats.has(c.id),
      };
    });
  }, [raw, user, unread, mentions, online, typingChats]);

  // Суммы для таб-бара нового интерфейса (бейдж «Чаты»)
  useEffect(() => {
    publishCounts(
      chats.reduce((n, c) => n + (c.unread ?? 0), 0),
      chats.reduce((n, c) => n + (c.mentioned ? 1 : 0), 0),
    );
  }, [chats]);

  return { chats, raw, loading, error, refresh };
}
