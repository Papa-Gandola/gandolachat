import React, { useEffect, useState } from "react";
import { ChatOut, UserOut, chatApi, userApi } from "../services/api";
import { wsService } from "../services/ws";
import { useDotaPlaying } from "../services/presence";
import { titleOf } from "../components/cosmetics";
import Icon from "../components/Icon";
import { V2Theme } from "./theme";
import { Btn, Corners, Dot, Nick, SectionLabel, V2Avatar } from "./primitives";

// Панель участников группы (макет v2/shell.jsx, V2Members): блок «В созвоне»
// с кнопкой входа, «В Доте», «Онлайн» с ролями, «Офлайн»; добавить
// участника, покинуть / удалить группу — как в классическом MemberList.

interface Props {
  t: V2Theme;
  chat: ChatOut;
  currentUser: UserOut;
  onChatUpdate: (chat: ChatOut) => void;
  onDeleteChat?: () => void;
  onOpenProfile?: (u: UserOut) => void;
  activeCallUsers?: number[];
  inCallHere?: boolean;
  onJoinCall?: () => void;
  onTakeOverCall?: () => void;
  onClose?: () => void;
  width?: number;
}

export default function V2Members({ t, chat, currentUser, onChatUpdate, onDeleteChat, onOpenProfile, activeCallUsers = [], inCallHere, onJoinCall, onTakeOverCall, onClose, width = 220 }: Props) {
  const [search, setSearch] = useState("");
  const [results, setResults] = useState<UserOut[]>([]);
  const [online, setOnline] = useState<Set<number>>(new Set());
  const dotaPlaying = useDotaPlaying();

  useEffect(() => {
    chatApi.getOnlineUsers().then((res) => setOnline(new Set(res.data.online_user_ids))).catch(() => {});
    const onOn = (d: any) => setOnline((prev) => new Set([...prev, d.user_id]));
    const onOff = (d: any) => setOnline((prev) => { const n = new Set(prev); n.delete(d.user_id); return n; });
    wsService.on("user_online", onOn);
    wsService.on("user_offline", onOff);
    return () => { wsService.off("user_online", onOn); wsService.off("user_offline", onOff); };
  }, []);

  // Запрос «добавить участника» из страницы информации о группе
  useEffect(() => {
    const h = (e: Event) => { if ((e as CustomEvent).detail?.chatId === chat.id) (document.querySelector("[data-v2-members-add]") as HTMLInputElement | null)?.focus(); };
    window.addEventListener("focus-add-member", h);
    return () => window.removeEventListener("focus-add-member", h);
  }, [chat.id]);

  if (!chat.is_group) return null;

  async function searchUsers(q: string) {
    setSearch(q);
    if (q.length < 2) { setResults([]); return; }
    const res = await userApi.search(q);
    setResults(res.data.filter((u) => !chat.members.find((m) => m.id === u.id)));
  }
  async function addMember(user: UserOut) {
    await chatApi.addMember(chat.id, user.id);
    onChatUpdate({ ...chat, members: [...chat.members, user] });
    setSearch(""); setResults([]);
  }

  const role = (m: UserOut) => m.id === chat.created_by ? "создатель" : (chat.admin_ids || []).includes(m.id) ? "админ" : null;
  const inCall = chat.members.filter((m) => activeCallUsers.includes(m.id));
  const inDota = chat.members.filter((m) => !activeCallUsers.includes(m.id) && dotaPlaying.has(m.id));
  const onlineList = chat.members.filter((m) => !activeCallUsers.includes(m.id) && !dotaPlaying.has(m.id) && (online.has(m.id) || m.id === currentUser.id));
  const offline = chat.members.filter((m) => !activeCallUsers.includes(m.id) && !dotaPlaying.has(m.id) && !online.has(m.id) && m.id !== currentUser.id);

  const Row = ({ u, sub, right, dim }: { u: UserOut; sub?: React.ReactNode; right?: React.ReactNode; dim?: boolean }) => (
    <div className="v2-row" onClick={() => onOpenProfile?.(u)} style={{ display: "flex", alignItems: "center", gap: 9, padding: "5px 12px", cursor: "pointer", borderRadius: t.r.md, opacity: dim ? 0.55 : 1 }}>
      <V2Avatar t={t} name={u.username} url={u.avatar_url} size={28} online={online.has(u.id) || u.id === currentUser.id} inDota={dotaPlaying.has(u.id)} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <Nick t={t} name={u.id === currentUser.id ? `${u.username} (вы)` : u.username} user={u} size={12.5} withLevel />
        {(sub || titleOf(u)) && <div style={{ fontSize: 10.5, color: t.textMuted, fontFamily: t.monoFont, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{sub || `«${titleOf(u)}»`}</div>}
      </div>
      {right}
    </div>
  );

  return (
    <aside aria-label="Участники" data-v2-members style={{ width, background: t.bgSidebar, borderLeft: `1px solid ${t.border}`, display: "flex", flexDirection: "column", minHeight: 0, flexShrink: 0, height: "100%" }}>
      <div style={{ height: 48, display: "flex", alignItems: "center", padding: "0 8px 0 12px", borderBottom: `1px solid ${t.border}`, gap: 6, flexShrink: 0 }}>
        <span style={{ fontSize: 12.5, fontWeight: 600, color: t.text, fontFamily: t.ui, flex: 1 }}>Участники <span style={{ color: t.textMuted, fontFamily: t.monoFont }}>{chat.members.length}/7</span></span>
        {chat.members.length < 7 && <Btn t={t} size="sm" icon="plus" title="Добавить участника" onClick={() => (document.querySelector("[data-v2-members-add]") as HTMLInputElement | null)?.focus()} />}
        {onClose && <Btn t={t} size="sm" icon="chevron-right" title="Скрыть панель" onClick={onClose} />}
      </div>
      <div style={{ flex: 1, overflowY: "auto", minHeight: 0, paddingBottom: 8 }}>
        {inCall.length > 0 && (
          <div style={{ margin: 10, padding: 10, borderRadius: t.r.md, background: t.bgCard, border: `1px solid ${t.success}44`, position: "relative" }}>
            <Corners t={t} color={t.success} size={8} />
            <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 6 }}>
              <Dot t={t} color={t.success} blink />
              <span style={{ fontSize: 11, fontWeight: 700, color: t.success, fontFamily: t.monoFont, letterSpacing: 0.5 }}>В СОЗВОНЕ · {inCall.length}</span>
            </div>
            {inCall.map((u) => <Row key={u.id} u={u} />)}
            {inCallHere ? <div style={{ fontSize: 11, color: t.textMuted, fontFamily: t.monoFont, textAlign: "center", marginTop: 6 }}>вы в звонке</div>
              : activeCallUsers.includes(currentUser.id) ? <Btn t={t} kind="soft" size="sm" icon="phone" style={{ width: "100%", marginTop: 6 }} onClick={onTakeOverCall}>Перейти сюда</Btn>
              : <Btn t={t} kind="primary" size="sm" icon="phone" style={{ width: "100%", marginTop: 6 }} onClick={onJoinCall}>Присоединиться</Btn>}
          </div>
        )}
        {inDota.length > 0 && <>
          <SectionLabel t={t} text="В Доте" count={inDota.length} />
          {inDota.map((u) => <Row key={u.id} u={u} sub={role(u) || "в игре"} right={<Icon name="pad" size={13} style={{ color: t.danger, verticalAlign: 0 }} />} />)}
        </>}
        <SectionLabel t={t} text="Онлайн" count={onlineList.length} />
        {onlineList.map((u) => <Row key={u.id} u={u} sub={role(u)} />)}
        {onlineList.length === 0 && <div style={{ padding: "2px 14px", fontSize: 11, color: t.textMuted, fontFamily: t.ui }}>никого</div>}
        {offline.length > 0 && <>
          <SectionLabel t={t} text="Офлайн" count={offline.length} />
          {offline.map((u) => <Row key={u.id} u={u} sub={role(u)} dim />)}
        </>}
        {chat.members.length < 7 && (
          <div style={{ padding: "10px 10px 0" }}>
            <input data-v2-members-add placeholder="Добавить участника…" value={search} onChange={(e) => searchUsers(e.target.value)}
                   style={{ width: "100%", background: t.bgInput, border: `1px solid ${t.border}`, borderRadius: t.r.md, padding: "7px 10px", fontSize: 12, color: t.text, fontFamily: t.ui, outline: "none" }} />
            {results.map((u) => (
              <div key={u.id} className="v2-row" onClick={() => addMember(u)} style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 4px", cursor: "pointer", borderRadius: t.r.sm }}>
                <V2Avatar t={t} name={u.username} url={u.avatar_url} size={24} />
                <span style={{ fontSize: 12.5, color: t.text, fontFamily: t.ui }}>{u.username}</span>
              </div>
            ))}
          </div>
        )}
      </div>
      <div style={{ padding: 10, borderTop: `1px solid ${t.border}`, display: "flex", flexDirection: "column", gap: 6, flexShrink: 0 }}>
        <Btn t={t} kind="soft" size="sm" icon="logout" style={{ width: "100%" }} onClick={async () => { if (!confirm("Покинуть группу?")) return; await chatApi.leaveChat(chat.id); window.location.reload(); }}>Покинуть группу</Btn>
        {onDeleteChat && <Btn t={t} kind="danger" size="sm" icon="trash" style={{ width: "100%" }} onClick={() => { if (confirm("Удалить группу для всех?")) onDeleteChat(); }}>Удалить группу</Btn>}
      </div>
    </aside>
  );
}
