import React, { useState, useEffect } from "react";
import FormattedText from "./FormattedText";
import { ChatOut, UserOut, chatApi, userApi, authApi, getFileUrl, pokerApi } from "../services/api";
import { wsService } from "../services/ws";
import { filePreview, markerPreview } from "../services/markers";
import { applyTheme, getTheme, Theme, useTheme, getNeoColors, saveNeoColors, resetNeoColors, DEFAULT_NEO_COLORS } from "../services/theme";
import Icon from "./Icon";
import { PreviewText } from "./Emoji";
import { XmasGarland } from "./XmasDecor";

// Декабрь по часам клиента: гирлянда над списком чатов (сезонная тема
// Гандолиума живёт на сервере, но для сайдбара хватит календаря)
const DECEMBER = new Date().getMonth() === 11;

// Пункт меню: линейная иконка + подпись (стиль «Б» — без эмодзи-кнопок)
const mi = (name: React.ComponentProps<typeof Icon>["name"]) => <Icon name={name} size={14} style={{ marginRight: 7 }} />;

interface Props {
  chats: ChatOut[];
  currentUser: UserOut;
  activeChatId: number | null;
  onSelectChat: (chat: ChatOut) => void;
  onChatsUpdate: (chats: ChatOut[]) => void;
  onLogout: () => void;
  onAvatarUpdate: (user: UserOut) => void;
  onOpenProfile: () => void;
  onOpenNotes?: () => void;
  width?: number;
}

export default function Sidebar({
  chats, currentUser, activeChatId, onSelectChat, onChatsUpdate, onLogout, onAvatarUpdate, onOpenProfile, onOpenNotes, width = 240
}: Props) {
  const [search, setSearch] = useState("");
  const [searchResults, setSearchResults] = useState<UserOut[]>([]);
  const [showNewGroup, setShowNewGroup] = useState(false);
  const [groupName, setGroupName] = useState("");
  const [groupAllowAllWrite, setGroupAllowAllWrite] = useState(true);
  const [selectedForGroup, setSelectedForGroup] = useState<UserOut[]>([]);
  const [editingName, setEditingName] = useState(false);
  const [pendingUsers, setPendingUsers] = useState<Array<{ id: number; username: string; created_at: string }>>([]);
  const [showPending, setShowPending] = useState(false);
  const [showSettingsMenu, setShowSettingsMenu] = useState(false);
  const [currentTheme, setCurrentTheme] = useState<Theme>(getTheme());
  const [neoColors, setNeoColors] = useState(getNeoColors());
  const theme = useTheme();
  const isNeo = theme === "neo";
  const mono = isNeo ? { fontFamily: "var(--font-mono)" } : {};
  const [chatContextMenu, setChatContextMenu] = useState<{ x: number; y: number; chat: ChatOut } | null>(null);
  const isAdmin = !!currentUser.is_admin;
  const [updateStatus, setUpdateStatus] = useState<string | null>(null);
  const [updatePercent, setUpdatePercent] = useState(0);
  const [showUpdateBanner, setShowUpdateBanner] = useState(false);
  const [isDebInstall, setIsDebInstall] = useState(false);
  const [newName, setNewName] = useState("");
  const [onlineUsers, setOnlineUsers] = useState<Set<number>>(new Set());
  const [unread, setUnread] = useState<Map<number, number>>(new Map());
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

  function selectChat(chat: ChatOut) {
    setUnread((prev) => { const n = new Map(prev); n.delete(chat.id); return n; });
    onSelectChat(chat);
  }

  function isOtherOnline(chat: ChatOut): boolean {
    if (chat.is_group) return false;
    const other = chat.members.find((m) => m.id !== currentUser.id);
    return other ? onlineUsers.has(other.id) : false;
  }

  async function handleSearch(q: string) {
    setSearch(q);
    if (q.trim().length < 2) { setSearchResults([]); return; }
    const res = await userApi.search(q.trim());
    setSearchResults(res.data);
  }

  async function openDm(user: UserOut) {
    const res = await chatApi.createDm(user.id);
    const newChat = res.data;
    const exists = chats.find((c) => c.id === newChat.id);
    if (!exists) onChatsUpdate([newChat, ...chats]);
    onSelectChat(newChat);
    setSearch(""); setSearchResults([]);
  }

  async function createGroup() {
    if (!groupName.trim() || selectedForGroup.length === 0) return;
    const res = await chatApi.createGroup(groupName.trim(), selectedForGroup.map((u) => u.id), groupAllowAllWrite);
    onChatsUpdate([res.data, ...chats]);
    onSelectChat(res.data);
    setShowNewGroup(false); setGroupName(""); setSelectedForGroup([]); setGroupAllowAllWrite(true);
  }

  async function uploadAvatar(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const res = await userApi.uploadAvatar(file);
    onAvatarUpdate(res.data);
  }

  function getChatName(chat: ChatOut): string {
    if (chat.is_notes) return chat.name || "Заметки";
    if (chat.is_group) return chat.name || "Группа";
    const other = chat.members.find((m) => m.id !== currentUser.id);
    return other?.username || "Неизвестный";
  }

  function getChatAvatar(chat: ChatOut): string | null {
    if (chat.is_group) return chat.avatar_url || null;
    const other = chat.members.find((m) => m.id !== currentUser.id);
    return other?.avatar_url || null;
  }

  function getInitial(name: string) {
    return name.charAt(0).toUpperCase();
  }

  function sortByLastMessage(a: ChatOut, b: ChatOut): number {
    const ta = a.last_message ? new Date(a.last_message.created_at).getTime() : 0;
    const tb = b.last_message ? new Date(b.last_message.created_at).getTime() : 0;
    return tb - ta;
  }

  function renderChatItem(chat: ChatOut) {
    const name = getChatName(chat);
    const avatarUrl = getChatAvatar(chat);
    const isActive = chat.id === activeChatId;
    const online = isOtherOnline(chat);
    const unreadCount = unread.get(chat.id) || 0;
    const hasActiveCall = activeCalls.has(chat.id);
    const poker = pokerChats.get(chat.id);
    return (
      <div
        key={chat.id}
        style={{
          ...s.chatItem,
          background: isActive ? (isNeo ? "#111" : "var(--bg-active)") : "transparent",
          borderLeft: isNeo && isActive ? "2px solid var(--accent)" : "2px solid transparent",
        }}
        onClick={() => selectChat(chat)}
        onContextMenu={(e) => {
          e.preventDefault();
          const menuW = 180, menuH = 60;
          const x = Math.min(e.clientX, window.innerWidth - menuW - 8);
          const y = Math.min(e.clientY, window.innerHeight - menuH - 8);
          setChatContextMenu({ x, y, chat });
        }}
      >
        <div style={{ position: "relative", flexShrink: 0 }}>
          <Avatar url={avatarUrl} name={name} size={32} isGroup={chat.is_group} />
          {online && <div className="online-dot" style={s.onlineDot} />}
        </div>
        <div style={s.chatInfo}>
          <span style={{ ...s.chatName, ...(isNeo ? mono : {}), display: "flex", alignItems: "center", gap: 6 }}>
            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{name}</span>
            {poker && (
              <Icon
                name="cards"
                size={13}
                title={poker === "playing" ? "Идёт покер" : "Собирается покерный стол"}
                style={{ flexShrink: 0, color: poker === "playing" ? "#faa61a" : "var(--accent)" }}
              />
            )}
          </span>
          {hasActiveCall ? (
            <span style={{ ...s.callIndicator, ...(isNeo ? mono : {}) }}>
              {isNeo ? "● LIVE" : <><Icon name="phone" size={12} style={{ marginRight: 4 }} />Звонок...</>}
            </span>
          ) : chat.last_message ? (
            <span style={{ ...s.chatPreview, ...(isNeo ? mono : {}) }}>
              {chat.last_message.content
                ? (() => {
                    const mp = markerPreview(chat.last_message.content);
                    return mp != null
                      ? <PreviewText text={mp} />
                      : <FormattedText text={chat.last_message.content} noBold staticSpoiler />;
                  })()
                : <PreviewText text={filePreview(chat.last_message.file_name)} />}
            </span>
          ) : null}
        </div>
        {unreadCount > 0 && (
          <span style={{
            ...s.unreadBadge,
            ...(isNeo ? { background: "var(--accent)", color: "var(--accent-text)", borderRadius: 0, ...mono } : {}),
          }}>{unreadCount}</span>
        )}
      </div>
    );
  }

  return (
    <div style={{ ...s.root, width }}>
      {/* Header */}
      <div style={{ ...s.header, position: "relative", ...(DECEMBER ? { paddingTop: 22 } : {}) }}>
        {/* Декабрь: гирлянда над списком чатов (по часам клиента, без сервера) */}
        {DECEMBER && <XmasGarland count={7} height={18} />}
        {isNeo ? (
          <span style={{ ...s.headerTitle, ...mono, position: "relative", zIndex: 2 }}>
            Gandola<span style={{ color: "var(--accent)" }}>Chat</span>
          </span>
        ) : (
          <span style={{ ...s.headerTitle, position: "relative", zIndex: 2 }}>GandolaChat</span>
        )}
        {onOpenNotes && (
          <button
            title="Заметки"
            onClick={onOpenNotes}
            style={{ background: "none", border: "none", cursor: "pointer", padding: 2, opacity: 0.85, color: "var(--text-secondary)", display: "inline-flex" }}
          >
            <Icon name="note" size={17} />
          </button>
        )}
      </div>

      {/* Admin: pending users */}
      {isAdmin && pendingUsers.length > 0 && (
        <div style={s.pendingBtn} onClick={() => setShowPending(!showPending)}>
          {mi("users")}Заявки ({pendingUsers.length})
        </div>
      )}
      {showPending && pendingUsers.length > 0 && (
        <div style={s.pendingList}>
          {pendingUsers.map((u) => (
            <div key={u.id} style={s.pendingItem}>
              <span style={s.pendingName}>{u.username}</span>
              <div style={{ display: "flex", gap: 4 }}>
                <button style={s.approveBtn} onClick={async () => {
                  await authApi.approveUser(u.id);
                  setPendingUsers((prev) => prev.filter((p) => p.id !== u.id));
                }}>✓</button>
                <button style={s.rejectBtn2} onClick={async () => {
                  await authApi.rejectUser(u.id);
                  setPendingUsers((prev) => prev.filter((p) => p.id !== u.id));
                }}>✕</button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Search bar */}
      <div style={s.searchWrap}>
        {isNeo ? (
          <div style={{ display: "flex", alignItems: "center", gap: 8, background: "var(--bg-tertiary)", border: "1px solid var(--border)", padding: "7px 10px" }}>
            <span style={{ color: "var(--accent)", ...mono, fontSize: 12 }}>/</span>
            <input
              style={{ ...s.searchInput, ...mono, background: "transparent", padding: 0, fontSize: 12 }}
              placeholder="найти..."
              value={search}
              onChange={(e) => handleSearch(e.target.value)}
            />
          </div>
        ) : (
          <input
            style={s.searchInput}
            placeholder="Найти пользователя..."
            value={search}
            onChange={(e) => handleSearch(e.target.value)}
          />
        )}
      </div>

      {/* Search results */}
      {searchResults.length > 0 && (
        <div style={s.searchDropdown}>
          {searchResults.map((u) => (
            <div key={u.id} style={s.searchItem} onClick={() => openDm(u)}>
              <Avatar url={u.avatar_url} name={u.username} size={28} />
              <span style={s.searchName}>{u.username}</span>
            </div>
          ))}
        </div>
      )}

      {/* New group form */}
      {showNewGroup && (
        <div style={s.groupForm}>
          <input
            style={s.groupInput}
            placeholder="Название группы..."
            value={groupName}
            onChange={(e) => setGroupName(e.target.value)}
          />
          <input
            style={{ ...s.groupInput, marginTop: 6 }}
            placeholder="Добавить участников..."
            onChange={async (e) => {
              const q = e.target.value;
              if (q.length >= 2) {
                const res = await userApi.search(q);
                setSearchResults(res.data);
              }
            }}
          />
          {searchResults.map((u) => (
            <div key={u.id} style={s.groupUserRow} onClick={() => {
              if (!selectedForGroup.find((x) => x.id === u.id)) {
                setSelectedForGroup([...selectedForGroup, u]);
              }
            }}>
              <Avatar url={u.avatar_url} name={u.username} size={24} />
              <span style={{ color: "var(--text-primary)", fontSize: 13 }}>{u.username}</span>
            </div>
          ))}
          {selectedForGroup.length > 0 && (
            <div style={s.selectedTags}>
              {selectedForGroup.map((u) => (
                <span key={u.id} style={s.tag}>
                  {u.username}
                  <span style={s.tagX} onClick={() => setSelectedForGroup(selectedForGroup.filter(x => x.id !== u.id))}>×</span>
                </span>
              ))}
            </div>
          )}
          <label style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 10, cursor: "pointer", color: "var(--text-secondary)", fontSize: 12, ...mono }}>
            <input
              type="checkbox"
              checked={groupAllowAllWrite}
              onChange={(e) => setGroupAllowAllWrite(e.target.checked)}
              style={{ accentColor: "var(--accent)" }}
            />
            {isNeo ? "// возможность_писать_всем" : "Возможность писать в чат для всех"}
          </label>
          <div style={{ ...mono, fontSize: 11, color: "var(--text-muted)", marginTop: 4, marginLeft: 22 }}>
            {groupAllowAllWrite
              ? (isNeo ? "обычная группа — пишут все" : "Обычная группа — пишут все")
              : (isNeo ? "канал — пишет только создатель, остальные читают" : "Канал — пишет только создатель, остальные читают")}
          </div>
          <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
            <button style={s.btnSm} onClick={createGroup}>Создать</button>
            <button style={{ ...s.btnSm, background: "var(--bg-hover)" }} onClick={() => { setShowNewGroup(false); setSearchResults([]); }}>Отмена</button>
          </div>
        </div>
      )}

      {/* Chat list */}
      <div style={s.chatList}>
        {/* Groups section */}
        {chats.some((c) => c.is_group) && (
          <div style={s.sectionHeader}>
            <span style={{ ...s.sectionTitle, ...mono }}>{isNeo ? "// ГРУППЫ" : "ГРУППЫ"}</span>
            {isNeo && <span style={{ color: "var(--text-muted)", ...mono, fontSize: 10, opacity: 0.7 }}>[{chats.filter((c) => c.is_group).length}]</span>}
          </div>
        )}
        {[...chats].filter((c) => c.is_group).sort(sortByLastMessage).map((chat) => renderChatItem(chat))}

        {/* DMs section */}
        <div style={s.sectionHeader}>
          <span style={{ ...s.sectionTitle, ...mono }}>{isNeo ? "// ЛИЧНЫЕ СООБЩЕНИЯ" : "ЛИЧНЫЕ СООБЩЕНИЯ"}</span>
          <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
            {isNeo && <span style={{ color: "var(--text-muted)", ...mono, fontSize: 10, opacity: 0.7 }}>[{chats.filter((c) => !c.is_group).length}]</span>}
            <button style={{ ...s.newGroupBtn, color: isNeo ? "var(--accent)" : s.newGroupBtn.color }} title="Создать группу" onClick={() => setShowNewGroup(true)}>+</button>
          </div>
        </div>
        {[...chats].filter((c) => !c.is_group).sort(sortByLastMessage).map((chat) => renderChatItem(chat))}
      </div>

      {/* Update banner */}
      {updateStatus === "available" && isDebInstall && (
        <div
          style={{
            ...s.updateBanner,
            cursor: "pointer",
            ...(isNeo ? { background: "transparent", color: "var(--accent)", border: "1px solid var(--accent)", borderRadius: 0, ...mono, letterSpacing: "0.04em" } : {}),
          }}
          onClick={() => (window as any).electron?.openExternal("https://github.com/Papa-Gandola/gandolachat/releases/latest")}
        >
          {isNeo ? "● новая_версия → скачать" : <>Доступна новая версия — скачать <Icon name="external" size={13} /></>}
        </div>
      )}
      {showUpdateBanner && updateStatus === "not-available" && (
        <div style={{
          ...s.updateBanner,
          ...(isNeo ? { background: "transparent", color: "var(--accent)", border: "1px solid var(--accent)", borderRadius: 0, ...mono, letterSpacing: "0.04em" } : {}),
        }}>
          {isNeo ? "// последняя_версия. че_ты_тут_забыл" : "У вас последняя версия, че ты тут забыл"}
        </div>
      )}
      {updateStatus === "downloading" && (
        <div style={{
          ...s.updateBannerDownload,
          ...(isNeo ? { background: "transparent", color: "var(--warning)", border: "1px solid var(--warning)", borderRadius: 0, ...mono, letterSpacing: "0.04em" } : {}),
        }}>
          {isNeo ? `> загрузка_обновления... ${updatePercent}%` : `Загрузка обновления... ${updatePercent}%`}
        </div>
      )}
      {updateStatus === "ready" && (
        <div style={{
          ...s.updateBannerReady,
          ...(isNeo ? { background: "transparent", color: "var(--accent)", border: "1px solid var(--accent)", boxShadow: "0 0 12px rgba(198,255,61,0.25)", ...mono, letterSpacing: "0.04em" } : {}),
        }}>
          <span>{isNeo ? "● обновление_готово" : "Обновление готово!"}</span>
          <button
            style={{
              ...s.updateInstallBtn,
              ...(isNeo ? { background: "var(--accent)", color: "var(--accent-text)", borderRadius: 0, fontFamily: "var(--font-mono)", letterSpacing: "0.05em" } : {}),
            }}
            onClick={() => (window as any).electron?.installUpdate()}
          >
            {isNeo ? "[ОБНОВИТЬ]" : "Обновить сейчас"}
          </button>
        </div>
      )}

      {/* Chat context menu */}
      {chatContextMenu && (
        <>
          <div style={{ position: "fixed", inset: 0, zIndex: 99 }} onClick={() => setChatContextMenu(null)} />
          <div style={{ ...s.chatCtxMenu, left: chatContextMenu.x, top: chatContextMenu.y }}>
            <button style={{ ...s.chatCtxItem, color: "#ed4245" }} onClick={async () => {
              const c = chatContextMenu.chat;
              setChatContextMenu(null);
              if (!confirm(`Удалить чат ${c.is_group ? c.name : "?"}`)) return;
              try {
                await chatApi.deleteChat(c.id);
                onChatsUpdate(chats.filter((x) => x.id !== c.id));
              } catch (err: any) {
                alert(err.response?.data?.detail || "Ошибка удаления");
              }
            }}>{mi("trash")}Удалить чат</button>
          </div>
        </>
      )}

      {/* User panel */}
      <div style={s.userPanel}>
        <label style={{ cursor: "pointer" }}>
          <Avatar url={currentUser.avatar_url} name={currentUser.username} size={32} />
          <input type="file" accept="image/*" style={{ display: "none" }} onChange={uploadAvatar} />
        </label>
        <div style={s.userInfo} onClick={onOpenProfile} role="button">
          <span style={{ ...s.userName, ...(isNeo ? mono : {}) }}>{currentUser.username}</span>
          {currentUser.status && <span style={{ ...s.userSub, ...(isNeo ? mono : {}) }}>{isNeo ? currentUser.status + "_" : currentUser.status}</span>}
        </div>
        <div style={{ position: "relative" }}>
          <button style={s.settingsBtn} title="Настройки" onClick={() => setShowSettingsMenu(!showSettingsMenu)}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <circle cx="12" cy="12" r="3"/>
              <path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 010 2.83 2 2 0 01-2.83 0l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83-2.83l.06-.06A1.65 1.65 0 004.6 15a1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 012.83-2.83l.06.06A1.65 1.65 0 009 4.68a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 2.83l-.06.06A1.65 1.65 0 0019.4 9a1.65 1.65 0 001.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z"/>
            </svg>
          </button>
          {showSettingsMenu && (
            <>
              <div style={s.settingsMenuBackdrop} onClick={() => setShowSettingsMenu(false)} />
              <div style={s.settingsMenu}>
                <button style={s.settingsMenuItem} onClick={() => { setShowSettingsMenu(false); onOpenProfile(); }}>
                  {mi("edit")}Профиль
                </button>
                <div style={{ ...s.settingsMenuItem, display: "flex", alignItems: "center", justifyContent: "space-between", cursor: "default" }}>
                  <span>{mi("palette")}Тема</span>
                  <div style={{ display: "flex", gap: 4 }}>
                    <button style={{ ...s.themeBtn, background: currentTheme === "discord" ? "var(--accent)" : "var(--bg-hover)", color: currentTheme === "discord" ? "var(--accent-text)" : "var(--text-muted)" }}
                      onClick={() => { applyTheme("discord"); setCurrentTheme("discord"); }}>Discord</button>
                    <button style={{ ...s.themeBtn, background: currentTheme === "neo" ? "var(--accent)" : "var(--bg-hover)", color: currentTheme === "neo" ? "var(--accent-text)" : "var(--text-muted)" }}
                      onClick={() => { applyTheme("neo"); setCurrentTheme("neo"); }}>Neo</button>
                  </div>
                </div>
                {currentTheme === "neo" && (
                  <>
                    <div style={{ ...s.settingsMenuItem, cursor: "default", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                      <span style={{ fontSize: 12 }}>{mi("image")}Фон</span>
                      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                        <input
                          type="color"
                          value={neoColors.bg}
                          onChange={(e) => {
                            const next = { ...neoColors, bg: e.target.value };
                            setNeoColors(next);
                            saveNeoColors(next);
                          }}
                          style={{ width: 28, height: 20, border: "none", background: "none", cursor: "pointer", padding: 0 }}
                        />
                        <span style={{ fontFamily: "var(--font-mono)", fontSize: 10, color: "var(--text-muted)" }}>{neoColors.bg}</span>
                      </div>
                    </div>
                    <div style={{ ...s.settingsMenuItem, cursor: "default", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                      <span style={{ fontSize: 12 }}>{mi("zap")}Акцент</span>
                      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                        <input
                          type="color"
                          value={neoColors.accent}
                          onChange={(e) => {
                            const next = { ...neoColors, accent: e.target.value };
                            setNeoColors(next);
                            saveNeoColors(next);
                          }}
                          style={{ width: 28, height: 20, border: "none", background: "none", cursor: "pointer", padding: 0 }}
                        />
                        <span style={{ fontFamily: "var(--font-mono)", fontSize: 10, color: "var(--text-muted)" }}>{neoColors.accent}</span>
                      </div>
                    </div>
                    <button
                      style={{ ...s.settingsMenuItem, fontSize: 12, color: "var(--text-muted)" }}
                      onClick={() => { resetNeoColors(); setNeoColors(DEFAULT_NEO_COLORS); }}
                    >
                      {mi("reset")}Сбросить цвета
                    </button>
                  </>
                )}
                <button style={s.settingsMenuItem} onClick={() => {
                  setShowSettingsMenu(false);
                  setUpdateStatus(null);
                  setShowUpdateBanner(false);
                  (window as any).electron?.checkForUpdates();
                }}>
                  {mi("flip")}Проверить обновления
                </button>
                <button style={{ ...s.settingsMenuItem, color: "#ed4245" }} onClick={() => { setShowSettingsMenu(false); onLogout(); }}>
                  {mi("logout")}Выйти
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function Avatar({ url, name, size, isGroup }: { url: string | null; name: string; size: number; isGroup?: boolean }) {
  const isNeo = typeof document !== "undefined" && document.body.classList.contains("theme-neo");
  const radius = isNeo ? (size * 0.18) : "50%";
  const fontFamily = isNeo ? "var(--font-mono)" : undefined;
  const bg = isGroup ? (isNeo ? "#1a1a1a" : "#5865f2") : stringToColor(name);
  const groupChar = isNeo ? "#" : "#";
  const groupColor = isNeo ? "var(--accent)" : "#fff";
  return url ? (
    <img
      src={url.startsWith("http") ? url : `${import.meta.env.VITE_API_URL || "http://localhost:8000"}${url}`}
      style={{ width: size, height: size, borderRadius: radius, objectFit: "cover", flexShrink: 0 }}
      alt={name}
    />
  ) : (
    <div style={{
      width: size, height: size, borderRadius: radius, background: bg,
      display: "flex", alignItems: "center", justifyContent: "center",
      color: isGroup ? groupColor : "#fff", fontWeight: 700, fontSize: size * 0.42, flexShrink: 0,
      border: isNeo && isGroup ? "1px solid var(--border)" : undefined,
      fontFamily,
    }}>
      {isGroup ? groupChar : (name && typeof name === "string" ? name.charAt(0).toUpperCase() : "?")}
    </div>
  );
}

function stringToColor(str: string) {
  let hash = 0;
  const s = typeof str === "string" ? str : "";
  for (let i = 0; i < s.length; i++) hash = s.charCodeAt(i) + ((hash << 5) - hash);
  const colors = ["#5865f2", "#57f287", "#fee75c", "#ed4245", "#eb459e", "#faa61a", "#00b0f4"];
  return colors[Math.abs(hash) % colors.length];
}

const s: Record<string, React.CSSProperties> = {
  root: { background: "var(--bg-secondary)", display: "flex", flexDirection: "column", height: "100%", flexShrink: 0 },
  header: { padding: "12px 16px", borderBottom: "1px solid var(--border)", height: 49, boxSizing: "border-box" as const, display: "flex", alignItems: "center", justifyContent: "space-between" },
  headerTitle: { color: "var(--text-header)", fontWeight: 700, fontSize: 15 },
  pendingBtn: { margin: "4px 12px", padding: "8px 12px", background: "#faa61a", color: "#000", borderRadius: 4, fontSize: 13, fontWeight: 700, cursor: "pointer", textAlign: "center" as const },
  pendingList: { margin: "0 8px 4px", background: "var(--bg-tertiary)", borderRadius: 4, overflow: "hidden" },
  pendingItem: { display: "flex", alignItems: "center", justifyContent: "space-between", padding: "8px 12px", borderBottom: "1px solid var(--border)" },
  pendingName: { color: "var(--text-primary)", fontSize: 13, fontWeight: 500 },
  approveBtn: { background: "#3ba55d", color: "#fff", border: "none", borderRadius: 4, padding: "4px 10px", fontSize: 14, cursor: "pointer", fontWeight: 700 },
  rejectBtn2: { background: "#ed4245", color: "#fff", border: "none", borderRadius: 4, padding: "4px 10px", fontSize: 14, cursor: "pointer", fontWeight: 700 },
  searchWrap: { padding: "8px 12px" },
  searchInput: { width: "100%", background: "var(--bg-tertiary)", borderRadius: 4, padding: "6px 10px", fontSize: 13, color: "var(--text-primary)", border: "none" },
  searchDropdown: { background: "var(--bg-tertiary)", margin: "0 8px", borderRadius: 4, overflow: "hidden" },
  searchItem: { display: "flex", alignItems: "center", gap: 8, padding: "8px 12px", cursor: "pointer" },
  searchName: { color: "var(--text-primary)", fontSize: 13 },
  sectionHeader: { display: "flex", alignItems: "center", justifyContent: "space-between", padding: "8px 16px 4px" },
  sectionTitle: { fontSize: 11, fontWeight: 700, color: "var(--text-muted)", letterSpacing: "0.05em" },
  newGroupBtn: { background: "none", color: "var(--text-muted)", fontSize: 18, padding: "0 4px", lineHeight: 1 },
  groupForm: { padding: "8px 12px", display: "flex", flexDirection: "column", gap: 4 },
  groupInput: { background: "var(--bg-tertiary)", border: "1px solid var(--border)", borderRadius: 4, padding: "6px 8px", fontSize: 13, color: "var(--text-primary)", width: "100%" },
  groupUserRow: { display: "flex", alignItems: "center", gap: 6, padding: "4px 0", cursor: "pointer" },
  selectedTags: { display: "flex", flexWrap: "wrap", gap: 4 },
  tag: { background: "var(--accent)", color: "var(--accent-text)", borderRadius: 12, padding: "2px 8px", fontSize: 12, display: "flex", alignItems: "center", gap: 4 },
  tagX: { cursor: "pointer", fontWeight: 700 },
  btnSm: { background: "var(--accent)", color: "var(--accent-text)", borderRadius: 4, padding: "5px 12px", fontSize: 13, fontWeight: 600 },
  chatList: { flex: 1, overflowY: "auto", padding: "4px 8px" },
  chatItem: { display: "flex", alignItems: "center", gap: 10, padding: "8px", borderRadius: 4, cursor: "pointer", transition: "background 0.1s", position: "relative" as const },
  onlineDot: { position: "absolute" as const, bottom: -1, right: -1, width: 10, height: 10, borderRadius: "50%", background: "#57f287", border: "2px solid var(--bg-secondary)" },
  unreadBadge: { background: "var(--danger, #ed4245)", color: "#fff", borderRadius: 10, padding: "1px 6px", fontSize: 11, fontWeight: 700, flexShrink: 0 },
  chatInfo: { flex: 1, minWidth: 0, display: "flex", flexDirection: "column" },
  chatName: { color: "var(--text-primary)", fontSize: 14, fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  chatPreview: { color: "var(--text-muted)", fontSize: 12, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  callIndicator: { color: "#57f287", fontSize: 12, fontWeight: 600 },
  userPanel: { display: "flex", alignItems: "center", gap: 8, padding: "10px 12px", background: "var(--bg-tertiary)", borderTop: "1px solid var(--border)" },
  userInfo: { flex: 1, minWidth: 0, display: "flex", flexDirection: "column" },
  userName: { color: "var(--text-header)", fontSize: 13, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  userSub: { color: "var(--text-muted)", fontSize: 10 },
  settingsBtn: { background: "none", color: "var(--text-muted)", padding: "4px", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", border: "none" },
  settingsMenuBackdrop: { position: "fixed" as const, inset: 0, zIndex: 99 },
  settingsMenu: { position: "absolute" as const, bottom: "100%", right: 0, marginBottom: 6, background: "var(--bg-tertiary)", borderRadius: 6, boxShadow: "0 8px 24px rgba(0,0,0,0.5)", minWidth: 200, padding: 4, zIndex: 100 },
  chatCtxMenu: { position: "fixed" as const, background: "var(--bg-tertiary)", borderRadius: 6, padding: 4, boxShadow: "0 4px 16px rgba(0,0,0,0.4)", zIndex: 200, minWidth: 180 },
  chatCtxItem: { display: "block", width: "100%", background: "none", border: "none", padding: "8px 12px", fontSize: 13, textAlign: "left" as const, borderRadius: 4, cursor: "pointer", color: "var(--text-primary)" },
  settingsMenuItem: { display: "block", width: "100%", textAlign: "left" as const, background: "none", border: "none", color: "var(--text-primary)", padding: "8px 12px", fontSize: 13, borderRadius: 4, cursor: "pointer" },
  themeBtn: { border: "none", padding: "3px 8px", fontSize: 10, fontWeight: 700, cursor: "pointer", borderRadius: 3, letterSpacing: 0.5 },
  editNameInput: { flex: 1, background: "var(--bg-tertiary)", border: "1px solid var(--accent)", borderRadius: 4, padding: "4px 6px", fontSize: 12, color: "var(--text-primary)", minWidth: 0, width: "100%" },
  editNameSave: { background: "var(--accent)", color: "var(--accent-text)", border: "none", borderRadius: 4, padding: "4px 6px", fontSize: 12, cursor: "pointer", flexShrink: 0 },
  logoutBtn: { background: "none", color: "var(--text-muted)", fontSize: 18 },
  updateBanner: { background: "#5865f2", color: "#fff", padding: "8px 12px", fontSize: 11, textAlign: "center" as const, fontWeight: 600 },
  updateBannerDownload: { background: "#faa61a", color: "#000", padding: "8px 12px", fontSize: 11, textAlign: "center" as const, fontWeight: 600 },
  updateBannerReady: { background: "#3ba55d", color: "#fff", padding: "8px 12px", fontSize: 11, textAlign: "center" as const, display: "flex", alignItems: "center", justifyContent: "space-between" },
  updateInstallBtn: { background: "#fff", color: "#3ba55d", border: "none", borderRadius: 4, padding: "4px 12px", fontSize: 11, fontWeight: 700, cursor: "pointer" },
};
