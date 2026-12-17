import React, { useEffect, useState } from "react";
import { ChatOut, UserOut, chatApi, authApi, pokerApi } from "../services/api";
import { wsService } from "../services/ws";

// Данные сайдбара, общие для классического Sidebar и V2Sidebar (15.12):
// непрочитанные, онлайн, созвоны, столы, заявки админу, статус
// автообновления, бейдж на таскбаре и точка в трее. Вынесено из Sidebar.tsx
// один в один — поведение классики не менялось.
export function useSidebarData({ currentUser, activeChatId }: { currentUser: UserOut; activeChatId: number | null }) {
  const isAdmin = !!currentUser.is_admin;
  const [pendingUsers, setPendingUsers] = useState<Array<{ id: number; username: string; created_at: string }>>([]);
  const [updateStatus, setUpdateStatus] = useState<string | null>(null);
  const [updatePercent, setUpdatePercent] = useState(0);
  const [showUpdateBanner, setShowUpdateBanner] = useState(false);
  const [isDebInstall, setIsDebInstall] = useState(false);
  const [onlineUsers, setOnlineUsers] = useState<Set<number>>(new Set());
  const [unread, setUnread] = useState<Map<number, number>>(new Map());
  // Непрочитанные упоминания меня по чатам (`@ник`, `@все`, ответы мне):
  // снимок с сервера + инкремент по WS, сброс по своему message_read
  const [mentions, setMentions] = useState<Map<number, number>>(new Map());
  const [activeCalls, setActiveCalls] = useState<Set<number>>(new Set());
  // Чаты с живыми столами (GET /api/poker/active + рефетч по poker_table_*)
  const [pokerChats, setPokerChats] = useState<Map<number, "lobby" | "playing">>(new Map());

  useEffect(() => {
    const electron = (window as any).electron;
    electron?.isDebInstall?.().then((v: boolean) => setIsDebInstall(v));
    if (electron?.onUpdateStatus) {
      electron.onUpdateStatus((status: string, info?: any) => {
        setUpdateStatus(status);
        if (status === "downloading") setUpdatePercent(info?.percent || 0);
        if (status === "not-available") {
          setShowUpdateBanner(true);
          setTimeout(() => setShowUpdateBanner(false), 3000);
        }
      });
    }
  }, []);

  useEffect(() => {
    chatApi.getOnlineUsers().then((res) => setOnlineUsers(new Set(res.data.online_user_ids)));
    if (isAdmin) {
      authApi.getPendingUsers().then((res) => setPendingUsers(res.data)).catch(() => {});
    }

    const onPending = (data: any) => {
      setPendingUsers((prev) => {
        if (prev.some((p) => p.id === data.id)) return prev;
        return [...prev, { id: data.id, username: data.username, created_at: data.created_at }];
      });
    };
    if (isAdmin) wsService.on("new_pending_user", onPending);
    const loadMentions = () => chatApi.getMentionCounts().then((res) => {
      const m = new Map<number, number>();
      Object.entries(res.data).forEach(([k, v]) => {
        const id = Number(k);
        if (id === activeChatId && document.hasFocus()) return;
        if (v > 0) m.set(id, v);
      });
      setMentions(m);
    }).catch(() => {});
    loadMentions();
    wsService.on("_ws_open", loadMentions);
    chatApi.getUnreadCounts().then((res) => {
      const m = new Map<number, number>();
      Object.entries(res.data).forEach(([k, v]) => {
        const id = Number(k);
        if (id === activeChatId && document.hasFocus()) return;
        m.set(id, v);
      });
      setUnread(m);
    }).catch(() => {});

    const onOnline = (data: any) => setOnlineUsers((prev) => new Set([...prev, data.user_id]));
    const onOffline = (data: any) => setOnlineUsers((prev) => { const n = new Set(prev); n.delete(data.user_id); return n; });
    const onMsg = (data: any) => {
      // reminder_fired — «своё» сообщение-будильник из Заметок: бейдж нужен.
      const notify = data.sender_id !== currentUser.id || data.reminder_fired;
      if (notify && (data.chat_id !== activeChatId || !document.hasFocus())) {
        setUnread((prev) => new Map(prev).set(data.chat_id, (prev.get(data.chat_id) || 0) + 1));
        if (data.sender_id !== currentUser.id && Array.isArray(data.mentions) && data.mentions.includes(currentUser.id)) {
          setMentions((prev) => new Map(prev).set(data.chat_id, (prev.get(data.chat_id) || 0) + 1));
        }
      }
    };

    // call_active теперь несёт СПИСОК участников, и пустой список = звонок
    // кончился. Раньше значок зажигался на любой call_active — и пустой
    // «финальный» тут же возвращал LIVE после call_end, навсегда.
    const onCallActive = (data: any) => {
      const parts: unknown[] = Array.isArray(data.participants) ? data.participants : [];
      setActiveCalls((prev) => {
        const n = new Set(prev);
        if (parts.length === 0) n.delete(data.chat_id);
        else n.add(data.chat_id);
        return n;
      });
    };
    const onCallEnd = (data: any) => setActiveCalls((prev) => { const n = new Set(prev); n.delete(data.chat_id); return n; });

    // Значок стола у чата: снимок при коннекте + рефетч на любое событие
    // столов (их единицы в день — дешевле, чем считать «остались ли ещё
    // столы» по каждому updated/removed).
    const refetchPoker = () => {
      pokerApi.active()
        .then((res) => {
          const m = new Map<number, "lobby" | "playing">();
          Object.entries(res.data || {}).forEach(([id, st]) => m.set(Number(id), st));
          setPokerChats(m);
        })
        .catch(() => {});
    };
    refetchPoker();
    wsService.on("_ws_open", refetchPoker);
    wsService.on("poker_table_created", refetchPoker);
    wsService.on("poker_table_updated", refetchPoker);
    wsService.on("poker_table_removed", refetchPoker);

    // Прочитал на ДРУГОМ своём устройстве (телефон) — сервер бродкастит
    // message_read и нашим сокетам; гасим бейдж, иначе «непрочитанное» висит
    const onReadSync = (m: any) => {
      if (m?.user_id === currentUser.id && m?.chat_id) {
        setUnread((prev) => {
          if (!prev.get(m.chat_id)) return prev;
          const n = new Map(prev);
          n.set(m.chat_id, 0);
          return n;
        });
        setMentions((prev) => {
          if (!prev.get(m.chat_id)) return prev;
          const n = new Map(prev);
          n.delete(m.chat_id);
          return n;
        });
      }
    };
    wsService.on("message_read", onReadSync);
    wsService.on("user_online", onOnline);
    wsService.on("user_offline", onOffline);
    wsService.on("message", onMsg);
    wsService.on("call_active", onCallActive);
    wsService.on("call_end", onCallEnd);
    return () => {
      wsService.off("message_read", onReadSync);
      wsService.off("user_online", onOnline);
      wsService.off("user_offline", onOffline);
      wsService.off("message", onMsg);
      wsService.off("call_active", onCallActive);
      wsService.off("call_end", onCallEnd);
      wsService.off("_ws_open", refetchPoker);
      wsService.off("_ws_open", loadMentions);
      wsService.off("poker_table_created", refetchPoker);
      wsService.off("poker_table_updated", refetchPoker);
      wsService.off("poker_table_removed", refetchPoker);
      if (isAdmin) wsService.off("new_pending_user", onPending);
    };
  }, [activeChatId, currentUser.id]);

  useEffect(() => {
    if (activeChatId != null && document.hasFocus()) {
      setUnread((prev) => {
        if (!prev.has(activeChatId)) return prev;
        const n = new Map(prev);
        n.delete(activeChatId);
        return n;
      });
      setMentions((prev) => {
        if (!prev.has(activeChatId)) return prev;
        const n = new Map(prev);
        n.delete(activeChatId);
        return n;
      });
    }
  }, [activeChatId]);

  useEffect(() => {
    const onFocus = () => {
      if (activeChatId == null) return;
      setUnread((prev) => {
        if (!prev.has(activeChatId)) return prev;
        const n = new Map(prev);
        n.delete(activeChatId);
        return n;
      });
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [activeChatId]);

  // Push total unread count to Electron taskbar badge (Telegram-style).
  // We render the red circle with the number to a PNG data URL here (main
  // process can't use SVG/canvas reliably), then hand it off via IPC.
  useEffect(() => {
    const total = Array.from(unread.values()).reduce((a, b) => a + b, 0);
    const electron = (window as any).electron;
    if (!electron?.setBadgeCount) return;
    if (total === 0) {
      electron.setBadgeCount(0);
      return;
    }
    const label = total > 99 ? "99+" : String(total);
    const size = 32;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (!ctx) { electron.setBadgeCount(total); return; }
    // Red circle background
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size / 2 - 1, 0, Math.PI * 2);
    ctx.fillStyle = "#ed4245";
    ctx.fill();
    // Count text
    ctx.fillStyle = "#ffffff";
    ctx.font = `700 ${label.length >= 3 ? 13 : 18}px "Segoe UI", sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, size / 2, size / 2 + 1);
    const dataUrl = canvas.toDataURL("image/png");
    electron.setBadgeCount(total, dataUrl);
  }, [unread]);

  // Tray icon: put a red dot on top-right when there are unread messages (Telegram-style).
  // Base app icon comes from main; we composite here via canvas and send back.
  const trayBaseIconRef = React.useRef<string | null>(null);
  useEffect(() => {
    const electron = (window as any).electron;
    if (!electron?.getTrayBaseIcon || !electron?.setTrayImage) return;
    const applyDot = (hasUnread: boolean) => {
      const baseDataUrl = trayBaseIconRef.current;
      if (!baseDataUrl) return;
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.drawImage(img, 0, 0);
        if (hasUnread) {
          const r = Math.max(img.width * 0.22, 4);
          const cx = img.width - r - 2;
          const cy = r + 2;
          // White halo for contrast on dark trays
          ctx.beginPath();
          ctx.arc(cx, cy, r + 1.5, 0, Math.PI * 2);
          ctx.fillStyle = "#ffffff";
          ctx.fill();
          // Red dot
          ctx.beginPath();
          ctx.arc(cx, cy, r, 0, Math.PI * 2);
          ctx.fillStyle = "#ed4245";
          ctx.fill();
        }
        electron.setTrayImage(canvas.toDataURL("image/png"));
      };
      img.src = baseDataUrl;
    };
    const total = Array.from(unread.values()).reduce((a, b) => a + b, 0);
    if (trayBaseIconRef.current) {
      applyDot(total > 0);
    } else {
      electron.getTrayBaseIcon().then((base: string | null) => {
        if (!base) return;
        trayBaseIconRef.current = base;
        applyDot(total > 0);
      });
    }
  }, [unread]);

  return {
    isAdmin,
    pendingUsers, setPendingUsers,
    updateStatus, setUpdateStatus, updatePercent, showUpdateBanner, setShowUpdateBanner, isDebInstall,
    onlineUsers, unread, setUnread, mentions, activeCalls, pokerChats,
  };
}

// Имя чата как в сайдбаре: Заметки / группа / собеседник
export function chatDisplayName(chat: ChatOut, currentUserId: number): string {
  if (chat.is_notes) return chat.name || "Заметки";
  if (chat.is_group) return chat.name || "Группа";
  const other = chat.members.find((m) => m.id !== currentUserId);
  return other?.username || "Неизвестный";
}

export function chatAvatarUrl(chat: ChatOut, currentUserId: number): string | null {
  if (chat.is_group) return chat.avatar_url || null;
  const other = chat.members.find((m) => m.id !== currentUserId);
  return other?.avatar_url || null;
}

export function sortByLastMessage(a: ChatOut, b: ChatOut): number {
  const ta = a.last_message ? new Date(a.last_message.created_at).getTime() : 0;
  const tb = b.last_message ? new Date(b.last_message.created_at).getTime() : 0;
  return tb - ta;
}
