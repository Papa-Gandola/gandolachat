import React, { useEffect } from "react";
import { ChatOut, MessageOut, UserOut, chatApi, getFileUrl, pollsApi } from "../services/api";
import { wsService } from "../services/ws";
import { useChatLogic } from "../components/useChatLogic";
import { PollComposeModal, ReminderModal, ReadBar, ReadStatus } from "../components/ChatArea";
import EmojiPicker from "../components/EmojiPicker";
import MentionPopup from "../components/MentionPopup";
import FormattedText from "../components/FormattedText";
import { bubbleStyle } from "../components/cosmetics";
import { filePreview, markerPreview } from "../services/markers";
import { VoicePlayer } from "../components/VoicePlayer";
import { VideoPlayer } from "../components/VideoPlayer";
import { CircleMessage, isCircleName } from "../components/CircleMessage";
import { CircleRecorder } from "../components/CircleRecorder";
import Icon from "../components/Icon";
import { Emoji, PreviewText } from "../components/Emoji";
import { V2Theme, v2Label } from "./theme";
import { Btn, Chip, Dot, Kbd, Nick, Pill, Scanlines, V2Avatar } from "./primitives";
import { isCardMessage, V2CallCard, V2DotaCard, V2PokerCard, V2PollCard, V2QuestCard, V2ReminderCard } from "./cards";

// Переписка нового интерфейса (макет v2/chat.jsx): та же логика, что у
// классического ChatArea (хук useChatLogic), другая разметка — группировка
// по автору, hover-панель действий, служебные карточки вне пузыря,
// индикатор доставки внутри пузыря, композер с форматированием внутри поля.

interface Props {
  t: V2Theme;
  chat: ChatOut;
  currentUser: UserOut;
  onStartCall: () => void;
  activeCallUsers?: number[];
  onJoinCall?: () => void;
  onTakeOverCall?: () => void;
  inCallHere?: boolean;
  allChats?: ChatOut[];
  onOpenProfile?: (user: UserOut) => void;
  onOpenChatInfo?: (chat: ChatOut) => void;
  onOpenPoker?: () => void;
  pokerTables?: number;
  compact?: boolean;
  pendingOpenSearch?: boolean;
  pendingAddMember?: boolean;
  onPendingHandled?: () => void;
  membersOpen?: boolean;
  onToggleMembers?: () => void;
}

const REACTIONS = ["🤡", "💀", "🗿", "😭", "💩", "🤮", "👺", "🫠", "🤯", "😈", "👻", "🤓", "❤️", "👍", "👎", "🔥", "💯", "😂", "🤣", "😍", "🥺", "😤", "🤬", "🥴", "🫡", "🤝", "🙏", "💅"];

export default function V2ChatArea(props: Props) {
  const { t, chat, currentUser, onStartCall, activeCallUsers, onJoinCall, onTakeOverCall, inCallHere, allChats = [], onOpenProfile, onOpenChatInfo, onOpenPoker, pokerTables, compact = false, pendingOpenSearch, pendingAddMember, onPendingHandled, membersOpen, onToggleMembers } = props;
  const L = useChatLogic({ chat, currentUser, pendingOpenSearch, pendingAddMember, onPendingHandled });
  const {
    mentionsMe, mentionNames, mentionQuery, mentionItems, mentionIndex, setMentionIndex, updateMention, insertMention, handleMentionKey,
    text, setText, loading, searchQuery, setSearchQuery, searchResults, setSearchResults, editingMsg, setEditingMsg,
    replyTo, setReplyTo, contextMenu, setContextMenu, showSearch, setShowSearch, dragOver, setDragOver, dragCounterRef,
    showEmoji, setShowEmoji, showReminderModal, setShowReminderModal, showPollModal, setShowPollModal, polls, setPolls,
    showCircle, setShowCircle, sendFile,
    pins, showPinsList, setShowPinsList, previewImage, setPreviewImage, imgCtxMenu, setImgCtxMenu, onlineUserIds,
    reactions, showReactionPicker, setShowReactionPicker, forwardMsg, setForwardMsg, readBy, dotaReady, chatMuted, setChatMuted,
    sendFlash, highlightMsgId, pendingAttachments, setPendingAttachments, uploadingPack, otherLastSeenAt,
    atBottom, unreadSinceScroll, bottomRef, fileRef, textInputRef, editInputRef, messagesRef,
    handleMessagesScroll, jumpToBottom, applyFormat, resetInlineFormat, canPin, loadPoll, togglePin, scrollToMessage,
    handleTyping, sendMessage, queueFiles, handleFileInput, handleDrop, sendAttachmentPack, removePendingAttachment, setPendingCaption,
    handleEditSave, handleDelete, handleSearch, getChatTitle, formatTime, isImage, isAudio, isVoiceName, isVideo,
    formatLastSeen, typingText, downloadImage, copyImage, openImgCtxMenu, grouped,
  } = L;

  // Пикер реакций закрывается кликом мимо (как контекстное меню в хуке)
  useEffect(() => {
    const close = () => setShowReactionPicker(null);
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, []);

  const ui: React.CSSProperties = { fontFamily: t.ui };
  const mono: React.CSSProperties = { fontFamily: t.monoFont };
  const other = chat.is_group ? null : chat.members.find((m) => m.id !== currentUser.id) || null;
  const otherOnline = !!other && onlineUserIds.has(other.id);
  const onlineCount = chat.members.filter((m) => onlineUserIds.has(m.id)).length;
  const isLockedChannel = chat.is_group && chat.allow_all_write === false && chat.created_by !== currentUser.id;
  const padX = compact ? 12 : 24;

  const title = getChatTitle();
  const sub: React.ReactNode = typingText
    ? <span style={{ color: t.accent }}>{t.mono ? "> " : ""}{typingText}</span>
    : other
      ? (otherOnline ? "в сети" : (formatLastSeen(otherLastSeenAt !== undefined ? otherLastSeenAt : other.last_seen) || other.status || "не в сети"))
      : chat.is_notes ? "только вы"
      : `${chat.members.length} участников · ${onlineCount} в сети${(activeCallUsers?.length ?? 0) > 0 ? ` · ${activeCallUsers!.length} в созвоне` : ""}`;

  function openMenuAt(e: React.MouseEvent, msg: MessageOut) {
    e.preventDefault();
    e.stopPropagation();
    const MENU_W = 252;
    const MENU_H = msg.sender_id === currentUser.id ? 330 : 265;
    const flipX = e.clientX + MENU_W + 8 > window.innerWidth;
    const flipY = e.clientY + MENU_H + 8 > window.innerHeight;
    setContextMenu({ x: e.clientX, y: e.clientY, flipX, flipY, msg });
  }

  function react(msg: MessageOut, emoji: string, remove: boolean) {
    wsService.send({ type: remove ? "remove_reaction" : "reaction", message_id: msg.id, chat_id: chat.id, emoji });
  }

  // ── Карточка вне пузыря ─────────────────────────────────────────
  function renderCard(msg: MessageOut, senderMember: UserOut | undefined): React.ReactNode {
    const c = msg.content || "";
    const time = formatTime(msg.created_at);
    const pollMatch = c.match(/^\/poll (\d+)$/);
    if (pollMatch) {
      const pollId = Number(pollMatch[1]);
      return <V2PollCard t={t} poll={polls[pollId]} pollId={pollId} chatId={chat.id} canModerate={chat.is_group && canPin} currentUserId={currentUser.id}
                         onNeedLoad={loadPoll} onChanged={(pl) => setPolls((prev) => ({ ...prev, [pl.id]: pl }))} members={chat.members} time={time} dense={compact} />;
    }
    const pokerMatch = c.match(/^\/poker_table (\d+)$/);
    if (pokerMatch) return <V2PokerCard t={t} tableId={Number(pokerMatch[1])} chatId={chat.id} senderName={msg.sender_username} time={time} dense={compact} />;
    if (c === "/dota_call") {
      return <V2DotaCard t={t} msgId={msg.id} chatId={chat.id} senderName={msg.sender_username} ready={dotaReady[msg.id] || []} myId={currentUser.id}
                         gold={(senderMember?.comp_max_level ?? 0) >= 10} members={chat.members} time={time} dense={compact} />;
    }
    if (c.startsWith("/quest_card ")) {
      let qp: any = null;
      try { qp = JSON.parse(c.slice(12)); } catch { /* текстом */ }
      if (qp) {
        // Аватар героя карточки: участник по user_id из payload, иначе
        // отправитель (поллер постит карточку от имени самого игрока)
        const hero = typeof qp.user_id === "number" ? chat.members.find((m) => m.id === qp.user_id) : undefined;
        return <V2QuestCard t={t} payload={qp} senderName={msg.sender_username} avatarUrl={hero?.avatar_url ?? msg.sender_avatar} time={time} dense={compact} />;
      }
    }
    if (chat.is_notes && c.startsWith("/reminder ")) {
      let rp: any = null;
      try { rp = JSON.parse(c.slice(10)); } catch { /* текстом */ }
      if (rp) return <V2ReminderCard t={t} payload={rp} dense={compact} />;
    }
    const callMatch = c.match(/^\/call_record (completed|missed|declined|cancelled)\|(\d+)\|(\d+)\|(\d+)$/);
    if (callMatch) {
      return <V2CallCard t={t} kind={callMatch[1] as any} durationSec={Number(callMatch[2])} participants={Number(callMatch[3])} initiatorId={Number(callMatch[4])}
                         currentUserId={currentUser.id} time={time} onCall={chat.is_notes ? undefined : onStartCall} dense={compact} />;
    }
    return null;
  }

  // ── Обычное сообщение ───────────────────────────────────────────
  function renderMessage(msg: MessageOut, first: boolean) {
    const mine = msg.sender_id === currentUser.id;
    const senderMember = chat.members.find((m) => m.id === msg.sender_id);
    const pending = msg.id < 0;
    // Кружок без подписи рисуется без пузыря — текст и время обычным цветом
    const bareCircle = isCircleName(msg.file_name) && !msg.content;
    const ink = mine && !bareCircle ? t.mineInk : t.text;
    const dim = mine && !bareCircle ? t.mineInk + "99" : t.textMuted;
    const list = reactions.get(msg.id) || [];
    const counts = list.reduce((acc: Record<string, number>, r) => { acc[r.emoji] = (acc[r.emoji] || 0) + 1; return acc; }, {});
    const pinned = pins.some((pn) => pn.message_id === msg.id);
    let status: ReadStatus = "sent";
    if (mine) {
      if (pending) status = "sending";
      else {
        const others = chat.members.filter((m) => m.id !== currentUser.id);
        const anyRead = others.some((m) => (readBy.get(m.id) || 0) >= msg.id);
        const allRead = others.length > 0 && others.every((m) => (readBy.get(m.id) || 0) >= msg.id);
        status = allRead ? "read" : anyRead ? "delivered" : "sent";
      }
    }
    const actionBtn: React.CSSProperties = { width: 26, height: 26, border: "none", background: "transparent", color: t.textDim, borderRadius: t.r.sm, cursor: "pointer", display: "inline-flex", alignItems: "center", justifyContent: "center" };
    return (
      <div
        key={msg.id}
        data-msg-id={msg.id}
        className={`v2-msg ${highlightMsgId === msg.id ? "msg-highlight" : ""} ${mentionsMe(msg) ? "msg-mentions-me" : ""}`}
        style={{ display: "flex", justifyContent: mine ? "flex-end" : "flex-start", padding: `${first ? 8 : 1}px ${padX}px 1px`, position: "relative" }}
        onDoubleClick={(e) => {
          if (editingMsg?.id === msg.id) return;
          if ((e.target as HTMLElement).closest(".msg-content")) return;
          setReplyTo(msg);
        }}
        onContextMenu={(e) => openMenuAt(e, msg)}
      >
        {/* Панель действий при наведении */}
        {!pending && editingMsg?.id !== msg.id && (
          <div role="toolbar" className="v2-actions" style={{ position: "absolute", top: -14, [mine ? "right" : "left"]: padX, display: "flex", gap: 1, padding: 2, borderRadius: t.r.md, background: t.bgElevated, border: `1px solid ${t.borderStrong}`, boxShadow: t.shadow, zIndex: 3 }}>
            <button type="button" style={actionBtn} title="Реакция" onClick={(e) => { e.stopPropagation(); setShowReactionPicker(showReactionPicker === msg.id ? null : msg.id); }}><Icon name="smile" size={14} style={{ verticalAlign: 0 }} /></button>
            <button type="button" style={actionBtn} title="Ответить" onClick={() => setReplyTo(msg)}><Icon name="reply" size={14} style={{ verticalAlign: 0 }} /></button>
            <button type="button" style={actionBtn} title="Переслать" onClick={() => setForwardMsg(msg)}><Icon name="forward" size={14} style={{ verticalAlign: 0 }} /></button>
            {canPin && <button type="button" style={{ ...actionBtn, color: pinned ? t.accent : t.textDim }} title={pinned ? "Открепить" : "Закрепить"} onClick={() => togglePin(msg.id)}><Icon name="pin" size={14} style={{ verticalAlign: 0 }} /></button>}
            {mine && <button type="button" style={actionBtn} title="Изменить" onClick={() => setEditingMsg(msg)}><Icon name="edit" size={14} style={{ verticalAlign: 0 }} /></button>}
            <button type="button" style={actionBtn} title="Ещё" onClick={(e) => openMenuAt(e, msg)}><Icon name="more" size={14} style={{ verticalAlign: 0 }} /></button>
            {showReactionPicker === msg.id && (
              <div onClick={(e) => e.stopPropagation()} style={{ position: "absolute", top: "100%", [mine ? "right" : "left"]: 0, marginTop: 4, width: 300, display: "flex", flexWrap: "wrap", gap: 2, padding: 6, background: t.bgElevated, border: `1px solid ${t.borderStrong}`, borderRadius: t.r.md, boxShadow: t.shadow, zIndex: 4 }}>
                {REACTIONS.map((e) => (
                  <button key={e} type="button" className="v2-btn" style={{ background: "none", border: "none", fontSize: 18, padding: 3, borderRadius: t.r.sm, cursor: "pointer" }}
                          onClick={() => { react(msg, e, list.some((r) => r.emoji === e && r.userId === currentUser.id)); setShowReactionPicker(null); }}><Emoji e={e} /></button>
                ))}
              </div>
            )}
          </div>
        )}
        {!mine && (
          <div style={{ width: compact ? 28 : 34, marginRight: compact ? 8 : 10, flexShrink: 0 }}>
            {first && <div style={{ cursor: "pointer" }} onClick={() => senderMember && onOpenProfile?.(senderMember)}><V2Avatar t={t} name={msg.sender_username} url={msg.sender_avatar} size={compact ? 28 : 34} /></div>}
          </div>
        )}
        <div style={{ maxWidth: compact ? "82%" : "64%", minWidth: 0 }}>
          {first && !mine && (
            <div style={{ display: "flex", alignItems: "baseline", gap: 8, marginBottom: 3, paddingLeft: 2, cursor: "pointer" }} onClick={() => senderMember && onOpenProfile?.(senderMember)}>
              <Nick t={t} name={msg.sender_username} user={senderMember} size={13} withLevel withTitle />
              <span style={{ ...mono, fontSize: 10.5, color: t.textMuted }}>{formatTime(msg.created_at)}</span>
            </div>
          )}
          <div className="v2-bubble" style={{
            padding: msg.file_url && isImage(msg.file_url) && !msg.content ? 4 : "8px 12px",
            background: mine ? t.mine : t.bgPanel, color: ink,
            borderRadius: t.r.bubble, borderTopLeftRadius: !mine && !first ? 6 : t.r.bubble, borderTopRightRadius: mine && !first ? 6 : t.r.bubble,
            border: mine ? "none" : `1px solid ${t.border}`,
            ...bubbleStyle(senderMember),
            fontSize: 13.5, lineHeight: 1.45, fontFamily: "var(--font-sans)", position: "relative",
            boxShadow: t.decor && mine ? t.glow(t.mine) : undefined,
            // Кружок без подписи — без пузыря (как в Telegram)
            ...(bareCircle ? { padding: 0, background: "transparent", border: "none", boxShadow: "none" } : {}),
            opacity: pending ? 0.7 : 1,
          }}>
            {msg.reply_to_id && msg.reply_to_username && (
              <div onClick={(e) => { e.stopPropagation(); scrollToMessage(msg.reply_to_id!); }} title="Перейти к сообщению"
                   style={{ display: "flex", gap: 8, padding: "4px 8px", marginBottom: 6, borderRadius: t.r.sm, cursor: "pointer", background: mine && !bareCircle ? "rgba(0,0,0,0.18)" : t.bgHeader, borderLeft: `2px solid ${mine && !bareCircle ? t.mineInk : t.accent}` }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ ...ui, fontSize: 10.5, fontWeight: 700, color: mine && !bareCircle ? t.mineInk : t.accent }}>{msg.reply_to_username}</div>
                  <div style={{ ...ui, fontSize: 11.5, color: mine ? t.mineInk + "cc" : t.textDim, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: 320 }}>{msg.reply_to_content ? <FormattedText text={markerPreview(msg.reply_to_content) ?? msg.reply_to_content} staticSpoiler /> : "…"}</div>
                </div>
              </div>
            )}
            {editingMsg?.id === msg.id ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 260 }}>
                <div ref={editInputRef} contentEditable suppressContentEditableWarning
                     style={{ background: t.bgInput, color: t.text, borderRadius: t.r.sm, padding: "6px 10px", fontSize: 13, outline: "none", whiteSpace: "pre-wrap", wordBreak: "break-word", minHeight: 32, maxHeight: 200, overflowY: "auto", cursor: "text", userSelect: "text", border: `1px solid ${t.accent}66`, ...ui }}
                     onInput={(e) => { const d = e.currentTarget; d.style.height = "auto"; d.style.height = Math.min(d.scrollHeight, 200) + "px"; }}
                     onKeyDown={(e) => {
                       if (e.key === "Enter" && !e.ctrlKey && !e.shiftKey) { e.preventDefault(); handleEditSave(); }
                       if (e.key === "Escape") { e.stopPropagation(); setEditingMsg(null); }
                       if (e.ctrlKey && !e.shiftKey && e.code === "KeyB") { e.preventDefault(); if (!e.repeat) document.execCommand("bold"); }
                       if (e.ctrlKey && !e.shiftKey && e.code === "KeyI") { e.preventDefault(); if (!e.repeat) document.execCommand("italic"); }
                       if (e.ctrlKey && !e.shiftKey && e.code === "KeyU") { e.preventDefault(); if (!e.repeat) document.execCommand("underline"); }
                       if (e.ctrlKey && e.shiftKey && e.code === "KeyX") { e.preventDefault(); if (!e.repeat) document.execCommand("strikeThrough"); }
                     }} />
                <div style={{ display: "flex", gap: 6, justifyContent: "flex-end" }}>
                  <Btn t={t} kind="primary" size="sm" icon="check" onClick={handleEditSave}>Сохранить</Btn>
                  <Btn t={t} kind="soft" size="sm" icon="x" onClick={() => setEditingMsg(null)}>Отмена</Btn>
                </div>
              </div>
            ) : (
              msg.content && <p className="msg-content" style={{ margin: 0, color: "inherit", wordBreak: "break-word", whiteSpace: "pre-wrap" }}><FormattedText text={msg.content} mentionNames={mentionNames} /></p>
            )}
            {msg.file_url && (
              isImage(msg.file_url) ? (
                <img src={getFileUrl(msg.file_url)} alt={msg.file_name || "image"} style={{ maxWidth: 360, maxHeight: 280, borderRadius: t.r.md, display: "block", cursor: "pointer", marginTop: msg.content ? 6 : 0 }}
                     onDragStart={(e) => e.dataTransfer.setData("gandola/internal-image", "1")} onClick={() => setPreviewImage(getFileUrl(msg.file_url!))}
                     onContextMenu={(e) => openImgCtxMenu(e, getFileUrl(msg.file_url!), msg.file_name || "image")} />
              ) : isCircleName(msg.file_name) ? (
                <CircleMessage src={getFileUrl(msg.file_url)} poster={msg.poster_url ? getFileUrl(msg.poster_url) : null} expired={!!msg.file_expired} accent={t.accent} />
              ) : isAudio(msg.file_url) || isVoiceName(msg.file_name) ? (
                <VoicePlayer src={getFileUrl(msg.file_url)} name={msg.file_name} voice={isVoiceName(msg.file_name)} isNeo={t.mono} />
              ) : isVideo(msg.file_url) ? (
                <VideoPlayer src={getFileUrl(msg.file_url)} name={msg.file_name} isNeo={t.mono} />
              ) : (
                <a href={getFileUrl(msg.file_url)} target="_blank" rel="noreferrer" style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 220, color: "inherit", textDecoration: "none", marginTop: msg.content ? 6 : 0 }}>
                  <span style={{ width: 36, height: 36, borderRadius: t.r.sm, background: mine ? "rgba(0,0,0,0.18)" : t.bgHeader, border: `1px solid ${mine ? "transparent" : t.border}`, display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}><Icon name="clip" size={17} /></span>
                  <span style={{ minWidth: 0 }}>
                    <span style={{ ...mono, display: "block", fontSize: 12.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{msg.file_name}</span>
                    <span style={{ ...mono, display: "block", fontSize: 10.5, color: dim }}>файл · открыть</span>
                  </span>
                  <Icon name="download" size={15} style={{ marginLeft: "auto", verticalAlign: 0 }} />
                </a>
              )
            )}
            <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 6, marginTop: 3, fontSize: 10, ...mono, color: dim }}>
              {msg.is_edited && <span>изменено</span>}
              {(!first || mine) && <span>{formatTime(msg.created_at)}</span>}
              {mine && <ReadBar status={status} />}
            </div>
          </div>
          {Object.keys(counts).length > 0 && (
            <div style={{ display: "flex", gap: 4, marginTop: 5, flexWrap: "wrap", justifyContent: mine ? "flex-end" : "flex-start" }}>
              {Object.entries(counts).map(([emoji, n]) => {
                const me = list.some((r) => r.emoji === emoji && r.userId === currentUser.id);
                return (
                  <button key={emoji} type="button" aria-pressed={me} className="v2-btn" onClick={() => react(msg, emoji, me)} title={me ? "Убрать реакцию" : "Добавить реакцию"}
                          style={{ display: "inline-flex", alignItems: "center", gap: 4, height: 22, padding: "0 7px", cursor: "pointer", borderRadius: t.r.pill, fontSize: 11.5, ...mono, background: me ? t.accentSoft : t.bgPanel, color: me ? t.accent : t.textDim, border: `1px solid ${me ? t.accent + "66" : t.border}` }}>
                    <span style={{ fontSize: 13 }}><Emoji e={emoji} /></span>{n}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  }

  // ── Лента: разделители дат + группировка по автору ──────────────
  // Каждый день — свой блок: sticky-разделитель липнет в пределах СВОЕГО дня и
  // уезжает вместе с ним, а следующий встаёт на его место. В плоском списке
  // все разделители липли к top:0 разом и накладывались друг на друга — края
  // длинной даты («── 06.12.2026 ──») торчали из-под короткого «── ВЧЕРА ──»
  // (баг хозяина 22.12).
  const feed: React.ReactNode[] = [];
  grouped.forEach((group) => {
    const day: React.ReactNode[] = [];
    day.push(
      <div key={`d-${group.date}`} style={{ display: "flex", alignItems: "center", gap: 10, padding: `10px ${padX}px 6px`, position: "sticky", top: 0, zIndex: 2 }}>
        <div style={{ flex: 1, height: 1, background: t.border }} />
        <span style={{ fontSize: 10.5, color: t.textMuted, ...mono, letterSpacing: 0.5, textTransform: "uppercase", padding: "2px 8px", background: t.bg, borderRadius: t.r.pill, border: `1px solid ${t.border}` }}>{t.mono ? `── ${group.date} ──` : group.date}</span>
        <div style={{ flex: 1, height: 1, background: t.border }} />
      </div>,
    );
    let prev: MessageOut | null = null;
    let prevWasCard = false;
    group.messages.forEach((msg) => {
      const senderMember = chat.members.find((m) => m.id === msg.sender_id);
      if (isCardMessage(msg.content, !!chat.is_notes)) {
        const card = renderCard(msg, senderMember);
        if (card) {
          day.push(<div key={msg.id} data-msg-id={msg.id} className={highlightMsgId === msg.id ? "msg-highlight" : undefined} onContextMenu={(e) => openMenuAt(e, msg)}>{card}</div>);
          prev = msg; prevWasCard = true;
          return;
        }
      }
      const inSamePack = !!(prev && msg.media_group_id && prev.media_group_id === msg.media_group_id);
      const first = !prev || prevWasCard || prev.sender_id !== msg.sender_id
        || (!inSamePack && new Date(msg.created_at).getTime() - new Date(prev.created_at).getTime() > 5 * 60000);
      day.push(renderMessage(msg, first));
      prev = msg; prevWasCard = false;
    });
    feed.push(<div key={`g-${group.date}`} data-day={group.date}>{day}</div>);
  });

  const headerBtn = (icon: any, label: string, onClick?: () => void, active?: boolean, color?: string) => (
    <Btn t={t} size="sm" icon={icon} title={label} onClick={onClick} active={active} color={color} />
  );

  return (
    <div
      data-v2-chat
      style={{ flex: 1, display: "flex", flexDirection: "column", minHeight: 0, height: "100%", position: "relative", background: t.bg, outline: dragOver ? `2px dashed ${t.accent}` : "none", outlineOffset: -2 }}
      onDragEnter={(e) => { e.preventDefault(); if (e.dataTransfer.types.includes("gandola/internal-image")) return; dragCounterRef.current++; setDragOver(true); }}
      onDragOver={(e) => e.preventDefault()}
      onDragLeave={() => { dragCounterRef.current--; if (dragCounterRef.current <= 0) { dragCounterRef.current = 0; setDragOver(false); } }}
      onDrop={handleDrop}
      onPaste={(e) => { const files = Array.from(e.clipboardData?.files || []); if (files.length > 0) { e.preventDefault(); queueFiles(files); } }}
    >
      <Scanlines t={t} />
      {/* Шапка */}
      <header style={{ height: 48, display: "flex", alignItems: "center", gap: 10, padding: "0 10px 0 14px", borderBottom: `1px solid ${t.border}`, background: t.bgHeader, flexShrink: 0, position: "relative", zIndex: 2 }}>
        <V2Avatar t={t} name={title || "?"} url={chat.is_group ? chat.avatar_url : other?.avatar_url} size={32} kind={chat.is_notes ? "notes" : chat.is_group ? (chat.allow_all_write === false ? "channel" : "group") : "user"} online={otherOnline} />
        <div style={{ flex: 1, minWidth: 0, cursor: "pointer" }} onClick={() => { if (chat.is_group) onOpenChatInfo?.(chat); else if (other) onOpenProfile?.(other); }} title={chat.is_group ? "Открыть информацию о группе" : chat.is_notes ? "" : "Открыть профиль"}>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            {other ? <Nick t={t} name={title || ""} user={other} size={14} withLevel /> : <span style={{ ...ui, color: t.text, fontSize: 14, fontWeight: 650, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{title}</span>}
            {chat.is_group && chat.allow_all_write === false && <Icon name="lock" size={12} title="Канал — пишет только создатель" style={{ color: t.textMuted, verticalAlign: 0 }} />}
            {chat.is_group && !compact && <Icon name="chevron-down" size={12} style={{ color: t.textMuted, verticalAlign: 0 }} />}
          </div>
          <div style={{ fontSize: 11, color: t.textMuted, fontFamily: t.mono ? t.monoFont : t.ui, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{sub}</div>
        </div>
        {!compact && (
          <>
            {!chat.is_notes && onOpenPoker && <Btn t={t} kind="soft" size="sm" icon="cards" title="Покерные столы этого чата" onClick={onOpenPoker}>Столы{pokerTables ? <Pill t={t} color={t.success} ink={t.bg}>{pokerTables}</Pill> : null}</Btn>}
            {headerBtn(chatMuted ? "bell-off" : "bell", chatMuted ? "Включить уведомления" : "Выключить уведомления", () => {
              const muted = JSON.parse(localStorage.getItem("mutedChats") || "[]");
              localStorage.setItem("mutedChats", JSON.stringify(chatMuted ? muted.filter((id: number) => id !== chat.id) : [...muted, chat.id]));
              setChatMuted(!chatMuted);
            }, false, chatMuted ? t.danger : undefined)}
            {headerBtn("search", "Поиск по чату", () => setShowSearch(!showSearch), showSearch)}
            {!chat.is_notes && headerBtn("phone", "Звонок", onStartCall)}
            {chat.is_group && onToggleMembers && headerBtn("users", membersOpen ? "Скрыть участников" : "Участники", onToggleMembers, membersOpen)}
          </>
        )}
      </header>

      {/* Созвон идёт — докнутая LIVE-полоса */}
      {(activeCallUsers?.length ?? 0) > 0 && (
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "6px 14px", borderBottom: `1px solid ${t.success}44`, background: `linear-gradient(90deg, ${t.success}12, ${t.bgSidebar})`, flexShrink: 0, position: "relative", zIndex: 2 }}>
          <Dot t={t} color={t.success} blink />
          <span style={{ ...mono, fontSize: 11, fontWeight: 800, color: t.success, letterSpacing: 1 }}>LIVE</span>
          <div style={{ display: "flex" }}>{activeCallUsers!.map((id, j) => { const u = id === currentUser.id ? currentUser : chat.members.find((m) => m.id === id); return <span key={id} style={{ marginLeft: j ? -8 : 0 }}><V2Avatar t={t} name={u?.username || "?"} url={u?.avatar_url} size={22} ring={t.bgSidebar} /></span>; })}</div>
          <span style={{ ...ui, fontSize: 12, color: t.text, flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            В созвоне: {activeCallUsers!.map((id) => id === currentUser.id ? "ты" : chat.members.find((m) => m.id === id)?.username ?? "кто-то").join(", ")}
          </span>
          {inCallHere ? <span style={{ ...mono, fontSize: 11, color: t.textMuted }}>вы в звонке</span>
            : activeCallUsers!.includes(currentUser.id) ? <Btn t={t} kind="soft" size="sm" icon="phone" title="Положить трубку на другом устройстве и войти здесь" onClick={onTakeOverCall}>Перейти сюда</Btn>
            : <Btn t={t} kind="primary" size="sm" icon="phone" onClick={onJoinCall}>Присоединиться</Btn>}
        </div>
      )}

      {/* Закрепы */}
      {pins.length > 0 && (
        <div style={{ position: "relative", zIndex: 2, flexShrink: 0 }}>
          <div onClick={() => scrollToMessage(pins[0].message_id)} style={{ display: "flex", alignItems: "center", gap: 10, padding: "6px 14px", borderBottom: `1px solid ${t.border}`, background: t.bgSidebar, cursor: "pointer" }}>
            <div aria-hidden="true" style={{ width: 3, height: 26, borderRadius: 2, background: t.accent }} />
            <Icon name="pin" size={13} style={{ color: t.accent, verticalAlign: 0 }} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ ...mono, fontSize: 10.5, color: t.accent, letterSpacing: 0.3 }}>{v2Label(t, `ЗАКРЕП ${pins.length} ИЗ 20`)} · {pins[0].sender_username}</div>
              <div style={{ ...ui, fontSize: 12, color: t.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}><PreviewText text={markerPreview(pins[0].content || "") || pins[0].content || (pins[0].file_name ? filePreview(pins[0].file_name) : "")} /></div>
            </div>
            {pins.length > 1 && <Chip t={t} icon={showPinsList ? "chevron-up" : "chevron-down"} active={showPinsList} onClick={() => setShowPinsList((v: boolean) => !v)}>ещё {pins.length - 1}</Chip>}
            {canPin && <Btn t={t} size="sm" icon="x" title="Открепить" onClick={(e) => { e.stopPropagation(); togglePin(pins[0].message_id); }} />}
          </div>
          {showPinsList && (
            <div style={{ position: "absolute", top: "100%", left: 8, right: 8, zIndex: 60, background: t.bgElevated, border: `1px solid ${t.borderStrong}`, borderRadius: t.r.md, boxShadow: t.shadow, maxHeight: 260, overflowY: "auto" }}>
              {pins.map((pn) => (
                <div key={pn.message_id} className="v2-row" onClick={() => { setShowPinsList(false); scrollToMessage(pn.message_id); }} style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 12px", borderBottom: `1px solid ${t.border}`, cursor: "pointer", fontSize: 12.5, ...ui }}>
                  <Icon name="pin" size={13} style={{ color: t.textMuted, verticalAlign: 0 }} />
                  <span style={{ color: t.textMuted, flexShrink: 0 }}>{pn.sender_username}:</span>
                  <span style={{ color: t.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: 1 }}><PreviewText text={markerPreview(pn.content || "") || pn.content || (pn.file_name ? filePreview(pn.file_name) : "")} /></span>
                  {canPin && <Btn t={t} size="sm" icon="x" title="Открепить" onClick={(e) => { e.stopPropagation(); togglePin(pn.message_id); }} />}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Поиск по чату */}
      {showSearch && (
        <div style={{ display: "flex", gap: 8, padding: "8px 14px", borderBottom: `1px solid ${t.border}`, background: t.bgSidebar, flexShrink: 0, position: "relative", zIndex: 2 }}>
          <div style={{ flex: 1, display: "flex", alignItems: "center", gap: 8, height: 32, padding: "0 10px", background: t.bgInput, border: `1px solid ${t.border}`, borderRadius: t.r.md }}>
            <Icon name="search" size={14} style={{ color: t.textMuted, verticalAlign: 0 }} />
            <input autoFocus placeholder="Поиск по сообщениям..." value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)}
                   onKeyDown={(e) => { if (e.key === "Enter") handleSearch(); if (e.key === "Escape") { e.stopPropagation(); setSearchResults(null); setSearchQuery(""); setShowSearch(false); } }}
                   style={{ flex: 1, background: "transparent", border: "none", outline: "none", color: t.text, fontSize: 12.5, ...ui }} />
            <Kbd t={t}>Enter</Kbd>
          </div>
          {searchResults && <Btn t={t} kind="soft" size="sm" icon="x" onClick={() => { setSearchResults(null); setSearchQuery(""); }}>Сбросить</Btn>}
        </div>
      )}

      {/* Лента */}
      <div ref={messagesRef} onScroll={handleMessagesScroll} style={{ flex: 1, overflowY: "auto", minHeight: 0, padding: "6px 0 10px", position: "relative" }}>
        {loading && <p style={{ ...mono, color: t.textMuted, textAlign: "center", fontSize: 11, padding: 8 }}>загрузка…</p>}
        {searchResults && <p style={{ ...mono, color: t.textMuted, textAlign: "center", fontSize: 11, padding: 8 }}>Найдено: {searchResults.length}</p>}
        {dragOver && <div style={{ position: "absolute", inset: 0, background: t.accentSoft, display: "flex", alignItems: "center", justifyContent: "center", color: t.accent, fontSize: 16, fontWeight: 700, zIndex: 50, pointerEvents: "none", ...ui }}>Перетащи файл сюда</div>}
        {feed}
        {typingText && (
          <div style={{ display: "flex", alignItems: "center", gap: 8, padding: `6px ${padX}px 2px ${padX + (compact ? 36 : 44)}px`, fontSize: 11.5, color: t.accent, fontFamily: t.mono ? t.monoFont : t.ui }}>
            {t.mono ? <span>{"> "}{typingText.replace("печатает...", "печатает")}<span className="v2-blink">_</span></span>
              : <><span style={{ display: "inline-flex", gap: 3 }}>{[0, 1, 2].map((i) => <span key={i} className="v2-typing-dot" style={{ width: 5, height: 5, borderRadius: "50%", background: t.accent, animationDelay: `${i * 0.15}s` }} />)}</span><span style={{ fontStyle: "italic" }}>{typingText.replace("...", "…")}</span></>}
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* «↓ N новых» */}
      {!atBottom && (
        <button type="button" onClick={jumpToBottom} title="К последним сообщениям" className="v2-btn"
                style={{ position: "absolute", right: 18, bottom: 150, zIndex: 20, display: "inline-flex", alignItems: "center", gap: 6, height: 30, padding: "0 10px 0 8px", borderRadius: t.r.pill, background: t.bgElevated, color: t.text, border: `1px solid ${t.borderStrong}`, boxShadow: t.shadow, cursor: "pointer", ...mono, fontSize: 11 }}>
          <Icon name="arrow-down" size={13} style={{ verticalAlign: 0 }} />{unreadSinceScroll > 0 ? `${unreadSinceScroll > 99 ? "99+" : unreadSinceScroll} новых` : "вниз"}
        </button>
      )}

      {/* Контекстное меню */}
      {contextMenu && (
        <div data-ctx-menu style={{ position: "fixed", left: contextMenu.x, top: contextMenu.y, zIndex: 200, width: 252, padding: 4, background: t.bgElevated, border: `1px solid ${t.borderStrong}`, borderRadius: t.r.md, boxShadow: t.shadow, transform: `translate(${contextMenu.flipX ? "-100%" : "0"}, ${contextMenu.flipY ? "-100%" : "0"})` }}>
          {[
            ["reply", "Ответить", () => setReplyTo(contextMenu.msg)],
            ["forward", "Переслать", () => setForwardMsg(contextMenu.msg)],
            ...(canPin ? [["pin", pins.some((pn) => pn.message_id === contextMenu.msg.id) ? "Открепить" : "Закрепить", () => togglePin(contextMenu.msg.id)]] : []),
            ["copy", "Копировать текст", () => navigator.clipboard?.writeText(contextMenu.msg.content || "").catch(() => {})],
          ].map(([icon, label, fn]: any) => (
            <button key={label} type="button" className="v2-row" style={{ display: "flex", alignItems: "center", gap: 9, width: "100%", background: "none", border: "none", color: t.text, padding: "8px 12px", fontSize: 12.5, textAlign: "left", borderRadius: t.r.sm, cursor: "pointer", ...ui }} onClick={() => { fn(); setContextMenu(null); }}>
              <Icon name={icon} size={14} style={{ verticalAlign: 0 }} />{label}
            </button>
          ))}
          <div style={{ display: "flex", flexWrap: "wrap", gap: 2, padding: "4px 8px", borderTop: `1px solid ${t.border}` }}>
            {REACTIONS.map((e) => (
              <button key={e} type="button" style={{ background: "none", border: "none", fontSize: 18, padding: 3, borderRadius: t.r.sm, cursor: "pointer" }} onClick={() => { react(contextMenu.msg, e, false); setContextMenu(null); }}><Emoji e={e} /></button>
            ))}
          </div>
          {contextMenu.msg.sender_id === currentUser.id && (
            <>
              <button type="button" className="v2-row" style={{ display: "flex", alignItems: "center", gap: 9, width: "100%", background: "none", border: "none", color: t.text, padding: "8px 12px", fontSize: 12.5, textAlign: "left", borderRadius: t.r.sm, cursor: "pointer", ...ui }} onClick={() => { setEditingMsg(contextMenu.msg); setContextMenu(null); }}><Icon name="edit" size={14} style={{ verticalAlign: 0 }} />Редактировать</button>
              <button type="button" className="v2-row" style={{ display: "flex", alignItems: "center", gap: 9, width: "100%", background: "none", border: "none", color: t.danger, padding: "8px 12px", fontSize: 12.5, textAlign: "left", borderRadius: t.r.sm, cursor: "pointer", ...ui }} onClick={() => { handleDelete(contextMenu.msg.id); setContextMenu(null); }}><Icon name="trash" size={14} style={{ verticalAlign: 0 }} />Удалить</button>
            </>
          )}
        </div>
      )}

      {/* Пересылка */}
      {forwardMsg && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.6)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 300 }} onClick={() => setForwardMsg(null)}>
          <div onClick={(e) => e.stopPropagation()} style={{ background: t.bgElevated, border: `1px solid ${t.borderStrong}`, borderRadius: t.r.lg, padding: 16, width: 340, maxHeight: "60%", overflowY: "auto", boxShadow: t.shadow }}>
            <div style={{ ...ui, color: t.text, fontWeight: 700, fontSize: 14, marginBottom: 4 }}>Переслать сообщение</div>
            <div style={{ ...ui, color: t.textMuted, fontSize: 12, marginBottom: 12, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>«{(markerPreview(forwardMsg.content || "") ?? forwardMsg.content)?.slice(0, 80) || forwardMsg.file_name}»</div>
            {allChats.filter((c) => c.id !== chat.id).map((c) => {
              const name = c.is_notes ? "Заметки" : c.is_group ? c.name : c.members.find((m) => m.id !== currentUser.id)?.username;
              return (
                <div key={c.id} className="v2-row" style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 10px", borderRadius: t.r.md, cursor: "pointer", ...ui, color: t.text, fontSize: 13 }} onClick={() => {
                  wsService.send({ type: "forward_message", target_chat_id: c.id, content: forwardMsg.content || (forwardMsg.file_url ? `[Файл: ${forwardMsg.file_name}]` : ""), original_author: forwardMsg.sender_username, file_url: forwardMsg.file_url, file_name: forwardMsg.file_name });
                  setForwardMsg(null);
                }}>
                  <V2Avatar t={t} name={name || "?"} url={c.is_group ? c.avatar_url : c.members.find((m) => m.id !== currentUser.id)?.avatar_url} size={26} kind={c.is_notes ? "notes" : c.is_group ? "group" : "user"} />
                  {name}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Просмотр картинки */}
      {previewImage && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.88)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 300 }} onClick={() => { setPreviewImage(null); setImgCtxMenu(null); }}>
          <img src={previewImage} alt="preview" style={{ maxWidth: "90%", maxHeight: "90%", borderRadius: t.r.md, objectFit: "contain" }}
               onDragStart={(e) => e.dataTransfer.setData("gandola/internal-image", "1")} onClick={(e) => { e.stopPropagation(); setImgCtxMenu(null); }}
               onContextMenu={(e) => openImgCtxMenu(e, previewImage, previewImage.split("/").pop() || "image")} />
        </div>
      )}
      {imgCtxMenu && (
        <>
          {!previewImage && <div style={{ position: "fixed", inset: 0, zIndex: 1998 }} onClick={() => setImgCtxMenu(null)} onContextMenu={(e) => { e.preventDefault(); setImgCtxMenu(null); }} />}
          <div style={{ position: "fixed", left: imgCtxMenu.x, top: imgCtxMenu.y, zIndex: 1999, background: t.bgElevated, border: `1px solid ${t.borderStrong}`, borderRadius: t.r.md, boxShadow: t.shadow, width: 220, padding: 4, transform: `translate(${imgCtxMenu.flipX ? "-100%" : "0"}, ${imgCtxMenu.flipY ? "-100%" : "0"})` }} onClick={(e) => e.stopPropagation()}>
            {[["download", "Сохранить как...", () => downloadImage(imgCtxMenu.url, imgCtxMenu.filename)], ["copy", "Копировать изображение", () => copyImage(imgCtxMenu.url)]].map(([icon, label, fn]: any) => (
              <button key={label} type="button" className="v2-row" style={{ display: "flex", alignItems: "center", gap: 9, width: "100%", background: "none", border: "none", color: t.text, padding: "8px 12px", fontSize: 12.5, textAlign: "left", borderRadius: t.r.sm, cursor: "pointer", ...ui }} onClick={() => { fn(); setImgCtxMenu(null); }}><Icon name={icon} size={14} style={{ verticalAlign: 0 }} />{label}</button>
            ))}
          </div>
        </>
      )}

      {showEmoji && (
        <EmojiPicker onSelect={(emoji) => { const el = textInputRef.current; if (el) { el.focus(); document.execCommand("insertText", false, emoji); setText(el.innerText.trim()); } setShowEmoji(false); }} onClose={() => setShowEmoji(false)} />
      )}

      {/* Композер */}
      <div style={{ padding: "8px 14px 10px", borderTop: `1px solid ${t.border}`, background: t.bgHeader, flexShrink: 0, position: "relative", zIndex: 2 }}>
        {pendingAttachments.length > 0 && (
          <div style={{ marginBottom: 8, padding: 10, borderRadius: t.r.md, background: t.bgPanel, border: `1px solid ${t.border}`, maxHeight: 260, overflowY: "auto" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8, gap: 8 }}>
              <span style={{ ...mono, color: t.textMuted, fontSize: 11 }}>{v2Label(t, `ФАЙЛОВ ${pendingAttachments.length} / 10`)} · видео до 50 МБ, остальное до 10</span>
              <span style={{ display: "flex", gap: 6 }}>
                <Btn t={t} kind="soft" size="sm" icon="plus" onClick={() => fileRef.current?.click()}>Ещё</Btn>
                <Btn t={t} kind="soft" size="sm" onClick={() => { pendingAttachments.forEach((a) => a.preview && URL.revokeObjectURL(a.preview)); setPendingAttachments([]); }}>Отмена</Btn>
                <Btn t={t} kind="primary" size="sm" icon="send" disabled={uploadingPack} onClick={sendAttachmentPack}>{uploadingPack ? "Отправка…" : `Отправить ${pendingAttachments.length}`}</Btn>
              </span>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              {pendingAttachments.map((att, idx) => (
                <div key={idx} style={{ display: "flex", gap: 10, alignItems: "center", padding: 6, background: t.bgCard, borderRadius: t.r.sm, border: `1px solid ${t.border}` }}>
                  {att.preview && att.video ? <video src={att.preview} muted preload="metadata" style={{ width: 48, height: 48, objectFit: "cover", borderRadius: t.r.sm, flexShrink: 0, background: "#000" }} />
                    : att.preview ? <img src={att.preview} alt="" style={{ width: 48, height: 48, objectFit: "cover", borderRadius: t.r.sm, flexShrink: 0 }} />
                    : <div style={{ width: 48, height: 48, background: t.bgInput, borderRadius: t.r.sm, display: "flex", alignItems: "center", justifyContent: "center", color: t.textMuted, flexShrink: 0 }}><Icon name="clip" size={22} /></div>}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ ...mono, fontSize: 12, color: t.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{att.file.name}</div>
                    <input type="text" value={att.caption} onChange={(e) => setPendingCaption(idx, e.target.value)} maxLength={300} placeholder="Подпись (необязательно)"
                           onKeyDown={(e) => { if (e.key === "Enter" && !e.ctrlKey && !e.shiftKey) { e.preventDefault(); sendAttachmentPack(); } }}
                           style={{ width: "100%", marginTop: 3, background: t.bgInput, border: `1px solid ${t.border}`, padding: "3px 6px", borderRadius: t.r.xs, fontSize: 11, color: t.text, outline: "none", ...ui }} />
                  </div>
                  <Btn t={t} size="sm" icon="x" title="Удалить" onClick={() => removePendingAttachment(idx)} />
                </div>
              ))}
            </div>
          </div>
        )}
        {replyTo && (
          <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "6px 10px", marginBottom: 6, borderRadius: t.r.md, background: t.bgPanel, borderLeft: `2px solid ${t.accent}` }}>
            <Icon name="reply" size={13} style={{ color: t.accent, verticalAlign: 0 }} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ ...ui, fontSize: 10.5, color: t.accent, fontWeight: 600 }}>Ответ · {replyTo.sender_username}</div>
              <div style={{ ...ui, fontSize: 11.5, color: t.textDim, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{replyTo.content ? <FormattedText text={markerPreview(replyTo.content) ?? replyTo.content} staticSpoiler /> : replyTo.file_name || "…"}</div>
            </div>
            <Btn t={t} size="sm" icon="x" title="Отменить ответ" onClick={() => setReplyTo(null)} />
          </div>
        )}
        {isLockedChannel ? (
          <div style={{ padding: "10px 12px", borderRadius: t.r.md, background: t.bgPanel, border: `1px solid ${t.border}`, color: t.textMuted, fontSize: 12.5, textAlign: "center", ...ui }}><Icon name="lock" size={13} style={{ marginRight: 6, verticalAlign: 0 }} />Это канал — писать может только создатель</div>
        ) : (
          <form onSubmit={sendMessage} style={{ display: "flex", alignItems: "flex-end", gap: 8, position: "relative" }}>
            {mentionQuery != null && <MentionPopup items={mentionItems} index={mentionIndex} onPick={insertMention} onHover={setMentionIndex} isNeo={t.mono} />}
            <input type="file" multiple ref={fileRef} style={{ display: "none" }} onChange={handleFileInput} />
            <Btn t={t} kind="soft" icon="plus" title="Вложение · файл до 10 МБ, видео до 50 МБ" onClick={() => fileRef.current?.click()} />
            <div style={{ flex: 1, minWidth: 0, background: t.bgInput, border: `1px solid ${t.borderStrong}`, borderRadius: t.r.lg, overflow: "hidden", opacity: pendingAttachments.length > 0 ? 0.5 : 1 }}>
              {!chat.is_notes || true ? (
                <div role="toolbar" aria-label="Форматирование" style={{ display: "flex", alignItems: "center", gap: 2, padding: "4px 6px 0" }}>
                  {([["bold", "Жирный · Ctrl+B", "bold"], ["italic", "Курсив · Ctrl+I", "italic"], ["underline", "Подчёркнутый · Ctrl+U", "underline"], ["strikeThrough", "Зачёркнутый · Ctrl+Shift+X", "strike"], ["spoiler", "Спойлер · Ctrl+Shift+P", "eye-off"]] as const).map(([cmd, label, ic]) => (
                    <button key={cmd} type="button" title={label} onMouseDown={(e) => e.preventDefault()} onClick={() => applyFormat(cmd)} className="v2-btn"
                            style={{ width: 26, height: 24, border: "none", background: "transparent", color: t.textDim, borderRadius: t.r.sm, cursor: "pointer", display: "inline-flex", alignItems: "center", justifyContent: "center", ...mono, fontSize: 12, fontWeight: 700 }}>
                      {ic === "bold" ? <b>B</b> : ic === "italic" ? <i>I</i> : ic === "underline" ? <u>U</u> : ic === "strike" ? <s>S</s> : <Icon name="eye-off" size={13} style={{ verticalAlign: 0 }} />}
                    </button>
                  ))}
                  <span style={{ marginLeft: "auto", fontSize: 10, color: t.textMuted, ...mono }}>** * __ ~~ ||</span>
                </div>
              ) : null}
              <div style={{ display: "flex", alignItems: "flex-end" }}>
                {t.mono && <span style={{ color: t.accent, ...mono, fontSize: 14, padding: "8px 0 9px 10px" }}>&gt;</span>}
                <div
                  ref={textInputRef}
                  contentEditable
                  suppressContentEditableWarning
                  className="chat-input"
                  data-placeholder={`Написать ${chat.is_group ? "в группе" : chat.is_notes ? "заметку" : title}…`}
                  style={{ flex: 1, minWidth: 0, padding: "8px 12px 9px", fontSize: 13.5, color: t.text, fontFamily: "var(--font-sans)", lineHeight: 1.45, minHeight: 20, maxHeight: 160, overflowY: "auto", outline: "none", whiteSpace: "pre-wrap", wordBreak: "break-word", cursor: pendingAttachments.length > 0 ? "not-allowed" : "text", pointerEvents: pendingAttachments.length > 0 ? "none" : undefined }}
                  onInput={(e) => { const d = e.currentTarget; setText(d.innerText.trim()); handleTyping(); updateMention(); d.style.height = "auto"; d.style.height = Math.min(d.scrollHeight, 160) + "px"; }}
                  onKeyDown={(e) => {
                    if (handleMentionKey(e)) return;
                    if (e.key === "Enter" && !e.ctrlKey && !e.shiftKey) { e.preventDefault(); if (pendingAttachments.length > 0) { sendAttachmentPack(); return; } sendMessage(e as any); }
                    else if (e.key === "Enter" && (e.ctrlKey || e.shiftKey)) { e.preventDefault(); resetInlineFormat(); document.execCommand("insertText", false, "\n"); }
                    else if (e.key === "Escape" && replyTo) { e.stopPropagation(); setReplyTo(null); }
                    else if (e.key === " ") { e.preventDefault(); resetInlineFormat(); document.execCommand("insertText", false, " "); setText(textInputRef.current?.innerText.trim() || ""); }
                    else if (e.ctrlKey && !e.shiftKey && e.code === "KeyB") { e.preventDefault(); if (!e.repeat) applyFormat("bold"); }
                    else if (e.ctrlKey && !e.shiftKey && e.code === "KeyI") { e.preventDefault(); if (!e.repeat) applyFormat("italic"); }
                    else if (e.ctrlKey && !e.shiftKey && e.code === "KeyU") { e.preventDefault(); if (!e.repeat) applyFormat("underline"); }
                    else if (e.ctrlKey && e.shiftKey && e.code === "KeyX") { e.preventDefault(); if (!e.repeat) applyFormat("strikeThrough"); }
                    else if (e.ctrlKey && e.shiftKey && e.code === "KeyP") { e.preventDefault(); if (!e.repeat) applyFormat("spoiler"); }
                  }}
                  onPaste={(e) => { e.preventDefault(); document.execCommand("insertText", false, e.clipboardData.getData("text/plain")); }}
                />
                <div style={{ display: "flex", alignItems: "center", padding: "0 4px 3px", gap: 2 }}>
                  <Btn t={t} size="sm" icon="smile" title="Эмодзи" onClick={() => setShowEmoji(!showEmoji)} />
                  <Btn t={t} size="sm" icon="circle-video" title="Кружок" onClick={() => setShowCircle(true)} />
                  {!chat.is_notes && <Btn t={t} size="sm" icon="poll" title="Опрос" onClick={() => setShowPollModal(true)} />}
                  {chat.is_notes && <Btn t={t} size="sm" icon="bell" title="Напоминание" onClick={() => setShowReminderModal(true)} />}
                </div>
              </div>
            </div>
            <button type="submit" title="Отправить · Enter" disabled={pendingAttachments.length > 0 || !text.trim()} className="v2-btn"
                    style={{ width: 36, height: 36, borderRadius: t.r.md, border: "none", background: t.accent, color: t.accentInk, cursor: "pointer", display: "inline-flex", alignItems: "center", justifyContent: "center", opacity: pendingAttachments.length > 0 || !text.trim() ? 0.4 : 1, boxShadow: t.decor && sendFlash ? t.glow(t.accent) : "none", flexShrink: 0 }}>
              <Icon name="send" size={16} strokeWidth={2} style={{ verticalAlign: 0 }} />
            </button>
          </form>
        )}
        {!compact && !isLockedChannel && (
          <div style={{ display: "flex", gap: 12, marginTop: 5, paddingLeft: 42, fontSize: 10, color: t.textMuted, ...mono }}>
            <span>Enter — отправить</span><span>Shift+Enter — перенос</span><span>Esc — отмена</span><span style={{ marginLeft: "auto" }}>перетащи файл сюда</span>
          </div>
        )}
      </div>

      {showCircle && <CircleRecorder accent={t.accent} isNeo={t.mono} onCancel={() => setShowCircle(false)} onDone={(f) => { setShowCircle(false); void sendFile(f); }} />}
      {showPollModal && <PollComposeModal isNeo={t.mono} onClose={() => setShowPollModal(false)} onCreate={async (data) => { const res = await pollsApi.create(chat.id, data); setPolls((prev) => ({ ...prev, [res.data.id]: res.data })); setShowPollModal(false); }} />}
      {showReminderModal && <ReminderModal isNeo={t.mono} onClose={() => setShowReminderModal(false)} />}
    </div>
  );
}
