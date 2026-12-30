import React, { useEffect, useRef, useState } from "react";
import FormattedText from "../components/FormattedText";
import { ChatOut, UserOut, chatApi, userApi, authApi } from "../services/api";
import { filePreview, markerPreview } from "../services/markers";
import Icon from "../components/Icon";
import { PreviewText } from "../components/Emoji";
import { XmasGarland } from "../components/XmasDecor";
import { useSidebarData, chatDisplayName, chatAvatarUrl, sortByLastMessage } from "../components/useSidebarData";
import { V2Theme, v2Label } from "./theme";
import { Btn, Chip, Kbd, Nick, Pill, Scanlines, SectionLabel, V2Avatar } from "./primitives";

// Сайдбар нового интерфейса (макет v2/shell.jsx, вариант A): поиск с Ctrl+K,
// фильтр-чипы, заметная плашка заявок у админа, секции ГРУППЫ / ЛИЧНЫЕ со
// счётчиками, строки чатов с превью и временем, внизу карточка пользователя
// с быстрыми тумблерами микрофона и звука. Данные — общий хук с классикой.

const DECEMBER = [11, 0].includes(new Date().getMonth()); // декабрь и январь: гирлянда над чатами (хозяин 30.12 — оставить на Новый год)

type Filter = "all" | "unread" | "mentions" | "groups" | "dm";

interface Props {
  t: V2Theme;
  chats: ChatOut[];
  currentUser: UserOut;
  activeChatId: number | null;
  onSelectChat: (chat: ChatOut) => void;
  onChatsUpdate: (chats: ChatOut[]) => void;
  onAvatarUpdate: (user: UserOut) => void;
  onOpenProfile: () => void;
  onUnreadTotal?: (n: number) => void;
  width?: number;
}

function timeLabel(iso: string | undefined | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  if (sameDay) return d.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
  const y = new Date(now); y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return "вчера";
  if (now.getTime() - d.getTime() < 6 * 86400000) return d.toLocaleDateString("ru-RU", { weekday: "short" }).replace(".", "");
  return d.toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit" });
}

export default function V2Sidebar({ t, chats, currentUser, activeChatId, onSelectChat, onChatsUpdate, onAvatarUpdate, onOpenProfile, onUnreadTotal, width = 260 }: Props) {
  const [search, setSearch] = useState("");
  const [searchResults, setSearchResults] = useState<UserOut[]>([]);
  const [filter, setFilter] = useState<Filter>("all");
  const [showNewGroup, setShowNewGroup] = useState(false);
  const [groupName, setGroupName] = useState("");
  const [groupAllowAllWrite, setGroupAllowAllWrite] = useState(true);
  const [selectedForGroup, setSelectedForGroup] = useState<UserOut[]>([]);
  const [groupSearch, setGroupSearch] = useState<UserOut[]>([]);
  const [showPending, setShowPending] = useState(false);
  const [chatContextMenu, setChatContextMenu] = useState<{ x: number; y: number; chat: ChatOut } | null>(null);
  const [call, setCall] = useState<{ inCall: boolean; muted: boolean; deafened: boolean }>({ inCall: false, muted: false, deafened: false });
  const searchRef = useRef<HTMLInputElement>(null);
  const {
    isAdmin, pendingUsers, setPendingUsers,
    updateStatus, setUpdateStatus, updatePercent, showUpdateBanner, setShowUpdateBanner, isDebInstall,
    onlineUsers, unread, setUnread, mentions, activeCalls, pokerChats,
  } = useSidebarData({ currentUser, activeChatId });

  useEffect(() => {
    onUnreadTotal?.(Array.from(unread.values()).reduce((a, b) => a + b, 0));
  }, [unread]);

  // Состояние звонка для тумблеров карточки (VideoCall шлёт gandola-call-state)
  useEffect(() => {
    const onState = (e: Event) => setCall({ ...(e as CustomEvent).detail });
    const onCheck = () => {
      setUpdateStatus(null);
      setShowUpdateBanner(false);
      (window as any).electron?.checkForUpdates?.();
    };
    window.addEventListener("gandola-call-state", onState);
    window.addEventListener("gandola-check-updates", onCheck);
    return () => {
      window.removeEventListener("gandola-call-state", onState);
      window.removeEventListener("gandola-check-updates", onCheck);
    };
  }, []);

  // Ctrl+K — в поиск
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  async function handleSearch(q: string) {
    setSearch(q);
    if (q.trim().length < 2) { setSearchResults([]); return; }
    try {
      const res = await userApi.search(q.trim());
      setSearchResults(res.data.filter((u) => u.id !== currentUser.id));
    } catch { setSearchResults([]); }
  }

  async function openDm(user: UserOut) {
    const res = await chatApi.createDm(user.id);
    const newChat = res.data;
    if (!chats.find((c) => c.id === newChat.id)) onChatsUpdate([newChat, ...chats]);
    onSelectChat(newChat);
    setSearch(""); setSearchResults([]);
  }

  async function createGroup() {
    if (!groupName.trim() || selectedForGroup.length === 0) return;
    const res = await chatApi.createGroup(groupName.trim(), selectedForGroup.map((u) => u.id), groupAllowAllWrite);
    onChatsUpdate([res.data, ...chats]);
    onSelectChat(res.data);
    setShowNewGroup(false); setGroupName(""); setSelectedForGroup([]); setGroupSearch([]); setGroupAllowAllWrite(true);
  }

  async function uploadAvatar(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const res = await userApi.uploadAvatar(file);
    onAvatarUpdate(res.data);
  }

  function selectChat(chat: ChatOut) {
    setUnread((prev) => { const n = new Map(prev); n.delete(chat.id); return n; });
    onSelectChat(chat);
  }

  function isOtherOnline(chat: ChatOut): boolean {
    if (chat.is_group) return false;
    const other = chat.members.find((m) => m.id !== currentUser.id);
    return other ? onlineUsers.has(other.id) : false;
  }

  const q = search.trim().toLowerCase();
  const visible = (chat: ChatOut) => {
    if (filter === "unread" && !(unread.get(chat.id) || 0)) return false;
    if (filter === "mentions" && !(mentions.get(chat.id) || 0)) return false;
    if (q && !chatDisplayName(chat, currentUser.id).toLowerCase().includes(q)) return false;
    return true;
  };
  const groups = [...chats].filter((c) => c.is_group && visible(c)).sort(sortByLastMessage);
  const dms = [...chats].filter((c) => !c.is_group && !c.is_notes && visible(c)).sort(sortByLastMessage);
  const unreadCount = Array.from(unread.values()).filter((n) => n > 0).length;
  const mentionTotal = Array.from(mentions.values()).reduce((a, b) => a + b, 0);

  const input: React.CSSProperties = {
    width: "100%", background: t.bgInput, border: `1px solid ${t.border}`, borderRadius: t.r.md,
    padding: "7px 10px", fontSize: 12.5, color: t.text, fontFamily: t.ui, outline: "none",
  };

  function row(chat: ChatOut) {
    const name = chatDisplayName(chat, currentUser.id);
    const active = chat.id === activeChatId;
    const online = isOtherOnline(chat);
    const n = unread.get(chat.id) || 0;
    const live = activeCalls.has(chat.id);
    const poker = pokerChats.get(chat.id);
    const kind = chat.is_notes ? "notes" : chat.is_group ? (chat.allow_all_write === false ? "channel" : "group") : "user";
    const lm = chat.last_message;
    const preview = live
      ? <span style={{ color: t.success, fontWeight: 600 }}>{t.mono ? "● LIVE" : "Звонок…"}</span>
      : lm ? (lm.content
          ? (() => { const mp = markerPreview(lm.content); return mp != null ? <PreviewText text={mp} /> : <FormattedText text={lm.content} noBold staticSpoiler />; })()
          : <PreviewText text={filePreview(lm.file_name)} />)
      : null;
    return (
      <div
        key={chat.id}
        role="button"
        tabIndex={0}
        aria-current={active ? "true" : undefined}
        className={active ? undefined : "v2-row"}
        data-chat-id={chat.id}
        onClick={() => selectChat(chat)}
        onKeyDown={(e) => { if (e.key === "Enter") selectChat(chat); }}
        onContextMenu={(e) => {
          e.preventDefault();
          const menuW = 180, menuH = 60;
          setChatContextMenu({ x: Math.min(e.clientX, window.innerWidth - menuW - 8), y: Math.min(e.clientY, window.innerHeight - menuH - 8), chat });
        }}
        style={{
          display: "flex", alignItems: "center", gap: 10, padding: "7px 10px", margin: t.mono ? 0 : "1px 6px",
          borderRadius: t.r.md, cursor: "pointer", position: "relative",
          background: active ? t.bgActive : "transparent",
          borderLeft: t.mono ? `2px solid ${active ? t.accent : "transparent"}` : "none",
        }}
      >
        {!t.mono && active && <span aria-hidden="true" style={{ position: "absolute", left: -6, top: 9, bottom: 9, width: 3, borderRadius: 2, background: t.accent }} />}
        <V2Avatar t={t} name={name} url={chatAvatarUrl(chat, currentUser.id)} size={32} kind={kind} online={online} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "baseline", gap: 6 }}>
            <span style={{ color: t.text, fontSize: 13, fontWeight: n ? 650 : 500, fontFamily: t.ui, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: 1 }}>{name}</span>
            {poker && <Icon name="cards" size={12} title={poker === "playing" ? "Идёт покер" : "Собирается покерный стол"} style={{ color: poker === "playing" ? t.gas : t.accent, verticalAlign: 0 }} />}
            {live && <Icon name="phone" size={11} style={{ color: t.success, verticalAlign: 0 }} />}
            <span style={{ color: n ? t.accent : t.textMuted, fontSize: 10, fontFamily: t.monoFont, flexShrink: 0 }}>{live ? "сейчас" : timeLabel(lm?.created_at)}</span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 1 }}>
            <span style={{ color: n ? t.textDim : t.textMuted, fontSize: 11.5, fontFamily: t.ui, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: 1, minHeight: 15 }}>{preview}</span>
            {(mentions.get(chat.id) || 0) > 0 && <Pill t={t} color={t.accent} ink={t.accentInk} title="Тебя упомянули">@</Pill>}
            {n > 0 && <Pill t={t}>{n > 99 ? "99+" : n}</Pill>}
          </div>
        </div>
      </div>
    );
  }

  const bannerBase: React.CSSProperties = { margin: "4px 10px", padding: "7px 10px", fontSize: 11, fontWeight: 600, borderRadius: t.r.md, fontFamily: t.ui, textAlign: "center" };

  return (
    <aside aria-label="Чаты" data-v2-sidebar style={{ width, background: t.bgSidebar, borderRight: `1px solid ${t.border}`, display: "flex", flexDirection: "column", minHeight: 0, flexShrink: 0, position: "relative", height: "100%" }}>
      <Scanlines t={t} />
      {/* Поиск + фильтры */}
      <div style={{ padding: DECEMBER ? "22px 10px 6px" : "10px 10px 6px", position: "relative" }}>
        {DECEMBER && <XmasGarland count={7} height={14} />}
        <div role="search" style={{ display: "flex", alignItems: "center", gap: 8, height: 32, padding: "0 10px", background: t.bgInput, border: `1px solid ${t.border}`, borderRadius: t.r.md }}>
          <Icon name="search" size={14} style={{ color: t.textMuted, verticalAlign: 0 }} />
          <input
            ref={searchRef}
            value={search}
            onChange={(e) => handleSearch(e.target.value)}
            placeholder={t.mono ? "найти…" : "Поиск по чатам и людям"}
            style={{ flex: 1, minWidth: 0, background: "transparent", border: "none", outline: "none", color: t.text, fontSize: 12.5, fontFamily: t.ui }}
          />
          {search ? (
            <button type="button" title="Очистить" onClick={() => { setSearch(""); setSearchResults([]); }} style={{ background: "none", border: "none", color: t.textMuted, cursor: "pointer", display: "inline-flex", padding: 0 }}><Icon name="x" size={13} style={{ verticalAlign: 0 }} /></button>
          ) : <Kbd t={t}>Ctrl K</Kbd>}
        </div>
        <div style={{ display: "flex", gap: 5, marginTop: 8, flexWrap: "wrap" }}>
          <Chip t={t} active={filter === "all"} onClick={() => setFilter("all")}>Все</Chip>
          <Chip t={t} active={filter === "unread"} count={unreadCount} onClick={() => setFilter("unread")}>Непрочит.</Chip>
          <Chip t={t} active={filter === "mentions"} count={mentionTotal} onClick={() => setFilter("mentions")}>@ мне</Chip>
          <Chip t={t} active={filter === "groups"} onClick={() => setFilter("groups")}>Группы</Chip>
          <Chip t={t} active={filter === "dm"} onClick={() => setFilter("dm")}>ЛС</Chip>
        </div>
      </div>

      {/* Результаты поиска людей */}
      {searchResults.length > 0 && (
        <div style={{ margin: "0 10px 6px", background: t.bgElevated, border: `1px solid ${t.border}`, borderRadius: t.r.md, overflow: "hidden" }}>
          <div style={{ padding: "6px 10px 2px", fontSize: 10.5, color: t.textMuted, fontFamily: t.monoFont }}>{v2Label(t, "ЛЮДИ")}</div>
          {searchResults.map((u) => (
            <div key={u.id} className="v2-row" onClick={() => openDm(u)} style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 10px", cursor: "pointer" }}>
              <V2Avatar t={t} name={u.username} url={u.avatar_url} size={26} online={onlineUsers.has(u.id)} />
              <Nick t={t} name={u.username} user={u} size={12.5} />
            </div>
          ))}
        </div>
      )}

      {/* Заявки админу */}
      {isAdmin && pendingUsers.length > 0 && (
        <div style={{ margin: "2px 10px 0" }}>
          <div
            role="button"
            onClick={() => setShowPending((v) => !v)}
            style={{ padding: "7px 10px", borderRadius: t.r.md, background: t.accentSoft, border: `1px solid ${t.accent}33`, display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}
          >
            <Icon name="users" size={14} style={{ color: t.accent, verticalAlign: 0 }} />
            <span style={{ fontSize: 11.5, color: t.text, fontFamily: t.ui, flex: 1 }}>{pendingUsers.length} {pendingUsers.length === 1 ? "заявка" : pendingUsers.length < 5 ? "заявки" : "заявок"} на вход</span>
            <Icon name={showPending ? "chevron-down" : "chevron-right"} size={13} style={{ color: t.accent, verticalAlign: 0 }} />
          </div>
          {showPending && (
            <div style={{ marginTop: 4, background: t.bgCard, border: `1px solid ${t.border}`, borderRadius: t.r.md, overflow: "hidden" }}>
              {pendingUsers.map((u) => (
                <div key={u.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "6px 10px", borderBottom: `1px solid ${t.border}` }}>
                  <span style={{ color: t.text, fontSize: 12.5, fontFamily: t.ui }}>{u.username}</span>
                  <span style={{ display: "flex", gap: 4 }}>
                    <Btn t={t} kind="primary" size="sm" icon="check" title="Одобрить" onClick={async () => { await authApi.approveUser(u.id); setPendingUsers((prev) => prev.filter((p) => p.id !== u.id)); }} />
                    <Btn t={t} kind="danger" size="sm" icon="x" title="Отклонить" onClick={async () => { await authApi.rejectUser(u.id); setPendingUsers((prev) => prev.filter((p) => p.id !== u.id)); }} />
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Новая группа */}
      {showNewGroup && (
        <div style={{ margin: "6px 10px 2px", padding: 10, background: t.bgCard, border: `1px solid ${t.border}`, borderRadius: t.r.md, display: "flex", flexDirection: "column", gap: 6 }}>
          <div style={{ fontSize: 10.5, color: t.textMuted, fontFamily: t.monoFont }}>{v2Label(t, "НОВАЯ ГРУППА")}</div>
          <input style={input} placeholder="Название группы…" value={groupName} onChange={(e) => setGroupName(e.target.value)} />
          <input
            style={input}
            placeholder="Добавить участников…"
            onChange={async (e) => {
              const v = e.target.value;
              if (v.length >= 2) { const res = await userApi.search(v); setGroupSearch(res.data.filter((u) => u.id !== currentUser.id)); } else setGroupSearch([]);
            }}
          />
          {groupSearch.map((u) => (
            <div key={u.id} className="v2-row" style={{ display: "flex", alignItems: "center", gap: 6, padding: "3px 4px", cursor: "pointer", borderRadius: t.r.sm }} onClick={() => {
              if (!selectedForGroup.find((x) => x.id === u.id)) setSelectedForGroup([...selectedForGroup, u]);
            }}>
              <V2Avatar t={t} name={u.username} url={u.avatar_url} size={22} />
              <span style={{ color: t.text, fontSize: 12.5, fontFamily: t.ui }}>{u.username}</span>
            </div>
          ))}
          {selectedForGroup.length > 0 && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
              {selectedForGroup.map((u) => (
                <Pill key={u.id} t={t} size="md" style={{ gap: 6, cursor: "default" }}>
                  {u.username}
                  <span style={{ cursor: "pointer", fontWeight: 800 }} onClick={() => setSelectedForGroup(selectedForGroup.filter((x) => x.id !== u.id))}>×</span>
                </Pill>
              ))}
            </div>
          )}
          <label style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer", color: t.textDim, fontSize: 11.5, fontFamily: t.ui }}>
            <input type="checkbox" checked={groupAllowAllWrite} onChange={(e) => setGroupAllowAllWrite(e.target.checked)} style={{ accentColor: t.accent }} />
            Писать могут все
          </label>
          <div style={{ fontSize: 10.5, color: t.textMuted, fontFamily: t.ui, marginLeft: 22 }}>
            {groupAllowAllWrite ? "Обычная группа — пишут все" : "Канал — пишет только создатель, остальные читают"}
          </div>
          <div style={{ display: "flex", gap: 6, marginTop: 4 }}>
            <Btn t={t} kind="primary" size="sm" onClick={createGroup}>Создать</Btn>
            <Btn t={t} kind="soft" size="sm" onClick={() => { setShowNewGroup(false); setGroupSearch([]); }}>Отмена</Btn>
          </div>
        </div>
      )}

      {/* Список */}
      <div style={{ flex: 1, overflowY: "auto", minHeight: 0, paddingBottom: 6 }}>
        {filter !== "dm" && (
          <>
            <SectionLabel t={t} text="Группы" count={groups.length} action={
              <button type="button" title="Создать группу" onClick={() => setShowNewGroup(true)} style={{ background: "none", border: "none", color: "inherit", cursor: "pointer", display: "inline-flex", padding: 2 }}><Icon name="plus" size={13} style={{ verticalAlign: 0 }} /></button>
            } />
            {groups.map(row)}
            {groups.length === 0 && <div style={{ padding: "2px 16px 6px", fontSize: 11, color: t.textMuted, fontFamily: t.ui }}>{filter === "unread" ? "непрочитанных нет" : q ? "ничего не найдено" : "групп пока нет — создай +"}</div>}
          </>
        )}
        {filter !== "groups" && (
          <>
            <SectionLabel t={t} text="Личные" count={dms.length} action={
              <button type="button" title="Найти человека" onClick={() => searchRef.current?.focus()} style={{ background: "none", border: "none", color: "inherit", cursor: "pointer", display: "inline-flex", padding: 2 }}><Icon name="plus" size={13} style={{ verticalAlign: 0 }} /></button>
            } />
            {dms.map(row)}
            {dms.length === 0 && <div style={{ padding: "2px 16px 6px", fontSize: 11, color: t.textMuted, fontFamily: t.ui }}>{filter === "unread" ? "непрочитанных нет" : q ? "ничего не найдено" : "найди друга в поиске"}</div>}
          </>
        )}
      </div>

      {/* Автообновление */}
      {updateStatus === "available" && isDebInstall && (
        <div style={{ ...bannerBase, background: t.accentSoft, color: t.accent, border: `1px solid ${t.accent}44`, cursor: "pointer" }} onClick={() => (window as any).electron?.openExternal("https://github.com/Papa-Gandola/gandolachat/releases/latest")}>
          Доступна новая версия — скачать <Icon name="external" size={12} />
        </div>
      )}
      {showUpdateBanner && updateStatus === "not-available" && (
        <div style={{ ...bannerBase, background: t.bgCard, color: t.textDim, border: `1px solid ${t.border}` }}>У вас последняя версия, че ты тут забыл</div>
      )}
      {updateStatus === "downloading" && (
        <div style={{ ...bannerBase, background: t.bgCard, color: t.warning, border: `1px solid ${t.warning}55` }}>Загрузка обновления… {updatePercent}%</div>
      )}
      {updateStatus === "ready" && (
        <div style={{ ...bannerBase, background: t.bgCard, color: t.success, border: `1px solid ${t.success}55`, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <span>Обновление готово</span>
          <Btn t={t} kind="primary" size="sm" onClick={() => (window as any).electron?.installUpdate()}>Обновить</Btn>
        </div>
      )}

      {/* Контекстное меню чата */}
      {chatContextMenu && (
        <>
          <div style={{ position: "fixed", inset: 0, zIndex: 99 }} onClick={() => setChatContextMenu(null)} />
          <div style={{ position: "fixed", left: chatContextMenu.x, top: chatContextMenu.y, zIndex: 200, minWidth: 180, padding: 4, background: t.bgElevated, border: `1px solid ${t.borderStrong}`, borderRadius: t.r.md, boxShadow: t.shadow }}>
            <button
              type="button"
              style={{ display: "flex", alignItems: "center", gap: 8, width: "100%", background: "none", border: "none", padding: "8px 12px", fontSize: 12.5, textAlign: "left", borderRadius: t.r.sm, cursor: "pointer", color: t.danger, fontFamily: t.ui }}
              onClick={async () => {
                const c = chatContextMenu.chat;
                setChatContextMenu(null);
                if (!confirm(`Удалить чат ${c.is_group ? c.name : "?"}`)) return;
                try {
                  await chatApi.deleteChat(c.id);
                  onChatsUpdate(chats.filter((x) => x.id !== c.id));
                } catch (err: any) {
                  alert(err.response?.data?.detail || "Ошибка удаления");
                }
              }}
            ><Icon name="trash" size={14} style={{ verticalAlign: 0 }} />Удалить чат</button>
          </div>
        </>
      )}

      {/* Карточка пользователя */}
      <div style={{ padding: "8px 10px", borderTop: `1px solid ${t.border}`, background: t.bgHeader, display: "flex", alignItems: "center", gap: 8, position: "relative", zIndex: 2 }}>
        <label style={{ cursor: "pointer" }} title="Сменить аватар">
          <V2Avatar t={t} name={currentUser.username} url={currentUser.avatar_url} size={32} online frame={currentUser.comp_frame ? "#c6ff3d" : null} />
          <input type="file" accept="image/*" style={{ display: "none" }} onChange={uploadAvatar} />
        </label>
        <div style={{ flex: 1, minWidth: 0, cursor: "pointer" }} onClick={onOpenProfile} role="button" title="Открыть профиль">
          <Nick t={t} name={currentUser.username} user={currentUser} size={12.5} withLevel />
          <div style={{ color: t.textDim, fontSize: 11, fontFamily: t.ui, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{currentUser.status || (t.mono ? "// статус не задан" : "статус не задан")}</div>
        </div>
        {/* Микрофон и звук — только пока идёт звонок (хозяин 16.12: «зачем-то
            отображаются» на главной) */}
        {call.inCall && (
          <>
            <Btn t={t} size="sm" icon={call.muted ? "mic-off" : "mic"} kind={call.muted ? "danger" : "accentSoft"}
                 title={call.muted ? "Включить микрофон" : "Выключить микрофон"}
                 onClick={() => window.dispatchEvent(new CustomEvent("gandola-call-toggle-mic"))} />
            <Btn t={t} size="sm" icon={call.deafened ? "headphones-off" : "headphones"} kind={call.deafened ? "danger" : "accentSoft"}
                 title={call.deafened ? "Включить звук" : "Заглушить всех"}
                 onClick={() => window.dispatchEvent(new CustomEvent("gandola-call-toggle-deafen"))} />
          </>
        )}
      </div>
    </aside>
  );
}
