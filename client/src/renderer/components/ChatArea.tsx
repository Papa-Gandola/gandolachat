import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChatOut, MessageOut, UserOut, chatApi, dotaApi, notesApi , pollsApi, pinsApi, PollOut, PinOut } from "../services/api";
import { wsService } from "../services/ws";
import { showChatNotification } from "../services/notify";
import { playMessageSound } from "../services/sounds";
import EmojiPicker from "./EmojiPicker";
import FormattedText from "./FormattedText";
import { CompBadge, CompStar, glowStyle, bubbleStyle } from "./cosmetics";
import { filePreview, markerPreview } from "../services/markers";
import { useTheme } from "../services/theme";
import { VoicePlayer } from "./VoicePlayer";
import { VideoPlayer } from "./VideoPlayer";
import { CircleMessage, isCircleName } from "./CircleMessage";
import { CircleRecorder } from "./CircleRecorder";
import Icon, { Gas } from "./Icon";
import MentionPopup from "./MentionPopup";
import { Emoji, PreviewText } from "./Emoji";
import { useChatLogic } from "./useChatLogic";

// Пункт меню / заголовок: линейная иконка + подпись (стиль «Б»)
const ci = (name: React.ComponentProps<typeof Icon>["name"], size = 14) => <Icon name={name} size={size} style={{ marginRight: 7 }} />;

interface Props {
  chat: ChatOut;
  currentUser: UserOut;
  onStartCall: () => void;
  // Плашка «в созвоне»: кто сейчас в звонке этого чата + вход в него.
  activeCallUsers?: number[];
  onJoinCall?: () => void;
  /** Перетащить созвон с другого своего устройства сюда. */
  onTakeOverCall?: () => void;
  inCallHere?: boolean;
  allChats?: ChatOut[];
  onOpenProfile?: (user: UserOut) => void;
  onOpenChatInfo?: (chat: ChatOut) => void;
  // Открыть столы этого чата (покер — часть чата, не режим; см. Main.tsx)
  onOpenPoker?: () => void;
  // Узкая колонка рядом с покерным столом: только имя чата в шапке, без
  // кнопок (Столы/уведомления/поиск/звонок — они на широком экране чата).
  compact?: boolean;
  // External requests routed back into ChatArea (from GroupInfoPage action buttons)
  pendingOpenSearch?: boolean;
  pendingAddMember?: boolean;
  onPendingHandled?: () => void;
}

const BASE_URL = import.meta.env.VITE_API_URL || "https://2-26-117-77.sslip.io";

export default function ChatArea({ chat, currentUser, onStartCall, activeCallUsers, onJoinCall, onTakeOverCall, inCallHere, allChats = [], onOpenProfile, onOpenChatInfo, onOpenPoker, compact = false, pendingOpenSearch, pendingAddMember, onPendingHandled }: Props) {
  const theme = useTheme();
  const isNeo = theme === "neo";
  const mono = isNeo ? { fontFamily: "var(--font-mono)" } : {};
  // Логика переписки — общий хук с v2/V2ChatArea (components/useChatLogic.ts),
  // вынесен один в один; здесь только разметка.
  const {
    mentionsMe, mentionNames, mentionQuery, mentionItems, mentionIndex, setMentionIndex, updateMention, insertMention, handleMentionKey,
    messages,
    setMessages,
    pendingMsgs,
    setPendingMsgs,
    text,
    setText,
    loading,
    setLoading,
    typingUsers,
    setTypingUsers,
    searchQuery,
    setSearchQuery,
    searchResults,
    setSearchResults,
    editingMsg,
    setEditingMsg,
    replyTo,
    setReplyToState,
    setReplyTo,
    contextMenu,
    setContextMenu,
    showSearch,
    setShowSearch,
    dragOver,
    setDragOver,
    dragCounterRef,
    showEmoji,
    setShowEmoji,
    showReminderModal,
    setShowReminderModal,
    showPollModal,
    showCircle, setShowCircle,
    setShowPollModal,
    polls,
    setPolls,
    pins,
    setPins,
    showPinsList,
    setShowPinsList,
    previewImage,
    setPreviewImage,
    imgCtxMenu,
    setImgCtxMenu,
    onlineUserIds,
    setOnlineUserIds,
    reactions,
    setReactions,
    showReactionPicker,
    setShowReactionPicker,
    forwardMsg,
    setForwardMsg,
    readBy,
    setReadBy,
    dotaReady,
    setDotaReady,
    chatMuted,
    setChatMuted,
    showFormatBar,
    setShowFormatBar,
    sendFlash,
    setSendFlash,
    highlightMsgId,
    setHighlightMsgId,
    pendingAttachments,
    setPendingAttachments,
    uploadingPack,
    setUploadingPack,
    otherLastSeenAt,
    setOtherLastSeenAt,
    setTimeTick,
    atBottom,
    setAtBottom,
    pendingSeenId,
    setPendingSeenId,
    unreadSinceScrollRef,
    unreadSinceScroll,
    setUnreadSinceScroll,
    bottomRef,
    fileRef,
    textInputRef,
    editInputRef,
    typingTimerRef,
    atBottomRef,
    hasMore,
    setHasMore,
    messagesRef,
    seenIdRef,
    prevScrollHeightRef,
    didLoadOlderRef,
    didInitialLoadRef,
    loadMessages,
    loadOlderMessages,
    handleMessagesScroll,
    jumpToBottom,
    htmlToMarkdown,
    markdownToHtml,
    applyFormat,
    resetInlineFormat,
    canPin,
    loadPoll,
    togglePin,
    scrollToMessage,
    handleTyping,
    sendMessage,
    sendFile,
    queueFiles,
    handleFileInput,
    handleDrop,
    sendAttachmentPack,
    removePendingAttachment,
    setPendingCaption,
    handleEditSave,
    handleDelete,
    handleSearch,
    showNotification,
    getChatTitle,
    formatTime,
    formatDate,
    isImage,
    isAudio,
    isVoiceName,
    isVideo,
    isVideoFile,
    formatLastSeen,
    typingText,
    downloadImage,
    copyImage,
    openImgCtxMenu,
    displayMessages,
    grouped,
  } = useChatLogic({ chat, currentUser, pendingOpenSearch, pendingAddMember, onPendingHandled });

  return (
    <div
      style={{ ...s.root, ...(dragOver ? { outline: "2px dashed var(--accent)" } : {}) }}
      onDragEnter={(e) => { e.preventDefault(); if (e.dataTransfer.types.includes("gandola/internal-image")) return; dragCounterRef.current++; setDragOver(true); }}
      onDragOver={(e) => e.preventDefault()}
      onDragLeave={() => { dragCounterRef.current--; if (dragCounterRef.current <= 0) { dragCounterRef.current = 0; setDragOver(false); } }}
      onDrop={handleDrop}
      onPaste={(e) => {
        const files = Array.from(e.clipboardData?.files || []);
        if (files.length > 0) {
          e.preventDefault();
          queueFiles(files);
        }
      }}
    >
      {/* Header */}
      <div style={s.header}>
        <div style={s.headerLeft}>
          {chat.is_group ? (
            <GroupHeaderAvatar
              chat={chat}
              currentUser={currentUser}
              isNeo={isNeo}
            />
          ) : (
            <span style={{ ...s.chatIcon, ...(isNeo ? { ...mono, color: "var(--accent)" } : {}) }}>@</span>
          )}
          <span
            style={{
              ...s.chatTitle,
              ...(isNeo ? mono : {}),
              cursor: "pointer",
              textDecoration: "none",
              transition: "opacity 0.1s",
            }}
            onClick={() => {
              if (chat.is_group) {
                onOpenChatInfo?.(chat);
              } else {
                const other = chat.members.find((m) => m.id !== currentUser.id);
                if (other) onOpenProfile?.(other);
              }
            }}
            onMouseEnter={(e) => { (e.currentTarget as HTMLSpanElement).style.opacity = "0.7"; }}
            onMouseLeave={(e) => { (e.currentTarget as HTMLSpanElement).style.opacity = "1"; }}
            title={chat.is_group ? "Открыть информацию о группе" : "Открыть профиль"}
          >{getChatTitle()}</span>
          {chat.is_group && chat.allow_all_write === false && (
            <span title="Канал — пишет только создатель" style={{ marginLeft: 6, color: "var(--text-muted)", display: "inline-flex" }}><Icon name="lock" size={14} /></span>
          )}
          {!chat.is_group && (() => {
            const other = chat.members.find((m) => m.id !== currentUser.id);
            if (!other) return null;
            const isOnline = onlineUserIds.has(other.id);
            const lastSeen = formatLastSeen(otherLastSeenAt !== undefined ? otherLastSeenAt : other.last_seen);
            return (
              <>
                {other.status && <span style={s.chatStatus}>— {other.status}</span>}
                {isOnline ? (
                  <span style={{ ...s.lastSeen, color: "#57f287" }}>● онлайн</span>
                ) : lastSeen ? (
                  <span style={s.lastSeen}>{lastSeen}</span>
                ) : null}
              </>
            );
          })()}
          {chat.is_group && (
            <span style={s.memberCount}>{chat.members.length} участников</span>
          )}
        </div>
        {!compact && <div style={{ display: "flex", gap: 8 }}>
          {!chat.is_notes && onOpenPoker && (
            <button
              style={{ ...s.headerBtn, gap: 6, ...(isNeo ? { ...mono, letterSpacing: "0.05em" } : {}) }}
              title="Покерные столы этого чата"
              onClick={onOpenPoker}
            >
              <Icon name="cards" size={18} />
              <span style={{ fontSize: 12, fontWeight: 600 }}>{isNeo ? "СТОЛЫ" : "Столы"}</span>
            </button>
          )}
          <button style={s.headerBtn} title={chatMuted ? "Включить уведомления" : "Выключить уведомления"} onClick={() => {
            const muted = JSON.parse(localStorage.getItem("mutedChats") || "[]");
            if (chatMuted) {
              localStorage.setItem("mutedChats", JSON.stringify(muted.filter((id: number) => id !== chat.id)));
            } else {
              localStorage.setItem("mutedChats", JSON.stringify([...muted, chat.id]));
            }
            setChatMuted(!chatMuted);
          }}>
            <Icon name={chatMuted ? "bell-off" : "bell"} size={18} style={chatMuted ? { color: "#ed4245" } : undefined} />
          </button>
          <button style={s.headerBtn} title="Поиск" onClick={() => setShowSearch(!showSearch)}>
            <Icon name="search" size={18} />
          </button>
          <button style={{ ...s.headerBtn, ...(chat.is_notes ? { display: "none" } : {}) }} title="Звонок" onClick={onStartCall}>
            <Icon name="phone" size={18} />
          </button>
        </div>}
      </div>

      {/* Плашка идущего созвона: имена участников + вход одной кнопкой */}
      {(activeCallUsers?.length ?? 0) > 0 && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            padding: "6px 16px",
            background: "rgba(80,200,120,0.12)",
            borderBottom: "1px solid var(--border)",
            fontSize: 13,
            color: "var(--text-primary)",
          }}
        >
          <Icon name="phone" size={14} style={{ color: "#3ba55d" }} />
          <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            В созвоне:{" "}
            {activeCallUsers!
              .map((id) =>
                id === currentUser.id ? "ты" : chat.members.find((m) => m.id === id)?.username ?? "кто-то",
              )
              .join(", ")}
          </span>
          {inCallHere ? (
            <span style={{ color: "var(--text-muted)", fontSize: 12 }}>вы в звонке</span>
          ) : activeCallUsers!.includes(currentUser.id) ? (
            // Созвон держит другое наше устройство. Вторым входом тем же
            // user_id войти нельзя (mesh ключуется юзером), поэтому кнопка
            // сперва кладёт трубку ТАМ, а потом входит здесь. Это же
            // вытаскивает из тупика, когда «там» — отвалившийся телефон.
            <button
              style={{
                background: "transparent",
                color: "var(--text-muted)",
                border: "1px solid var(--border)",
                borderRadius: 4,
                padding: "4px 12px",
                cursor: "pointer",
                fontSize: 12,
              }}
              title="Положить трубку на другом устройстве и войти здесь"
              onClick={onTakeOverCall}
            >
              Перейти сюда
            </button>
          ) : (
            <button
              style={{
                background: "#3ba55d",
                color: "#fff",
                border: "none",
                borderRadius: 4,
                padding: "4px 14px",
                cursor: "pointer",
                fontSize: 12,
                fontWeight: 700,
              }}
              onClick={onJoinCall}
            >
              Войти
            </button>
          )}
        </div>
      )}

      {/* Search bar */}
      {pins.length > 0 && (
        <div style={{ position: "relative" }}>
          <div
            onClick={() => scrollToMessage(pins[0].message_id)}
            style={{
              display: "flex", alignItems: "center", gap: 8,
              padding: "6px 14px", cursor: "pointer",
              background: "var(--bg-secondary)", borderBottom: "1px solid var(--border)",
              fontSize: 12.5,
            }}
          >
            <Icon name="pin" size={14} style={{ color: "var(--accent)" }} />
            <span style={{ color: "var(--text-muted)", flexShrink: 0 }}>{pins[0].sender_username}:</span>
            <span style={{ color: "var(--text-primary)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: 1 }}>
              <PreviewText text={markerPreview(pins[0].content || "") || pins[0].content || (pins[0].file_name ? filePreview(pins[0].file_name) : "")} />
            </span>
            {pins.length > 1 && (
              <button
                onClick={(e) => { e.stopPropagation(); setShowPinsList((v) => !v); }}
                style={{ background: "var(--bg-tertiary)", color: "var(--text-secondary)", border: "1px solid var(--border)", borderRadius: isNeo ? 0 : 10, fontSize: 11, padding: "1px 8px", cursor: "pointer" }}
              >
                ещё {pins.length - 1}
              </button>
            )}
            {canPin && (
              <button
                onClick={(e) => { e.stopPropagation(); togglePin(pins[0].message_id); }}
                title="Открепить"
                style={{ background: "none", border: "none", color: "var(--text-muted)", cursor: "pointer", fontSize: 13 }}
              >✕</button>
            )}
          </div>
          {showPinsList && (
            <div style={{ position: "absolute", top: "100%", left: 8, right: 8, zIndex: 60, background: "var(--bg-primary)", border: "1px solid var(--border)", borderRadius: isNeo ? 0 : 8, boxShadow: "0 8px 24px rgba(0,0,0,0.4)", maxHeight: 260, overflowY: "auto" }}>
              {pins.map((pn) => (
                <div key={pn.message_id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 12px", borderBottom: "1px solid var(--border)", cursor: "pointer", fontSize: 12.5 }}
                     onClick={() => { setShowPinsList(false); scrollToMessage(pn.message_id); }}>
                  <Icon name="pin" size={13} style={{ color: "var(--text-muted)" }} />
                  <span style={{ color: "var(--text-muted)", flexShrink: 0 }}>{pn.sender_username}:</span>
                  <span style={{ color: "var(--text-primary)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: 1 }}>
                    <PreviewText text={markerPreview(pn.content || "") || pn.content || (pn.file_name ? filePreview(pn.file_name) : "")} />
                  </span>
                  {canPin && (
                    <button onClick={(e) => { e.stopPropagation(); togglePin(pn.message_id); }} title="Открепить"
                            style={{ background: "none", border: "none", color: "var(--text-muted)", cursor: "pointer" }}>✕</button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {showSearch && (
        <div style={s.searchBar}>
          <input
            style={s.searchInput}
            placeholder="Поиск по сообщениям..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleSearch()}
          />
          {searchResults && (
            <button style={s.searchClose} onClick={() => { setSearchResults(null); setSearchQuery(""); }}>✕</button>
          )}
        </div>
      )}

      {/* Messages */}
      <div style={s.messages} ref={messagesRef} onScroll={handleMessagesScroll}>
        {loading && <p style={s.loadingText}>Загрузка...</p>}
        {searchResults && <p style={s.searchLabel}>Найдено: {searchResults.length}</p>}
        {dragOver && <div style={s.dropOverlay}>Перетащите файл сюда</div>}

        {grouped.map((group) => (
          <div key={group.date}>
            <div className="date-divider">
              <span className="label">{group.date}</span>
            </div>
            {group.messages.map((msg, i) => {
              const prev = group.messages[i - 1];
              const isMine = msg.sender_id === currentUser.id;
              const senderMember = chat.members.find((m) => m.id === msg.sender_id);
              const isPending = msg.id < 0;
              const inSamePack = prev && msg.media_group_id && prev.media_group_id === msg.media_group_id;
              const isGrouped = (prev && prev.sender_id === msg.sender_id &&
                (new Date(msg.created_at).getTime() - new Date(prev.created_at).getTime()) < 5 * 60000) || !!inSamePack;

              // Кружок без подписи рисуется голым — цвета «своего пузыря» (тёмный текст
              // на лайме в Neo) к нему не применяем, фон под ним обычный тёмный
              const bareCircle = isCircleName(msg.file_name) && !msg.content;
              const neoBubble = isNeo ? {
                maxWidth: "68%",
                padding: "9px 13px",
                // Косметика ур.17: цветная обводка сообщений автора (видна всем)
                ...bubbleStyle(senderMember),
                background: isMine ? "var(--bubble-mine)" : "var(--bg-message)",
                color: isMine ? "var(--accent-text)" : "var(--text-primary)",
                border: isMine ? "none" : "1px solid var(--border)",
                borderRadius: 14,
                borderTopLeftRadius: isMine ? 14 : 6,
                borderTopRightRadius: isMine ? 6 : 14,
              } : {};

              // Discord bubble: same layout as Neo (own right, other left) but Discord colors
              const discordBubble = !isNeo ? {
                maxWidth: "68%",
                padding: "8px 12px",
                ...bubbleStyle(senderMember),
                // --bubble-mine: в классике = --accent (#5865f2), в новом интерфейсе
                // Lagoon — #2f6fe0 (светлый акцент #5cc8ff под белым текстом не читался)
                background: isMine ? "var(--bubble-mine)" : "var(--bg-message)",
                color: isMine ? "#fff" : "var(--text-primary)",
                borderRadius: 16,
                borderTopLeftRadius: isMine ? 16 : 4,
                borderTopRightRadius: isMine ? 4 : 16,
              } : {};

              return (
                <div
                  key={msg.id}
                  data-msg-id={msg.id}
                  className={`msg-row-hover ${highlightMsgId === msg.id ? "msg-highlight" : ""} ${mentionsMe(msg) ? "msg-mentions-me" : ""}`}
                  style={{
                    ...s.msgRow,
                    marginTop: isGrouped ? 2 : 16,
                    justifyContent: isMine ? "flex-end" : "flex-start",
                  }}
                  onDoubleClick={(e) => {
                    if (editingMsg?.id === msg.id) return;
                    // Don't intercept double-clicks on text content — let the browser select text
                    if ((e.target as HTMLElement).closest(".msg-content")) return;
                    setReplyTo(msg);
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    const MENU_W = 252;
                    const MENU_H = msg.sender_id === currentUser.id ? 330 : 265;
                    const flipX = e.clientX + MENU_W + 8 > window.innerWidth;
                    const flipY = e.clientY + MENU_H + 8 > window.innerHeight;
                    setContextMenu({ x: e.clientX, y: e.clientY, flipX, flipY, msg });
                  }}
                >
                  {/* Avatar: hidden for own messages; for others show only on first of group */}
                  {!isMine && (!isGrouped ? (
                    <div style={{ ...s.avatarSmall, cursor: "pointer" }} onClick={() => {
                      const member = chat.members.find((m) => m.id === msg.sender_id);
                      if (member && onOpenProfile) onOpenProfile(member);
                    }}>
                      <AvatarSmall name={msg.sender_username} url={msg.sender_avatar} />
                    </div>
                  ) : (
                    <div style={{ width: 40 }} />
                  ))}
                  <div style={{ ...s.msgContent, flex: "0 1 auto", ...(isNeo ? neoBubble : discordBubble),
                    // Кружок без подписи — без пузыря (как в Telegram): прозрачно, без рамки,
                    // отступов и косметической обводки (bubbleStyle = boxShadow)
                    ...(bareCircle ? { background: "transparent", border: "none", boxShadow: "none", padding: 0, color: "var(--text-primary)" } : {}),
                    ...(isPending ? { opacity: 0.7 } : {}) }}>
                    {!isGrouped && (
                      <div style={s.msgMeta}>
                        <span
                          style={{
                            ...s.msgAuthor,
                            color: isNeo && isMine && !bareCircle
                              ? "rgba(10,10,10,0.85)"
                              : (!isNeo && isMine
                                ? "rgba(255,255,255,0.95)"
                                : (isMine
                                  ? "var(--accent)"
                                  // Косметика Гандолиума: цвет ника (ур.6) — только
                                  // на чужих сообщениях, свой пузырь и так цветной
                                  : (senderMember?.comp_color || "var(--text-header)"))),
                            // Косметика ур.15: свечение ника — тоже только на чужих
                            ...(!isMine ? glowStyle(senderMember) : {}),
                            cursor: isMine ? "default" : "pointer",
                            ...(isNeo ? mono : {}),
                          }}
                          onClick={() => {
                            if (isMine) return;
                            const member = chat.members.find((m) => m.id === msg.sender_id);
                            if (member && onOpenProfile) onOpenProfile(member);
                          }}
                        >
                          {isMine ? "Вы" : msg.sender_username}
                          {!isMine && <><CompBadge user={senderMember} /><CompStar user={senderMember} /></>}
                        </span>
                        <span style={{
                          ...s.msgTime,
                          ...(isNeo ? mono : {}),
                          ...(isNeo && isMine && !bareCircle ? { color: "rgba(10,10,10,0.55)" } : {}),
                          ...(!isNeo && isMine ? { color: "rgba(255,255,255,0.7)" } : {}),
                        }}>{formatTime(msg.created_at)}</span>
                      </div>
                    )}
                    {/* Reply preview */}
                    {msg.reply_to_id && msg.reply_to_username && (() => {
                      // Custom palette when the reply preview sits inside our own coloured
                      // bubble — otherwise text reads accent-on-accent and disappears.
                      const ownNeo = isNeo && isMine && !bareCircle;
                      const ownDiscord = !isNeo && isMine && !bareCircle;
                      const previewOverride: React.CSSProperties =
                        ownNeo ? {
                          background: "rgba(0,0,0,0.18)",
                          borderLeft: "3px solid rgba(0,0,0,0.5)",
                        } : ownDiscord ? {
                          background: "rgba(255,255,255,0.16)",
                          borderLeft: "3px solid rgba(255,255,255,0.6)",
                        } : {};
                      const authorOverride: React.CSSProperties =
                        ownNeo ? { color: "rgba(0,0,0,0.85)" } :
                        ownDiscord ? { color: "rgba(255,255,255,0.95)" } : {};
                      const textOverride: React.CSSProperties =
                        ownNeo ? { color: "rgba(0,0,0,0.65)" } :
                        ownDiscord ? { color: "rgba(255,255,255,0.75)" } : {};
                      return (
                        <div
                          style={{ ...s.replyPreview, ...previewOverride, cursor: "pointer" }}
                          onClick={(e) => { e.stopPropagation(); scrollToMessage(msg.reply_to_id!); }}
                          title="Перейти к сообщению"
                        >
                          <span style={{ ...s.replyAuthor, ...authorOverride }}>{msg.reply_to_username}</span>
                          <span style={{ ...s.replyText, ...textOverride }}>{msg.reply_to_content ? <FormattedText text={markerPreview(msg.reply_to_content) ?? msg.reply_to_content} staticSpoiler /> : "..."}</span>
                        </div>
                      );
                    })()}
                    {/* Editing */}
                    {editingMsg?.id === msg.id ? (
                      <div style={{ display: "flex", flexDirection: "column", gap: 6, width: "100%" }}>
                        <div
                          ref={editInputRef}
                          contentEditable
                          suppressContentEditableWarning
                          style={s.editInput}
                          onInput={(e) => {
                            const div = e.currentTarget;
                            div.style.height = "auto";
                            div.style.height = Math.min(div.scrollHeight, 200) + "px";
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" && !e.ctrlKey && !e.shiftKey) { e.preventDefault(); handleEditSave(); }
                            if (e.key === "Escape") setEditingMsg(null);
                            if (e.ctrlKey && !e.shiftKey && e.code === "KeyB") { e.preventDefault(); if (!e.repeat) document.execCommand("bold"); }
                            if (e.ctrlKey && !e.shiftKey && e.code === "KeyI") { e.preventDefault(); if (!e.repeat) document.execCommand("italic"); }
                            if (e.ctrlKey && !e.shiftKey && e.code === "KeyU") { e.preventDefault(); if (!e.repeat) document.execCommand("underline"); }
                            if (e.ctrlKey && e.shiftKey && e.code === "KeyX") { e.preventDefault(); if (!e.repeat) document.execCommand("strikeThrough"); }
                          }}
                        />
                        <div style={{ display: "flex", gap: 6, justifyContent: "flex-end" }}>
                          <button style={s.editSaveBtn} onClick={handleEditSave}>✓</button>
                          <button style={s.editCancelBtn} onClick={() => setEditingMsg(null)}>✕</button>
                        </div>
                      </div>
                    ) : (
                      <>
                        {msg.content && (() => {
                          const pollMatch = msg.content.match(/^\/poll (\d+)$/);
                          if (pollMatch) {
                            const pollId = Number(pollMatch[1]);
                            return (
                              <PollCardMsg
                                poll={polls[pollId]}
                                pollId={pollId}
                                chatId={chat.id}
                                isNeo={isNeo}
                                isMine={isMine}
                                canModerate={chat.is_group && canPin}
                                currentUserId={currentUser.id}
                                onNeedLoad={loadPoll}
                                onChanged={(pl) => setPolls((prev) => ({ ...prev, [pl.id]: pl }))}
                              />
                            );
                          }
                          const pokerMatch = msg.content.match(/^\/poker_table (\d+)$/);
                          if (pokerMatch) {
                            return <PokerInviteCard tableId={Number(pokerMatch[1])} chatId={chat.id} isNeo={isNeo} isMine={isMine} senderName={msg.sender_username} />;
                          }
                          if (msg.content === "/dota_call") {
                            return <DotaInviteCard
                              msgId={msg.id}
                              chatId={chat.id}
                              isNeo={isNeo}
                              isMine={isMine}
                              senderName={msg.sender_username}
                              ready={dotaReady[msg.id] || []}
                              myId={currentUser.id}
                              gold={(senderMember?.comp_max_level ?? 0) >= 10}
                            />;
                          }
                          if (msg.content.startsWith("/quest_card ")) {
                            let qp: any = null;
                            try { qp = JSON.parse(msg.content.slice(12)); } catch { /* покажем как текст */ }
                            if (qp) {
                              return <QuestCardMsg payload={qp} isNeo={isNeo} isMine={isMine} senderName={msg.sender_username} />;
                            }
                          }
                          // Карточка напоминания — только в «Заметках»
                          // (в чужих чатах маркер остаётся текстом: анти-спуф).
                          if (chat.is_notes && msg.content.startsWith("/reminder ")) {
                            let rp: { id: number; text: string; remind_at: string; fired?: boolean } | null = null;
                            try { rp = JSON.parse(msg.content.slice(10)); } catch { /* текстом */ }
                            if (rp) {
                              return <ReminderCard payload={rp} isNeo={isNeo} isMine={isMine} />;
                            }
                          }
                          const callMatch = msg.content.match(/^\/call_record (completed|missed|declined|cancelled)\|(\d+)\|(\d+)\|(\d+)$/);
                          if (callMatch) {
                            return <CallRecordCard
                              kind={callMatch[1] as "completed" | "missed" | "declined" | "cancelled"}
                              durationSec={Number(callMatch[2])}
                              participants={Number(callMatch[3])}
                              initiatorId={Number(callMatch[4])}
                              currentUserId={currentUser.id}
                              isNeo={isNeo}
                              isMine={isMine}
                            />;
                          }
                          return <p className="msg-content" style={{ ...s.msgText, ...(isNeo && isMine ? { color: "#0a0a0a" } : {}), ...(!isNeo && isMine ? { color: "#fff" } : {}) }}><FormattedText text={msg.content} mentionNames={mentionNames} /></p>;
                        })()}
                      </>
                    )}
                    {msg.file_url && (
                      isImage(msg.file_url) ? (
                        <img
                          src={`${BASE_URL}${msg.file_url}`}
                          style={{ ...s.msgImage, cursor: "pointer" }}
                          alt={msg.file_name || "image"}
                          onDragStart={(e) => e.dataTransfer.setData("gandola/internal-image", "1")}
                          onClick={() => setPreviewImage(`${BASE_URL}${msg.file_url}`)}
                        />
                      ) : isCircleName(msg.file_name) ? (
                        <CircleMessage src={`${BASE_URL}${msg.file_url}`} poster={msg.poster_url ? `${BASE_URL}${msg.poster_url}` : null} expired={!!msg.file_expired} accent="var(--accent)" />
                      ) : isAudio(msg.file_url) || isVoiceName(msg.file_name) ? (
                        <VoicePlayer
                          src={`${BASE_URL}${msg.file_url}`}
                          name={msg.file_name}
                          voice={isVoiceName(msg.file_name)}
                          isNeo={isNeo}
                        />
                      ) : isVideo(msg.file_url) ? (
                        <VideoPlayer
                          src={`${BASE_URL}${msg.file_url}`}
                          name={msg.file_name}
                          isNeo={isNeo}
                        />
                      ) : (
                        <a href={`${BASE_URL}${msg.file_url}`} target="_blank" rel="noreferrer" style={s.fileLink}>
                          <Icon name="clip" size={14} />{msg.file_name}
                        </a>
                      )
                    )}
                    {/* Reactions display — always after media so they sit at the bottom */}
                    {reactions.get(msg.id)?.length ? (
                      <div style={s.reactionsRow}>
                        {Object.entries(
                          reactions.get(msg.id)!.reduce((acc: Record<string, number>, r) => {
                            acc[r.emoji] = (acc[r.emoji] || 0) + 1;
                            return acc;
                          }, {})
                        ).map(([emoji, count]) => {
                          const myReact = reactions.get(msg.id)!.some((r) => r.emoji === emoji && r.userId === currentUser.id);
                          return (
                            <span
                              key={emoji}
                              style={{
                                ...s.reactionBadge,
                                cursor: "pointer",
                                border: myReact ? "1px solid var(--accent)" : "1px solid transparent",
                                color: "var(--text-primary)",
                              }}
                              onClick={() => {
                                if (myReact) {
                                  wsService.send({ type: "remove_reaction", message_id: msg.id, chat_id: chat.id, emoji });
                                } else {
                                  wsService.send({ type: "reaction", message_id: msg.id, chat_id: chat.id, emoji });
                                }
                              }}
                              title={myReact ? "Убрать реакцию" : "Добавить реакцию"}
                            ><Emoji e={emoji} /> {count}</span>
                          );
                        })}
                      </div>
                    ) : null}
                    {/* Per-message footer: edited marker + ReadBar — shown on every own/edited msg */}
                    {(msg.is_edited || isMine) && (
                      <div style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "flex-end",
                        gap: 6,
                        marginTop: 2,
                        fontSize: 10,
                        color: isMine
                          ? (isNeo ? "rgba(10,10,10,0.6)" : "rgba(255,255,255,0.75)")
                          : "var(--text-muted)",
                        fontFamily: "var(--font-mono)",
                      }}>
                        {msg.is_edited && (
                          <span style={{
                            letterSpacing: 0.5,
                            opacity: 0.75,
                            textTransform: "lowercase" as const,
                          }}>[ред.]</span>
                        )}
                        {isMine && (() => {
                          if (isPending) return <ReadBar status="sending" />;
                          const otherMembers = chat.members.filter((m) => m.id !== currentUser.id);
                          const anyRead = otherMembers.some((m) => (readBy.get(m.id) || 0) >= msg.id);
                          const allRead = otherMembers.length > 0 && otherMembers.every((m) => (readBy.get(m.id) || 0) >= msg.id);
                          const status: ReadStatus = allRead ? "read" : (anyRead ? "delivered" : "sent");
                          return <ReadBar status={status} />;
                        })()}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ))}
        <div ref={bottomRef} />
      </div>

      {/* Jump-to-bottom floating button (Telegram-style) */}
      {!atBottom && (
        <button
          onClick={jumpToBottom}
          title="К последним сообщениям"
          style={{
            position: "absolute",
            right: 24,
            bottom: 130,
            width: 44,
            height: 44,
            borderRadius: isNeo ? 0 : "50%",
            background: isNeo ? "transparent" : "var(--bg-secondary)",
            border: isNeo ? "1.5px solid var(--accent)" : "1px solid var(--border)",
            color: isNeo ? "var(--accent)" : "var(--text-primary)",
            boxShadow: "0 4px 12px rgba(0,0,0,0.4)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            cursor: "pointer",
            zIndex: 40,
            fontSize: 18,
          }}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="6 9 12 15 18 9" />
          </svg>
          {unreadSinceScroll > 0 && (
            <span style={{
              position: "absolute",
              top: -6,
              right: -6,
              minWidth: 20,
              height: 20,
              borderRadius: isNeo ? 0 : 10,
              background: "#ed4245",
              color: "#fff",
              fontSize: 11,
              fontWeight: 700,
              padding: "0 5px",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontFamily: isNeo ? "var(--font-mono)" : undefined,
            }}>
              {unreadSinceScroll > 99 ? "99+" : unreadSinceScroll}
            </span>
          )}
        </button>
      )}

      {/* Context menu */}
      {contextMenu && (
        <div data-ctx-menu style={{ ...s.ctxMenu, left: contextMenu.x, top: contextMenu.y, transform: `translate(${contextMenu.flipX ? "-100%" : "0"}, ${contextMenu.flipY ? "-100%" : "0"})` }}>
          <button style={s.ctxItem} onClick={() => { setReplyTo(contextMenu.msg); setContextMenu(null); }}>{ci("reply")}Ответить</button>
          <button style={s.ctxItem} onClick={() => { setForwardMsg(contextMenu.msg); setContextMenu(null); }}>{ci("forward")}Переслать</button>
          {canPin && (
            <button style={s.ctxItem} onClick={() => { togglePin(contextMenu.msg.id); setContextMenu(null); }}>
              {ci("pin")}{pins.some((pn) => pn.message_id === contextMenu.msg.id) ? "Открепить" : "Закрепить"}
            </button>
          )}
          <div style={s.ctxReactions}>
            {["🤡", "💀", "🗿", "😭", "💩", "🤮", "👺", "🫠", "🤯", "😈", "👻", "🤓", "❤️", "👍", "👎", "🔥", "💯", "😂", "🤣", "😍", "🥺", "😤", "🤬", "🥴", "🫡", "🤝", "🙏", "💅"].map((e) => (
              <button key={e} style={s.ctxReactionBtn} onClick={() => {
                wsService.send({ type: "reaction", message_id: contextMenu!.msg.id, chat_id: chat.id, emoji: e });
                setContextMenu(null);
              }}><Emoji e={e} /></button>
            ))}
          </div>
          {contextMenu.msg.sender_id === currentUser.id && (
            <>
              <button style={s.ctxItem} onClick={() => { setEditingMsg(contextMenu.msg); setContextMenu(null); }}>{ci("edit")}Редактировать</button>
              <button style={{ ...s.ctxItem, color: "var(--danger)" }} onClick={() => { handleDelete(contextMenu.msg.id); setContextMenu(null); }}>{ci("trash")}Удалить</button>
            </>
          )}
        </div>
      )}

      {/* Typing indicator */}
      {typingText && <div style={{ ...s.typingBar, ...(isNeo ? { ...mono, color: "var(--accent)" } : {}) }}>
        {isNeo ? `> ${typingText.replace("печатает...", "typing_")}` : typingText}
      </div>}

      {/* Format toolbar — collapsible drawer */}
      <div style={{ ...s.formatBar, overflow: "hidden", padding: showFormatBar ? "4px 16px" : "0 16px", maxHeight: showFormatBar ? 40 : 0, transition: "max-height 0.2s ease, padding 0.2s ease", borderTop: showFormatBar ? "1px solid var(--border)" : "none" }}>
        <button type="button" style={{ ...s.formatBtn, ...(isNeo ? mono : {}) }} onClick={() => applyFormat("bold")} title="Жирный (Ctrl+B)"><b>B</b></button>
        <button type="button" style={{ ...s.formatBtn, ...(isNeo ? mono : {}) }} onClick={() => applyFormat("italic")} title="Курсив (Ctrl+I)"><i>I</i></button>
        <button type="button" style={{ ...s.formatBtn, ...(isNeo ? mono : {}) }} onClick={() => applyFormat("underline")} title="Подчёркнутый (Ctrl+U)"><u>U</u></button>
        <button type="button" style={{ ...s.formatBtn, ...(isNeo ? mono : {}) }} onClick={() => applyFormat("strikeThrough")} title="Зачёркнутый (Ctrl+Shift+X)"><s>S</s></button>
        <button type="button" style={{ ...s.formatBtn, ...(isNeo ? mono : {}) }} onClick={() => applyFormat("spoiler")} title="Спойлер (Ctrl+Shift+P)">▮</button>
        <button
          type="button"
          title="Скрыть панель форматирования"
          onClick={() => { setShowFormatBar(false); localStorage.setItem("showFormatBar", "false"); }}
          style={{ ...s.formatBtn, marginLeft: "auto", color: "var(--text-muted)" }}
        >▾</button>
      </div>
      {!showFormatBar && (
        <div style={{ display: "flex", justifyContent: "center", padding: "2px 0", borderTop: "1px solid var(--border)" }}>
          <button
            type="button"
            title="Показать форматирование"
            onClick={() => { setShowFormatBar(true); localStorage.setItem("showFormatBar", "true"); }}
            style={{ background: "none", color: "var(--text-muted)", fontSize: 10, padding: "2px 12px", letterSpacing: 2, ...(isNeo ? mono : {}) }}
          >▴ Aa</button>
        </div>
      )}

      {/* Forward message modal */}
      {forwardMsg && (
        <div style={s.imageOverlay} onClick={() => setForwardMsg(null)}>
          <div style={s.forwardModal} onClick={(e) => e.stopPropagation()}>
            <h3 style={{ color: "var(--text-header)", margin: "0 0 12px" }}>Переслать сообщение</h3>
            <p style={{ color: "var(--text-muted)", fontSize: 12, marginBottom: 12 }}>"{(markerPreview(forwardMsg.content || "") ?? forwardMsg.content)?.slice(0, 80)}"</p>
            {allChats.filter((c) => c.id !== chat.id).map((c) => {
              const name = c.is_group ? c.name : c.members.find((m) => m.id !== currentUser.id)?.username;
              return (
                <div key={c.id} style={s.forwardChatItem} onClick={() => {
                  wsService.send({
                    type: "forward_message",
                    target_chat_id: c.id,
                    content: forwardMsg.content || (forwardMsg.file_url ? `[Файл: ${forwardMsg.file_name}]` : ""),
                    original_author: forwardMsg.sender_username,
                    file_url: forwardMsg.file_url,
                    file_name: forwardMsg.file_name,
                  });
                  setForwardMsg(null);
                }}>
                  <span>{c.is_group ? "#" : "@"} {name}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Image preview modal */}
      {previewImage && (
        <div
          style={s.imageOverlay}
          onClick={() => { setPreviewImage(null); setImgCtxMenu(null); }}
        >
          <img
            src={previewImage}
            style={{ ...s.imagePreview, cursor: "default" }}
            alt="preview"
            onDragStart={(e) => e.dataTransfer.setData("gandola/internal-image", "1")}
            onClick={(e) => { e.stopPropagation(); setImgCtxMenu(null); }}
            onContextMenu={(e) => openImgCtxMenu(e, previewImage, previewImage.split("/").pop() || "image")}
          />
        </div>
      )}

      {/* Image right-click context menu */}
      {imgCtxMenu && (
        <>
          {/* Backdrop: closes menu on outside click. Not rendered when previewImage is open
              because the overlay div already acts as the backdrop in that case. */}
          {!previewImage && (
            <div
              style={{ position: "fixed", inset: 0, zIndex: 1998 }}
              onClick={() => setImgCtxMenu(null)}
              onContextMenu={(e) => { e.preventDefault(); setImgCtxMenu(null); }}
            />
          )}
          <div
            style={{ position: "fixed", left: imgCtxMenu.x, top: imgCtxMenu.y, zIndex: 1999, background: "var(--bg-secondary)", border: "1px solid var(--border)", borderRadius: "var(--radius)", boxShadow: "var(--shadow)", width: 220, overflow: "hidden", transform: `translate(${imgCtxMenu.flipX ? "-100%" : "0"}, ${imgCtxMenu.flipY ? "-100%" : "0"})` }}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              style={{ ...s.ctxItem, width: "100%" }}
              onClick={() => { downloadImage(imgCtxMenu.url, imgCtxMenu.filename); setImgCtxMenu(null); }}
            >
              {ci("download")}Сохранить как...
            </button>
            <button
              style={{ ...s.ctxItem, width: "100%" }}
              onClick={() => { copyImage(imgCtxMenu.url); setImgCtxMenu(null); }}
            >
              {ci("copy")}Копировать изображение
            </button>
          </div>
        </>
      )}

      {/* Emoji picker */}
      {showEmoji && (
        <EmojiPicker
          onSelect={(emoji) => {
            const el = textInputRef.current;
            if (el) { el.focus(); document.execCommand("insertText", false, emoji); setText(el.innerText.trim()); }
            setShowEmoji(false);
          }}
          onClose={() => setShowEmoji(false)}
        />
      )}

      {/* Pending attachments preview (up to 10 files) */}
      {pendingAttachments.length > 0 && (
        <div style={{
          padding: "10px 16px",
          borderTop: "1px solid var(--border)",
          background: "var(--bg-secondary)",
          maxHeight: 280,
          overflowY: "auto",
        }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
            <span style={{ ...mono, color: "var(--text-muted)", fontSize: 12 }}>
              {isNeo ? `// ${pendingAttachments.length} файл(ов) · до 10 шт, каждый ≤ 10МБ` : `Файлов: ${pendingAttachments.length}/10`}
            </span>
            <div style={{ display: "flex", gap: 8 }}>
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                style={{
                  background: "transparent",
                  color: "var(--text-primary)",
                  border: "1px solid var(--border)",
                  borderRadius: isNeo ? 0 : 4,
                  padding: "4px 10px",
                  fontSize: 12,
                  cursor: "pointer",
                  ...mono,
                }}
              >
                {isNeo ? "[+ ЕЩЁ]" : "+ Ещё файлы"}
              </button>
              <button
                type="button"
                onClick={() => {
                  pendingAttachments.forEach((a) => a.preview && URL.revokeObjectURL(a.preview));
                  setPendingAttachments([]);
                }}
                style={{
                  background: "transparent",
                  color: "var(--text-muted)",
                  border: "1px solid var(--border)",
                  borderRadius: isNeo ? 0 : 4,
                  padding: "4px 10px",
                  fontSize: 12,
                  cursor: "pointer",
                  ...mono,
                }}
              >
                {isNeo ? "[ОТМЕНА]" : "Отмена"}
              </button>
              <button
                type="button"
                onClick={sendAttachmentPack}
                disabled={uploadingPack}
                style={{
                  background: "var(--accent)",
                  color: "var(--accent-text)",
                  border: "none",
                  borderRadius: isNeo ? 0 : 4,
                  padding: "4px 14px",
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: "pointer",
                  ...mono,
                  letterSpacing: isNeo ? "0.05em" : undefined,
                }}
              >
                {uploadingPack
                  ? (isNeo ? "[ОТПРАВКА...]" : "Отправка...")
                  : (isNeo ? `[ОТПРАВИТЬ ${pendingAttachments.length}]` : `Отправить ${pendingAttachments.length}`)}
              </button>
            </div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {pendingAttachments.map((att, idx) => (
              <div key={idx} style={{
                display: "flex",
                gap: 10,
                alignItems: "center",
                padding: 6,
                background: "var(--bg-tertiary)",
                borderRadius: isNeo ? 0 : 4,
                border: isNeo ? "1px solid var(--border)" : undefined,
              }}>
                {att.preview && att.video ? (
                  <video src={att.preview} muted preload="metadata" style={{ width: 48, height: 48, objectFit: "cover", borderRadius: isNeo ? 0 : 4, flexShrink: 0, background: "#000" }} />
                ) : att.preview ? (
                  <img src={att.preview} style={{ width: 48, height: 48, objectFit: "cover", borderRadius: isNeo ? 0 : 4, flexShrink: 0 }} />
                ) : (
                  <div style={{ width: 48, height: 48, background: "var(--bg-input)", borderRadius: isNeo ? 0 : 4, display: "flex", alignItems: "center", justifyContent: "center", color: "var(--text-muted)", flexShrink: 0 }}><Icon name="clip" size={22} /></div>
                )}
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ ...mono, fontSize: 12, color: "var(--text-primary)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" as const }}>
                    {att.file.name}
                  </div>
                  <input
                    type="text"
                    value={att.caption}
                    onChange={(e) => setPendingCaption(idx, e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter" && !e.ctrlKey && !e.shiftKey) { e.preventDefault(); sendAttachmentPack(); } }}
                    placeholder={isNeo ? "подпись..." : "Подпись (необязательно)"}
                    style={{
                      width: "100%",
                      marginTop: 3,
                      background: "var(--bg-input)",
                      border: "none",
                      padding: "3px 6px",
                      borderRadius: isNeo ? 0 : 3,
                      fontSize: 11,
                      color: "var(--text-primary)",
                      ...mono,
                    }}
                    maxLength={300}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => removePendingAttachment(idx)}
                  style={{ background: "none", color: "var(--text-muted)", fontSize: 16, padding: 4, cursor: "pointer" }}
                  title="Удалить"
                >✕</button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Reply preview bar — sits between attachments and the input */}
      {replyTo && (
        <div style={s.replyBar}>
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: 1, minWidth: 0 }}>
            Ответ для <b>{replyTo.sender_username}</b>:{" "}
            {replyTo.content ? <FormattedText text={markerPreview(replyTo.content) ?? replyTo.content} staticSpoiler /> : "..."}
          </span>
          <button style={s.replyBarClose} onClick={() => setReplyTo(null)}>✕</button>
        </div>
      )}

      {/* Input — locked in channel mode when current user isn't the creator */}
      {(() => {
        const isLockedChannel =
          chat.is_group && chat.allow_all_write === false && chat.created_by !== currentUser.id;
        if (isLockedChannel) {
          return (
            <div style={{
              padding: "14px 16px",
              borderTop: "1px solid var(--border)",
              background: "var(--bg-secondary)",
              color: "var(--text-muted)",
              fontSize: 13,
              textAlign: "center" as const,
              ...(isNeo ? { fontFamily: "var(--font-mono)", letterSpacing: "0.04em" } : {}),
            }}>
              {isNeo ? "// канал · писать_может_только_создатель" : <>{ci("lock", 13)}Это канал — писать может только создатель</>}
            </div>
          );
        }
        return null;
      })()}
      <form onSubmit={sendMessage} style={{ ...s.inputBar, position: "relative", ...(chat.is_group && chat.allow_all_write === false && chat.created_by !== currentUser.id ? { display: "none" } : {}) }}>
        {mentionQuery != null && <MentionPopup items={mentionItems} index={mentionIndex} onPick={insertMention} onHover={setMentionIndex} isNeo={isNeo} />}
        <button type="button" style={s.attachBtn} onClick={() => fileRef.current?.click()} title="Прикрепить файл"><Icon name="clip" size={18} /></button>
        <button type="button" style={s.attachBtn} onClick={() => setShowCircle(true)} title="Кружок"><Icon name="circle-video" size={18} /></button>
        {!chat.is_notes && (
          <button type="button" style={s.attachBtn} onClick={() => setShowPollModal(true)} title="Опрос"><Icon name="poll" size={18} /></button>
        )}
        {chat.is_notes && (
          <button type="button" style={s.attachBtn} onClick={() => setShowReminderModal(true)} title="Напоминание"><Icon name="bell" size={18} /></button>
        )}
        <input type="file" multiple ref={fileRef} style={{ display: "none" }} onChange={handleFileInput} />
        <button
          type="button"
          style={s.emojiBtn}
          onClick={() => setShowEmoji(!showEmoji)}
          title="Эмодзи"
        ><Icon name="smile" size={20} /></button>
        {isNeo && <span style={{ color: "var(--accent)", ...mono, fontSize: 14, marginRight: 2 }}>&gt;</span>}
        <div
          ref={textInputRef}
          contentEditable
          suppressContentEditableWarning
          data-placeholder={isNeo
            ? `написать_${(chat.is_group ? chat.name : getChatTitle())?.toLowerCase().replace(/\s+/g, "_")}...`
            : `Написать ${chat.is_group ? "в группе" : getChatTitle()}...`}
          className="chat-input"
          style={{ ...s.textInput, ...(isNeo ? mono : {}), overflowY: "auto" as const, outline: "none", whiteSpace: "pre-wrap" as const, wordBreak: "break-word" as const, cursor: pendingAttachments.length > 0 ? "not-allowed" : "text", opacity: pendingAttachments.length > 0 ? 0.4 : 1, pointerEvents: pendingAttachments.length > 0 ? "none" as const : undefined }}
          onInput={(e) => {
            const div = e.currentTarget;
            setText(div.innerText.trim());
            handleTyping();
            updateMention();
            div.style.height = "auto";
            div.style.height = Math.min(div.scrollHeight, 160) + "px";
          }}
          onKeyDown={(e) => {
            if (handleMentionKey(e)) return;
            if (e.key === "Enter" && !e.ctrlKey && !e.shiftKey) {
              e.preventDefault();
              if (pendingAttachments.length > 0) { sendAttachmentPack(); return; }
              sendMessage(e as any);
            } else if (e.key === "Enter" && (e.ctrlKey || e.shiftKey)) {
              e.preventDefault();
              resetInlineFormat();
              document.execCommand("insertText", false, "\n");
            } else if (e.key === " ") {
              e.preventDefault();
              resetInlineFormat();
              document.execCommand("insertText", false, " ");
              setText(textInputRef.current?.innerText.trim() || "");
            } else if (e.ctrlKey && !e.shiftKey && e.code === "KeyB") {
              e.preventDefault(); if (!e.repeat) applyFormat("bold");
            } else if (e.ctrlKey && !e.shiftKey && e.code === "KeyI") {
              e.preventDefault(); if (!e.repeat) applyFormat("italic");
            } else if (e.ctrlKey && !e.shiftKey && e.code === "KeyU") {
              e.preventDefault(); if (!e.repeat) applyFormat("underline");
            } else if (e.ctrlKey && e.shiftKey && e.code === "KeyX") {
              e.preventDefault(); if (!e.repeat) applyFormat("strikeThrough");
            } else if (e.ctrlKey && e.shiftKey && e.code === "KeyP") {
              e.preventDefault(); if (!e.repeat) applyFormat("spoiler");
            }
          }}
          onPaste={(e) => {
            e.preventDefault();
            const plain = e.clipboardData.getData("text/plain");
            document.execCommand("insertText", false, plain);
          }}
        />
        <button
          type="submit"
          className={isNeo ? `send-btn-neo ${sendFlash ? "flash" : ""}` : ""}
          style={{
            ...s.sendBtn,
            ...(isNeo ? { ...mono, borderRadius: 0, width: "auto", padding: "9px 16px", fontSize: 12, fontWeight: 700, letterSpacing: 1 } : {}),
            ...(pendingAttachments.length > 0 ? { opacity: 0.35, pointerEvents: "none" as const, transform: "none" } : {}),
          }}
          disabled={pendingAttachments.length > 0 || !text.trim()}
        >{isNeo ? "SEND" : <Icon name="send" size={18} strokeWidth={2} style={{ verticalAlign: "middle" }} />}</button>
      </form>

      {showCircle && (
        <CircleRecorder accent="var(--accent)" isNeo={isNeo} onCancel={() => setShowCircle(false)} onDone={(f) => { setShowCircle(false); void sendFile(f); }} />
      )}
      {showPollModal && (
        <PollComposeModal
          isNeo={isNeo}
          onClose={() => setShowPollModal(false)}
          onCreate={async (data) => {
            const res = await pollsApi.create(chat.id, data);
            setPolls((prev) => ({ ...prev, [res.data.id]: res.data }));
            setShowPollModal(false);
          }}
        />
      )}

      {showReminderModal && (
        <ReminderModal isNeo={isNeo} onClose={() => setShowReminderModal(false)} />
      )}
    </div>
  );
}

// «Заметки»: модалка создания напоминания — текст + пресеты времени/своё.
export function ReminderModal({ isNeo, onClose }: { isNeo: boolean; onClose: () => void }) {
  const [text, setText] = useState("");
  const [custom, setCustom] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  async function create(at: Date) {
    if (!text.trim()) { setErr("Напиши текст напоминания"); return; }
    if (at.getTime() <= Date.now()) { setErr("Время уже прошло"); return; }
    setBusy(true);
    setErr("");
    try {
      await notesApi.createReminder(text.trim(), at.toISOString());
      onClose(); // карточка прилетит по WS
    } catch (e: any) {
      setErr(e.response?.data?.detail || "Не получилось — попробуй ещё раз");
      setBusy(false);
    }
  }

  const presets: Array<[string, () => Date]> = [
    ["Через 30 минут", () => new Date(Date.now() + 30 * 60000)],
    ["Через час", () => new Date(Date.now() + 60 * 60000)],
    ["Через 3 часа", () => new Date(Date.now() + 180 * 60000)],
    ["Завтра в 10:00", () => {
      const d = new Date();
      d.setDate(d.getDate() + 1);
      d.setHours(10, 0, 0, 0);
      return d;
    }],
  ];

  const box: React.CSSProperties = {
    width: "min(400px, calc(100vw - 48px))", background: "var(--bg-primary)",
    border: `1px solid ${isNeo ? "var(--accent)" : "var(--border)"}`,
    borderRadius: isNeo ? 0 : 12, padding: 18,
    ...(isNeo ? { fontFamily: "var(--font-mono)" } : {}),
  };
  const btn: React.CSSProperties = {
    padding: "8px 10px", borderRadius: isNeo ? 0 : 6, border: "1px solid var(--border)",
    background: "var(--bg-secondary)", color: "var(--text-primary)", cursor: "pointer", fontSize: 12.5,
  };
  return (
    <div
      style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.6)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1500 }}
      onClick={onClose}
    >
      <div style={box} onClick={(e) => e.stopPropagation()}>
        <div style={{ color: "var(--text-header)", fontWeight: 700, fontSize: 15, marginBottom: 12 }}>
          {isNeo ? "// НАПОМИНАНИЕ" : <>{ci("bell", 15)}Напоминание</>}
        </div>
        <input
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="О чём напомнить?"
          maxLength={500}
          style={{ width: "100%", boxSizing: "border-box", padding: "9px 11px", borderRadius: isNeo ? 0 : 6, border: "1px solid var(--border)", background: "var(--bg-input)", color: "var(--text-primary)", fontSize: 13, marginBottom: 12 }}
        />
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 12 }}>
          {presets.map(([label, fn]) => (
            <button key={label} disabled={busy} style={btn} onClick={() => create(fn())}>{label}</button>
          ))}
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <input
            type="datetime-local"
            value={custom}
            onChange={(e) => setCustom(e.target.value)}
            style={{ flex: 1, padding: "7px 9px", borderRadius: isNeo ? 0 : 6, border: "1px solid var(--border)", background: "var(--bg-input)", color: "var(--text-primary)", fontSize: 12.5 }}
          />
          <button
            disabled={busy || !custom}
            style={{ ...btn, background: "var(--accent, #5865f2)", color: isNeo ? "#0a0a0a" : "#fff", border: "none", fontWeight: 700 }}
            onClick={() => custom && create(new Date(custom))}
          >
            Создать
          </button>
        </div>
        {err && <div style={{ color: "#ed4245", fontSize: 12, marginTop: 10 }}>{err}</div>}
      </div>
    </div>
  );
}

// Карточка напоминания в «Заметках»: текст, срок, отмена до срабатывания.
function ReminderCard({ payload, isNeo, isMine }: {
  payload: { id: number; text: string; remind_at: string; fired?: boolean };
  isNeo: boolean;
  isMine: boolean;
}) {
  const at = new Date(payload.remind_at);
  const when = at.toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  const fired = !!payload.fired;
  const edge = fired ? "var(--text-muted)" : "var(--accent, #5865f2)";
  return (
    <div style={{
      border: `1px solid ${edge}`, borderRadius: isNeo ? 0 : 8, padding: "8px 12px",
      display: "flex", flexDirection: "column", gap: 4, minWidth: 180,
      ...(isNeo ? { fontFamily: "var(--font-mono)" } : {}),
    }}>
      <span style={{ fontSize: 11, fontWeight: 700, color: edge }}>
        {fired ? <>{ci("check", 12)}сработало</> : <>{ci("bell", 12)}на {when}</>}
      </span>
      <span style={{ fontSize: 13.5, color: isNeo && isMine ? "#0a0a0a" : isMine ? "#fff" : "var(--text-primary)" }}>
        {payload.text}
      </span>
      {!fired && (
        <button
          style={{ alignSelf: "flex-start", marginTop: 2, background: "none", border: "none", cursor: "pointer", fontSize: 11, color: edge, textDecoration: "underline", padding: 0 }}
          onClick={() => notesApi.cancelReminder(payload.id).catch(() => {})}
        >
          отменить
        </button>
      )}
    </div>
  );
}

function GroupHeaderAvatar({ chat, currentUser, isNeo }: { chat: ChatOut; currentUser: UserOut; isNeo: boolean }) {
  const fileInput = useRef<HTMLInputElement>(null);
  const isCreator = chat.created_by === currentUser.id;
  const size = 28;
  const radius = isNeo ? 5 : "50%";
  const BASE_URL = import.meta.env.VITE_API_URL || "https://2-26-117-77.sslip.io";

  async function pickFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      await chatApi.uploadGroupAvatar(chat.id, f);
    } catch (err) {
      console.error("[group avatar] upload failed", err);
    }
    e.target.value = "";
  }

  return (
    <label
      onClick={(e) => { if (!isCreator) e.preventDefault(); }}
      style={{
        position: "relative" as const,
        width: size, height: size,
        borderRadius: radius as any,
        cursor: isCreator ? "pointer" : "default",
        flexShrink: 0,
        display: "block",
      }}
      title={isCreator ? "Сменить аватарку" : ""}
    >
      {chat.avatar_url ? (
        <img
          src={chat.avatar_url.startsWith("http") ? chat.avatar_url : `${BASE_URL}${chat.avatar_url}`}
          style={{ width: size, height: size, borderRadius: radius as any, objectFit: "cover" as const, display: "block",
                   border: isNeo ? "1px solid var(--accent)" : undefined }}
          alt={chat.name || "group"}
        />
      ) : (
        <div style={{
          width: size, height: size, borderRadius: radius as any,
          background: isNeo ? "#0a0a0a" : "#5865f2",
          color: isNeo ? "var(--accent)" : "#fff",
          display: "flex", alignItems: "center", justifyContent: "center",
          fontWeight: 700, fontSize: 14,
          fontFamily: isNeo ? "var(--font-mono)" : undefined,
          border: isNeo ? "1px solid var(--accent)" : undefined,
        }}>
          #
        </div>
      )}
      {isCreator && <input ref={fileInput} type="file" accept="image/*" style={{ display: "none" }} onChange={pickFile} />}
    </label>
  );
}

function CallRecordCard({ kind, durationSec, participants, initiatorId, currentUserId, isNeo, isMine }: {
  kind: "completed" | "missed" | "declined" | "cancelled";
  durationSec: number;
  participants: number;
  initiatorId: number;
  currentUserId: number;
  isNeo: boolean;
  isMine: boolean;
}) {
  const mono = isNeo ? { fontFamily: "var(--font-mono)" } : {};
  const initiatedByMe = initiatorId === currentUserId;
  let title = "";
  let icon: React.ComponentProps<typeof Icon>["name"] = "phone";
  let color = "var(--text-primary)";
  if (kind === "completed") {
    const min = Math.floor(durationSec / 60);
    const sec = durationSec % 60;
    const time = min > 0 ? `${min} мин ${sec.toString().padStart(2, "0")} сек` : `${sec} сек`;
    title = participants > 2 ? `Звонок · ${time} · ${participants} участника` : `Звонок · ${time}`;
    icon = "phone";
  } else if (kind === "missed") {
    title = initiatedByMe ? "Никто не ответил" : "Пропущенный звонок";
    icon = "phone-off";
    color = "#ed4245";
  } else if (kind === "declined") {
    title = initiatedByMe ? "Отклонён" : "Вы отклонили звонок";
    icon = "x";
    color = "#ed4245";
  } else if (kind === "cancelled") {
    title = initiatedByMe ? "Вы отменили звонок" : "Звонок отменён";
    icon = "reply";
    color = "var(--text-muted)";
  }
  const cardBg = isMine
    ? (isNeo ? "rgba(0,0,0,0.18)" : "rgba(255,255,255,0.16)")
    : (isNeo ? "transparent" : "rgba(0,0,0,0.18)");
  const cardBorder = isMine
    ? (isNeo ? "1px solid rgba(0,0,0,0.55)" : "1px solid rgba(255,255,255,0.55)")
    : `1px solid ${isNeo ? "var(--border-strong)" : "var(--border)"}`;
  const titleColor = isMine ? (isNeo ? "#0a0a0a" : "#fff") : color;
  return (
    <div style={{
      display: "inline-flex",
      alignItems: "center",
      gap: 10,
      padding: "8px 12px",
      background: cardBg,
      border: cardBorder,
      borderRadius: isNeo ? 0 : 8,
      margin: "2px 0",
      ...mono,
      fontSize: 13,
    }}>
      <Icon name={icon} size={18} style={{ color: titleColor }} />
      <span style={{ color: titleColor, fontWeight: 600 }}>{isNeo ? `// ${title.toLowerCase()}` : title}</span>
    </div>
  );
}

// Карточка Гандолиума: "/quest_card {json}" от поллера — закрытые задания,
// прожарки, командные и рампаги. Клик ведёт на экран компендиума.
function QuestCardMsg({ payload, isNeo, isMine, senderName }: {
  payload: any;
  isNeo: boolean;
  isMine: boolean;
  senderName: string;
}) {
  const mono = isNeo ? { fontFamily: "var(--font-mono)" } : {};
  const BLOOD = "#ff6a5e";
  const GOLD = "#ffd24a";
  const kind: string = payload.kind || "quest";
  const special: string | undefined = payload.special;
  const isAnti = kind === "anti";
  const isTeam = kind === "team";
  // Карточка лежит внутри пузыря сообщения, а поллер постит её от имени
  // самого игрока — то есть «герой» всегда видит её как СВОЁ сообщение.
  // Поэтому цвета считаем по всем четырём комбинациям тема × своё/чужое:
  //   neo + mine    → лаймовый пузырь → тёмный текст
  //   discord + mine → blurple-пузырь → белый текст (accent сливался бы!)
  //   чужое          → тёмный пузырь → акцентные цвета
  const darkOnLime = isNeo && isMine;
  const lightOnBlurple = !isNeo && isMine;
  const items: Array<{ name: string; gas: number; title?: string; cat?: string }> = payload.items || [];
  // Тайные задания — золотые везде, где встречаются (полка, чужие полки,
  // эта карточка): хозяин хотел, чтобы они бросались в глаза.
  const secretCount = items.filter((it) => it.cat === "secret").length;
  const hasSecret = secretCount > 0;
  const edgeHue = special === "rampage" ? BLOOD : special === "fullstack" ? GOLD : isAnti ? BLOOD : hasSecret ? GOLD : null;
  const edge = darkOnLime
    ? "rgba(0,0,0,0.55)"
    : (edgeHue ?? (lightOnBlurple ? "rgba(255,255,255,0.7)" : "var(--accent)"));

  const cardBg = isNeo
    ? (isMine ? "rgba(0,0,0,0.18)" : "transparent")
    : (isMine ? "rgba(255,255,255,0.16)" : "rgba(88,101,242,0.08)");
  const titleColor = isNeo
    ? (isMine ? "#0a0a0a" : "var(--text-header)")
    : (isMine ? "#fff" : "var(--text-header)");
  const subColor = isNeo
    ? (isMine ? "rgba(0,0,0,0.65)" : "var(--text-muted)")
    : (isMine ? "rgba(255,255,255,0.75)" : "var(--text-muted)");
  const headerColor = darkOnLime ? "#0a0a0a" : (edgeHue ?? titleColor);
  const gasColor = darkOnLime ? "#0a0a0a" : lightOnBlurple ? "#fff" : (isAnti ? BLOOD : "var(--accent)");
  const levelColor = darkOnLime ? "#0a0a0a" : lightOnBlurple ? "#fff" : "var(--accent)";
  const titleGold = darkOnLime ? "rgba(10,10,10,0.8)" : GOLD;

  // Заголовок: эмодзи-акценты — из шрифта Twemoji, а «фирменные» ⛽/🔓 —
  // линейными иконками (стиль «Б»)
  const header: React.ReactNode = special === "rampage" ? "🚨 РАМПАГА!!!"
    : special === "fullstack" ? "🏆 СТАК ПОБЕДИЛ"
    : isAnti ? "💀 ПРОЖАРКА"
    : isTeam ? "🤝 КОМАНДНОЕ"
    : hasSecret && secretCount === items.length ? <>{ci("unlock", 13)}ТАЙНОЕ ОТКРЫТО</>
    : <><Gas size={13} style={{ marginRight: 6 }} />ЗАДАНИЕ ЗАКРЫТО</>;

  const who = isTeam
    ? (payload.who || payload.names || []).join(" + ")
    : (payload.username || senderName);

  const openCompendium = () => {
    window.dispatchEvent(new CustomEvent("set-app-mode", { detail: { mode: "compendium" } }));
  };

  // Итоги недели: топ газа, винрейт, граммар-наци (воскресная карточка).
  if (kind === "week_recap") {
    const topGas: Array<{ username: string; gas: number }> = payload.top_gas || [];
    const winrate: Array<{ username: string; wins: number; games: number; pct: number }> = payload.winrate || [];
    const grammar: { username: string; errors: number } | null = payload.grammar || null;
    const medals = ["🥇", "🥈", "🥉"];
    return (
      <div
        onClick={openCompendium}
        title="Открыть Гандолиум"
        style={{
          padding: "10px 12px",
          background: cardBg,
          border: `1px solid ${edge}`,
          borderLeft: `3px solid ${edge}`,
          borderRadius: isNeo ? 0 : 8,
          margin: "4px 0",
          maxWidth: 380,
          cursor: "pointer",
        }}
      >
        <div style={{ ...mono, fontWeight: 800, fontSize: 12.5, letterSpacing: "0.06em", color: headerColor }}>
          📅 ИТОГИ НЕДЕЛИ
        </div>
        <div style={{ ...mono, color: subColor, fontSize: 12, marginTop: 2 }}>{payload.week_label}</div>
        {topGas.length > 0 && (
          <div style={{ display: "flex", flexDirection: "column", gap: 3, marginTop: 8 }}>
            {topGas.map((r, i) => (
              <div key={i} style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "baseline" }}>
                <span style={{ ...mono, fontSize: 13, fontWeight: 700, color: titleColor }}>
                  {medals[i] || `${i + 1}.`} {r.username}
                </span>
                <span style={{ ...mono, fontSize: 12.5, fontWeight: 800, color: gasColor, whiteSpace: "nowrap" }}>
                  +{r.gas} <Gas />
                </span>
              </div>
            ))}
          </div>
        )}
        {winrate.length > 0 && (
          <div style={{ ...mono, fontSize: 11.5, color: subColor, marginTop: 8 }}>
            🎯 Винрейт: {winrate.map((w) => `${w.username} ${w.pct}% (${w.wins}/${w.games})`).join(" · ")}
          </div>
        )}
        {grammar && (
          <div style={{ ...mono, fontSize: 11.5, color: subColor, marginTop: 4 }}>
            📖 Граммар-наци недели отмечает: <b style={{ color: titleColor }}>{grammar.username}</b> — {grammar.errors} очепяток
          </div>
        )}
      </div>
    );
  }

  // Ставки рассудились: итоги по одной катке (постится от имени цели).
  if (kind === "bet_result") {
    const m = payload.match || {};
    const items: Array<{ bettor: string; label: string; outcome: string; delta: number; stake: number }> =
      payload.items || [];
    const outcomeColor = (o: string) =>
      darkOnLime ? "#0a0a0a" : o === "won" ? "#57f287" : o === "lost" ? BLOOD : subColor;
    const outcomeText = (it: any): React.ReactNode =>
      it.outcome === "won" ? <>✅ +{it.delta}<Gas size={12} /></>
        : it.outcome === "lost" ? <>❌ -{it.stake}<Gas size={12} /></>
        : <>{ci("reply", 12)}возврат</>;
    return (
      <div
        onClick={openCompendium}
        title="Открыть Гандолиум"
        style={{
          padding: "10px 12px",
          background: cardBg,
          border: `1px solid ${edge}`,
          borderLeft: `3px solid ${edge}`,
          borderRadius: isNeo ? 0 : 8,
          margin: "4px 0",
          maxWidth: 380,
          cursor: "pointer",
        }}
      >
        <div style={{ ...mono, fontWeight: 800, fontSize: 12.5, letterSpacing: "0.06em", color: headerColor }}>
          🎲 СТАВКИ РАССУЖЕНЫ
        </div>
        <div style={{ ...mono, color: subColor, fontSize: 12, marginTop: 2 }}>
          катка {payload.target}: {m.is_win ? "победа" : "поражение"} · {m.kills}/{m.deaths}/{m.assists}
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 3, marginTop: 8 }}>
          {items.map((it, i) => (
            <div key={i} style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "baseline" }}>
              <span style={{ ...mono, fontSize: 12.5, fontWeight: 700, color: titleColor, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {it.bettor}: {it.label}
              </span>
              <span style={{ ...mono, fontSize: 12, fontWeight: 800, color: outcomeColor(it.outcome), whiteSpace: "nowrap" }}>
                {outcomeText(it)}
              </span>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // Финал сезона: карточка-подиум 🥇🥈🥉 (постится от имени чемпиона).
  if (kind === "season_final") {
    const podium: Array<{ place: number; username: string; gas: number; level: number; quests_done: number }> =
      payload.podium || [];
    const medals: Record<number, string> = { 1: "🥇", 2: "🥈", 3: "🥉" };
    const placeColor = (place: number) =>
      darkOnLime ? "#0a0a0a"
        : place === 1 ? GOLD
        : place === 2 ? "#c0c6cf"
        : "#cd7f32";
    return (
      <div
        onClick={openCompendium}
        title="Открыть Гандолиум"
        style={{
          padding: "10px 12px",
          background: cardBg,
          border: `1px solid ${darkOnLime ? "rgba(0,0,0,0.55)" : GOLD}`,
          borderLeft: `3px solid ${darkOnLime ? "rgba(0,0,0,0.55)" : GOLD}`,
          borderRadius: isNeo ? 0 : 8,
          margin: "4px 0",
          maxWidth: 380,
          cursor: "pointer",
        }}
      >
        <div style={{ ...mono, fontWeight: 800, fontSize: 12.5, letterSpacing: "0.06em", color: darkOnLime ? "#0a0a0a" : GOLD }}>
          🏆 ИТОГИ СЕЗОНА{payload.theme === "halloween" ? " 🎃" : payload.theme === "nonut" ? " 🍆" : payload.theme === "xmas" ? " 🎄" : payload.theme === "newyear" ? " 🎆" : ""}
        </div>
        <div style={{ ...mono, color: subColor, fontSize: 12, marginTop: 2 }}>
          Сезон {payload.season_name || payload.season} закрыт · игроков: {payload.players ?? podium.length}
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 5, marginTop: 8 }}>
          {podium.map((p) => (
            <div key={p.place} style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "baseline" }}>
              <span style={{ ...mono, fontSize: p.place === 1 ? 14 : 13, fontWeight: 800, color: placeColor(p.place) }}>
                {medals[p.place] || p.place} {p.username}
                {p.place === 1 && (
                  <span style={{ color: titleGold, fontSize: 11, marginLeft: 6 }}>
                    титул «Чемпион {payload.season_name || ""}»
                  </span>
                )}
              </span>
              <span style={{ ...mono, fontSize: 12.5, fontWeight: 800, color: gasColor, whiteSpace: "nowrap" }}>
                {p.gas} <Gas /> · ур. {p.level}
              </span>
            </div>
          ))}
        </div>
        {payload.prize?.title && (
          <div style={{ ...mono, fontSize: 12.5, marginTop: 8, color: darkOnLime ? "#0a0a0a" : GOLD, fontWeight: 800 }}>
            🎁 Приз сезона: {payload.prize.title}
            <span style={{ fontWeight: 500, color: subColor }}> — достаётся {payload.prize.winner}</span>
          </div>
        )}
        <div style={{ ...mono, fontSize: 11.5, color: subColor, marginTop: 8 }}>
          Подиум получил рамки, полная таблица — в архиве Гандолиума
        </div>
      </div>
    );
  }

  return (
    <div
      onClick={openCompendium}
      title="Открыть Гандолиум"
      style={{
        padding: "10px 12px",
        background: cardBg,
        border: `1px solid ${edge}`,
        borderLeft: `3px solid ${edge}`,
        borderRadius: isNeo ? 0 : 8,
        margin: "4px 0",
        maxWidth: 380,
        cursor: "pointer",
      }}
    >
      <div style={{ ...mono, fontWeight: 800, fontSize: 12.5, letterSpacing: "0.06em", color: headerColor }}>
        {header}
      </div>
      <div style={{ ...mono, color: subColor, fontSize: 12, marginTop: 2 }}>{who}</div>
      <div style={{ display: "flex", flexDirection: "column", gap: 3, marginTop: 8 }}>
        {items.map((it, i) => {
          const secret = it.cat === "secret";
          return (
            <div key={i} style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "baseline" }}>
              <span style={{ ...mono, fontSize: 13, fontWeight: 700, color: secret ? titleGold : titleColor }}>
                {secret && ci("unlock", 12)}{it.name}
                {it.title && <span style={{ color: titleGold, fontSize: 11, marginLeft: 6 }}>титул «{it.title}»</span>}
              </span>
              <span style={{ ...mono, fontSize: 12.5, fontWeight: 800, color: secret ? titleGold : gasColor, whiteSpace: "nowrap" }}>
                {it.gas < 0 ? "" : "+"}{it.gas} <Gas />
              </span>
            </div>
          );
        })}
      </div>
      {(payload.new_level || payload.gas_total != null) && (
        <div style={{ ...mono, fontSize: 11.5, color: subColor, marginTop: 8, display: "flex", gap: 12, flexWrap: "wrap" }}>
          {payload.new_level && (
            <span style={{ color: levelColor, fontWeight: 800 }}>
              🆙 УРОВЕНЬ {payload.new_level}
            </span>
          )}
          {payload.gas_total != null && <span>всего: {payload.gas_total} <Gas size={12} /> · ур. {payload.level}</span>}
        </div>
      )}
    </div>
  );
}


function DotaInviteCard({ msgId, chatId, isNeo, isMine, senderName, ready, myId, gold }: {
  msgId: number;
  chatId: number;
  isNeo: boolean;
  isMine: boolean;
  senderName: string;
  ready: Array<{ user_id: number; username: string }>;
  myId: number;
  gold?: boolean; // Гандолиум ур.10: золотой зов
}) {
  const mono = isNeo ? { fontFamily: "var(--font-mono)" } : {};
  // Same palette juggling as PokerInviteCard — the card sits inside a message
  // bubble whose background depends on theme + own/other message.
  const cardBg = isNeo
    ? (isMine ? "rgba(0,0,0,0.18)" : "transparent")
    : (isMine ? "rgba(255,255,255,0.16)" : "rgba(88,101,242,0.08)");
  let cardBorder = isNeo
    ? (isMine ? "1px solid rgba(0,0,0,0.55)" : "1px solid var(--accent)")
    : (isMine ? "1px solid rgba(255,255,255,0.55)" : "1px solid rgba(88,101,242,0.4)");
  if (gold) cardBorder = "1.5px solid #ffd24a";
  const titleColor = isNeo
    ? (isMine ? "#0a0a0a" : "var(--text-header)")
    : (isMine ? "#fff" : "var(--text-header)");
  const subColor = isNeo
    ? (isMine ? "rgba(0,0,0,0.65)" : "var(--text-muted)")
    : (isMine ? "rgba(255,255,255,0.75)" : "var(--text-muted)");
  const btnBg = isNeo
    ? (isMine ? "#0a0a0a" : "var(--accent)")
    : (isMine ? "rgba(255,255,255,0.95)" : "var(--accent)");
  const btnColor = isNeo ? "var(--accent)" : (isMine ? "var(--accent)" : "var(--accent-text)");

  // Pull the current ready-list once when the card appears (state on the
  // server is in-memory; live updates then arrive via dota_ready_update).
  React.useEffect(() => {
    wsService.send({ type: "dota_ready_request", chat_id: chatId, message_id: msgId });
  }, [msgId, chatId]);

  const iAmReady = ready.some((r) => r.user_id === myId);
  const readyLine = ready.length
    ? ready.map((r) => (r.user_id === myId ? "ты" : r.username)).join(", ")
    : null;

  const play = () => {
    // Mark me as ready (idempotent server-side), then fire up Dota via the
    // Steam protocol link. In Electron — through the shell; in a plain
    // browser (web build) — via location, the browser asks to open Steam.
    wsService.send({ type: "dota_ready", chat_id: chatId, message_id: msgId });
    const url = "steam://rungameid/570";
    const electron = (window as any).electron;
    if (electron?.openExternal) electron.openExternal(url);
    else window.location.href = url;
  };

  return (
    <div style={{
      padding: "10px 12px",
      background: cardBg,
      border: cardBorder,
      borderRadius: isNeo ? 0 : 8,
      margin: "4px 0",
      maxWidth: 360,
    }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <div style={{ fontSize: 28, display: "flex", color: gold ? "#ffd24a" : titleColor }}>{gold ? <Emoji e="👑" /> : <Icon name="swords" size={30} strokeWidth={1.5} />}</div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ ...mono, color: gold ? "#ffd24a" : titleColor, fontWeight: 700, fontSize: 14 }}>
            {isNeo ? "// ГАЗУЕМ_В_ДОТАН" : "Газуем в дотан"}
          </div>
          <div style={{ ...mono, color: subColor, fontSize: 12, marginTop: 2 }}>
            {isNeo ? `${senderName} зовёт катку` : `${senderName} зовёт катку`}
          </div>
        </div>
        <button
          onClick={play}
          style={{
            background: btnBg,
            color: btnColor,
            border: "none",
            borderRadius: isNeo ? 0 : 6,
            padding: "8px 14px",
            fontSize: 13,
            fontWeight: 700,
            cursor: "pointer",
            letterSpacing: isNeo ? "0.05em" : undefined,
            ...mono,
          }}
          title="Запустить Dota 2 через Steam"
        >
          {isNeo ? (iAmReady ? "[В ИГРУ →]" : "[ИГРАТЬ]") : (iAmReady ? "В игру →" : "Играть")}
        </button>
      </div>
      {readyLine && (
        <div style={{ ...mono, color: subColor, fontSize: 11.5, marginTop: 8 }}>
          {isNeo ? `> готовы: ${readyLine}` : <>{ci("check", 12)}Готовы: {readyLine}</>}
        </div>
      )}
    </div>
  );
}

function PokerInviteCard({ tableId, chatId, isNeo, isMine, senderName }: { tableId: number; chatId: number; isNeo: boolean; isMine: boolean; senderName: string }) {
  const mono = isNeo ? { fontFamily: "var(--font-mono)" } : {};
  // The card sits inside the message bubble, so the surrounding background varies:
  //  - Neo own bubble: lime (#87b82a) → use dark text + dark border
  //  - Neo other bubble: dark grey (#131313) → keep light text + accent border
  //  - Discord own bubble: blurple (#5865f2) → light text + light border
  //  - Discord other: dark grey → muted backdrop tint
  const cardBg = isNeo
    ? (isMine ? "rgba(0,0,0,0.18)" : "transparent")
    : (isMine ? "rgba(255,255,255,0.16)" : "rgba(88,101,242,0.08)");
  const cardBorder = isNeo
    ? (isMine ? "1px solid rgba(0,0,0,0.55)" : "1px solid var(--accent)")
    : (isMine ? "1px solid rgba(255,255,255,0.55)" : "1px solid rgba(88,101,242,0.4)");
  const titleColor = isNeo
    ? (isMine ? "#0a0a0a" : "var(--text-header)")
    : (isMine ? "#fff" : "var(--text-header)");
  const subColor = isNeo
    ? (isMine ? "rgba(0,0,0,0.65)" : "var(--text-muted)")
    : (isMine ? "rgba(255,255,255,0.75)" : "var(--text-muted)");
  const btnBg = isNeo
    ? (isMine ? "#0a0a0a" : "var(--accent)")
    : (isMine ? "rgba(255,255,255,0.95)" : "var(--accent)");
  const btnColor = isNeo
    ? (isMine ? "var(--accent)" : "var(--accent-text)")
    : (isMine ? "var(--accent)" : "var(--accent-text)");
  return (
    <div style={{
      display: "flex",
      alignItems: "center",
      gap: 12,
      padding: "10px 12px",
      background: cardBg,
      border: cardBorder,
      borderRadius: isNeo ? 0 : 8,
      margin: "4px 0",
      maxWidth: 360,
    }}>
      <div style={{ display: "flex", color: titleColor }}><Icon name="cards" size={30} strokeWidth={1.5} /></div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ ...mono, color: titleColor, fontWeight: 700, fontSize: 14 }}>
          {isNeo ? `// ПОКЕРНЫЙ_СТОЛ #${tableId}` : `Покерный стол #${tableId}`}
        </div>
        <div style={{ ...mono, color: subColor, fontSize: 12, marginTop: 2 }}>
          {isNeo ? `${senderName} зовёт играть` : `${senderName} зовёт играть в покер`}
        </div>
      </div>
      <button
        onClick={() => {
          // Main.tsx откроет этот чат и его столы, Poker выберет стол по id
          window.dispatchEvent(new CustomEvent("open-poker-table", { detail: { chatId, tableId } }));
        }}
        style={{
          background: btnBg,
          color: btnColor,
          border: "none",
          borderRadius: isNeo ? 0 : 6,
          padding: "8px 14px",
          fontSize: 13,
          fontWeight: 700,
          cursor: "pointer",
          letterSpacing: isNeo ? "0.05em" : undefined,
          ...mono,
        }}
      >
        {isNeo ? "[СЕСТЬ]" : "Сесть"}
      </button>
    </div>
  );
}

export type ReadStatus = "sending" | "sent" | "delivered" | "read";

export function ReadBar({ status }: { status: ReadStatus }) {
  const fill = { sending: 0, sent: 1, delivered: 2, read: 3 }[status];
  const [pulse, setPulse] = React.useState(false);
  const prev = React.useRef(status);
  React.useEffect(() => {
    if (prev.current !== status && fill > 0) {
      setPulse(true);
      const t = setTimeout(() => setPulse(false), 400);
      prev.current = status;
      return () => clearTimeout(t);
    }
    prev.current = status;
  }, [status, fill]);
  return (
    <span className={`readbar ${pulse ? "just-updated" : ""}`} aria-label={status}>
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className={
            `notch ${i < fill ? "on" : ""} ${status === "sending" ? "shimmer" : ""}`
          }
        />
      ))}
    </span>
  );
}

function AvatarSmall({ name, url }: { name: string; url: string | null }) {
  const BASE_URL = import.meta.env.VITE_API_URL || "https://2-26-117-77.sslip.io";
  const colors = ["#5865f2", "#57f287", "#fee75c", "#ed4245", "#eb459e", "#faa61a", "#00b0f4"];
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = name.charCodeAt(i) + ((hash << 5) - hash);
  const bg = colors[Math.abs(hash) % colors.length];

  return url ? (
    <img src={url.startsWith("http") ? url : `${BASE_URL}${url}`}
      style={{ width: 40, height: 40, borderRadius: "50%", objectFit: "cover" }} alt={name} />
  ) : (
    <div style={{ width: 40, height: 40, borderRadius: "50%", background: bg, display: "flex", alignItems: "center", justifyContent: "center", color: "#fff", fontWeight: 700, fontSize: 16 }}>
      {name.charAt(0).toUpperCase()}
    </div>
  );
}

function PollCardMsg({ poll, pollId, chatId, isNeo, isMine, canModerate, currentUserId, onNeedLoad, onChanged }: {
  poll?: PollOut;
  pollId: number;
  chatId: number;
  isNeo: boolean;
  isMine: boolean;
  canModerate: boolean;
  currentUserId: number;
  onNeedLoad: (id: number) => void;
  onChanged: (p: PollOut) => void;
}) {
  const mono = isNeo ? { fontFamily: "var(--font-mono)" } : {};
  const [addOpen, setAddOpen] = useState(false);
  const [addText, setAddText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    if (!poll) onNeedLoad(pollId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pollId, !!poll]);

  // Карточка внутри пузыря — та же палитра на 4 комбинации, что у QuestCardMsg
  const darkOnLime = isNeo && isMine;
  const cardBg = isNeo ? (isMine ? "rgba(0,0,0,0.18)" : "transparent") : (isMine ? "rgba(255,255,255,0.16)" : "rgba(88,101,242,0.08)");
  const edge = darkOnLime ? "rgba(0,0,0,0.55)" : "var(--accent)";
  const titleColor = isNeo ? (isMine ? "#0a0a0a" : "var(--text-header)") : (isMine ? "#fff" : "var(--text-header)");
  const subColor = isNeo ? (isMine ? "rgba(0,0,0,0.65)" : "var(--text-muted)") : (isMine ? "rgba(255,255,255,0.75)" : "var(--text-muted)");
  const barBg = darkOnLime ? "rgba(0,0,0,0.15)" : (isMine && !isNeo ? "rgba(255,255,255,0.22)" : "var(--bg-tertiary)");
  const barFill = darkOnLime ? "rgba(0,0,0,0.55)" : (isMine && !isNeo ? "rgba(255,255,255,0.85)" : "var(--accent)");

  if (!poll || poll.chat_id !== chatId) {
    // Спуф `/poll N` руками или гонка — показываем как текст
    return <span>{`/poll ${pollId}`}</span>;
  }

  const total = Math.max(1, ...poll.options.map((o) => o.votes));
  const votedMine = (o: { voter_ids?: number[]; mine: boolean }) =>
    o.voter_ids ? o.voter_ids.includes(currentUserId) : o.mine;
  const act = async (fn: () => Promise<{ data: PollOut }>): Promise<boolean> => {
    if (busy) return false;
    setBusy(true);
    setErr("");
    try {
      const res = await fn();
      onChanged(res.data);
      return true;
    } catch (e: any) {
      setErr(e.response?.data?.detail || "Не получилось");
      return false;
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{
      padding: "10px 12px", background: cardBg,
      border: `1px solid ${edge}`, borderLeft: `3px solid ${edge}`,
      borderRadius: isNeo ? 0 : 8, margin: "4px 0", minWidth: 260, maxWidth: 400,
    }}>
      <div style={{ ...mono, fontWeight: 800, fontSize: 12, letterSpacing: "0.06em", color: darkOnLime ? "#0a0a0a" : "var(--accent)" }}>
        {ci("poll", 13)}ОПРОС{poll.closed ? " · ЗАВЕРШЁН" : poll.allow_multi ? " · НЕСКОЛЬКО ОТВЕТОВ" : ""}
      </div>
      <div style={{ ...mono, fontWeight: 700, fontSize: 14, color: titleColor, marginTop: 4 }}>{poll.question}</div>
      <div style={{ display: "flex", flexDirection: "column", gap: 5, marginTop: 8 }}>
        {poll.options.map((o) => {
          const mineOpt = votedMine(o);
          return (
            <div
              key={o.id}
              onClick={() => !poll.closed && act(() => pollsApi.vote(poll.id, o.id))}
              style={{ cursor: poll.closed ? "default" : "pointer", opacity: busy ? 0.7 : 1 }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", gap: 10, fontSize: 12.5 }}>
                <span style={{ ...mono, color: titleColor, fontWeight: mineOpt ? 800 : 500 }}>
                  {mineOpt ? ci("check-square", 13) : poll.closed ? null : ci("square", 13)}{o.text}
                  {o.author && <span style={{ color: subColor, fontSize: 10.5 }}> · от {o.author}</span>}
                </span>
                <span style={{ ...mono, color: subColor, whiteSpace: "nowrap" }}>{o.votes}</span>
              </div>
              <div style={{ height: 5, background: barBg, borderRadius: isNeo ? 0 : 3, marginTop: 2, overflow: "hidden" }}>
                <div style={{ height: "100%", width: `${(o.votes / total) * 100 || 0}%`, background: barFill, transition: "width 0.25s" }} />
              </div>
            </div>
          );
        })}
      </div>
      {!poll.closed && poll.allow_add && (
        addOpen ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const t = addText.trim();
              if (!t) return;
              act(() => pollsApi.addOption(poll.id, t)).then((ok) => {
                if (ok) { setAddText(""); setAddOpen(false); }
              });
            }}
            style={{ display: "flex", gap: 6, marginTop: 8 }}
          >
            <input
              autoFocus value={addText} onChange={(e) => setAddText(e.target.value)}
              placeholder="Свой вариант…" maxLength={100}
              style={{ ...mono, flex: 1, padding: "5px 8px", fontSize: 12.5, background: "var(--bg-input)", color: "var(--text-primary)", border: "1px solid var(--border)", borderRadius: isNeo ? 0 : 5 }}
            />
            <button type="submit" disabled={busy} style={{ ...mono, background: "var(--accent)", color: "var(--accent-text)", border: "none", borderRadius: isNeo ? 0 : 5, padding: "5px 10px", fontSize: 12, fontWeight: 700, cursor: "pointer" }}>OK</button>
          </form>
        ) : (
          <button
            onClick={() => setAddOpen(true)}
            style={{ ...mono, marginTop: 8, background: "transparent", color: darkOnLime ? "#0a0a0a" : "var(--accent)", border: `1px dashed ${edge}`, borderRadius: isNeo ? 0 : 5, padding: "4px 10px", fontSize: 12, cursor: "pointer" }}
          >{ci("plus", 12)}Свой вариант</button>
        )
      )}
      <div style={{ ...mono, display: "flex", justifyContent: "space-between", gap: 10, fontSize: 11, color: subColor, marginTop: 8 }}>
        <span>Проголосовало: {poll.total_voters}</span>
        {!poll.closed && (poll.created_by === currentUserId || canModerate) && (
          <button onClick={() => act(() => pollsApi.close(poll.id))} style={{ ...mono, background: "none", border: "none", color: subColor, cursor: "pointer", fontSize: 11, textDecoration: "underline" }}>
            завершить
          </button>
        )}
      </div>
      {err && <div style={{ ...mono, color: "#ff6a5e", fontSize: 11, marginTop: 4 }}>{err}</div>}
    </div>
  );
}

export function PollComposeModal({ isNeo, onClose, onCreate }: {
  isNeo: boolean;
  onClose: () => void;
  onCreate: (data: { question: string; options: string[]; allow_multi: boolean; allow_add: boolean }) => Promise<void>;
}) {
  const mono = isNeo ? { fontFamily: "var(--font-mono)" } : {};
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState<string[]>(["", ""]);
  const [allowMulti, setAllowMulti] = useState(false);
  const [allowAdd, setAllowAdd] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const inputStyle: React.CSSProperties = {
    ...mono, width: "100%", padding: "8px 10px", fontSize: 13,
    background: "var(--bg-input)", color: "var(--text-primary)",
    border: "1px solid var(--border)", borderRadius: isNeo ? 0 : 6, boxSizing: "border-box",
  };

  const submit = async () => {
    if (busy) return;
    setBusy(true);
    setErr("");
    try {
      await onCreate({
        question: question.trim(),
        options: options.map((o) => o.trim()).filter(Boolean),
        allow_multi: allowMulti,
        allow_add: allowAdd,
      });
    } catch (e: any) {
      setErr(e.response?.data?.detail || "Не получилось создать опрос");
      setBusy(false);
    }
  };

  return (
    <div style={s.imageOverlay} onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: "var(--bg-primary)", border: "1px solid var(--border)", borderRadius: isNeo ? 0 : 10, padding: 18, width: 380, maxWidth: "92vw", display: "flex", flexDirection: "column", gap: 10 }}>
        <div style={{ ...mono, fontWeight: 800, fontSize: 14, color: "var(--text-header)" }}>{ci("poll", 15)}Новый опрос</div>
        <input autoFocus placeholder="Вопрос" value={question} maxLength={300}
               onChange={(e) => setQuestion(e.target.value)} style={inputStyle} />
        {options.map((o, i) => (
          <div key={i} style={{ display: "flex", gap: 6 }}>
            <input
              placeholder={`Вариант ${i + 1}`} value={o} maxLength={100}
              onChange={(e) => setOptions((prev) => prev.map((x, j) => (j === i ? e.target.value : x)))}
              style={{ ...inputStyle, flex: 1 }}
            />
            {options.length > 2 && (
              <button onClick={() => setOptions((prev) => prev.filter((_, j) => j !== i))}
                      style={{ background: "none", border: "none", color: "var(--text-muted)", cursor: "pointer", fontSize: 14 }}>✕</button>
            )}
          </div>
        ))}
        {options.length < 12 && (
          <button onClick={() => setOptions((prev) => [...prev, ""])}
                  style={{ ...mono, alignSelf: "flex-start", background: "transparent", color: "var(--accent)", border: "1px dashed var(--accent)", borderRadius: isNeo ? 0 : 5, padding: "4px 10px", fontSize: 12, cursor: "pointer" }}>
            + вариант
          </button>
        )}
        <label style={{ ...mono, display: "flex", alignItems: "center", gap: 7, fontSize: 12.5, color: "var(--text-secondary)", cursor: "pointer" }}>
          <input type="checkbox" checked={allowMulti} onChange={(e) => setAllowMulti(e.target.checked)} style={{ accentColor: "var(--accent)" }} />
          Можно выбрать несколько
        </label>
        <label style={{ ...mono, display: "flex", alignItems: "center", gap: 7, fontSize: 12.5, color: "var(--text-secondary)", cursor: "pointer" }}>
          <input type="checkbox" checked={allowAdd} onChange={(e) => setAllowAdd(e.target.checked)} style={{ accentColor: "var(--accent)" }} />
          Участники могут дописывать свои варианты
        </label>
        {err && <div style={{ ...mono, color: "#ff6a5e", fontSize: 12 }}>{err}</div>}
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <button onClick={onClose} style={{ ...mono, background: "var(--bg-tertiary)", color: "var(--text-primary)", border: "1px solid var(--border)", borderRadius: isNeo ? 0 : 6, padding: "8px 14px", fontSize: 12.5, cursor: "pointer" }}>Отмена</button>
          <button onClick={submit} disabled={busy} style={{ ...mono, background: "var(--accent)", color: "var(--accent-text)", border: "none", borderRadius: isNeo ? 0 : 6, padding: "8px 16px", fontSize: 12.5, fontWeight: 800, cursor: "pointer", opacity: busy ? 0.6 : 1 }}>
            Создать
          </button>
        </div>
      </div>
    </div>
  );
}

const s: Record<string, React.CSSProperties> = {
  root: { flex: 1, display: "flex", flexDirection: "column", background: "var(--bg-primary)", height: "100%", position: "relative" },
  header: { display: "flex", alignItems: "center", justifyContent: "space-between", padding: "12px 16px", borderBottom: "1px solid var(--border)", background: "var(--bg-primary)", height: 49, boxSizing: "border-box" as const, flexShrink: 0 },
  headerLeft: { display: "flex", alignItems: "center", gap: 8 },
  chatIcon: { color: "var(--text-muted)", fontWeight: 700, fontSize: 18 },
  chatTitle: { color: "var(--text-header)", fontWeight: 600, fontSize: 16 },
  memberCount: { color: "var(--text-muted)", fontSize: 13, marginLeft: 8 },
  chatStatus: { color: "var(--text-muted)", fontSize: 13, marginLeft: 8, fontStyle: "italic" as const },
  lastSeen: { color: "var(--text-muted)", fontSize: 11, marginLeft: 8 },
  headerBtn: { background: "none", color: "var(--text-secondary)", padding: "4px 8px", borderRadius: 4, display: "inline-flex", alignItems: "center" },
  searchBar: { display: "flex", gap: 8, padding: "8px 16px", borderBottom: "1px solid var(--border)", background: "var(--bg-secondary)" },
  searchInput: { flex: 1, background: "var(--bg-input)", borderRadius: 6, padding: "8px 12px", fontSize: 13, color: "var(--text-primary)" },
  searchClose: { background: "none", color: "var(--text-muted)", fontSize: 16, padding: "4px 8px" },
  searchLabel: { color: "var(--text-muted)", fontSize: 12, textAlign: "center", padding: 8 },
  messages: { flex: 1, overflowY: "auto", padding: "16px 16px 8px" },
  loadingText: { color: "var(--text-muted)", textAlign: "center" },
  dateSep: { display: "flex", alignItems: "center", gap: 8, margin: "16px 0 8px" },
  dateLine: { flex: 1, border: "none", borderTop: "1px solid var(--border)" },
  dateLabel: { color: "var(--text-muted)", fontSize: 11, fontWeight: 600, whiteSpace: "nowrap" },
  msgRow: { display: "flex", gap: 12, alignItems: "flex-start", position: "relative" as const },
  avatarSmall: { flexShrink: 0 },
  msgContent: { flex: 1, minWidth: 0 },
  msgMeta: { display: "flex", alignItems: "baseline", gap: 8, marginBottom: 2 },
  msgAuthor: { fontWeight: 600, fontSize: 14 },
  msgTime: { color: "var(--text-muted)", fontSize: 11 },
  editedTag: { color: "var(--text-muted)", fontSize: 10, fontStyle: "italic" },
  readCheck: { fontSize: 11, marginLeft: 4 },
  ctxReactions: { display: "flex", flexWrap: "wrap" as const, gap: 2, padding: "4px 8px", borderTop: "1px solid var(--border)" },
  ctxReactionBtn: { background: "none", fontSize: 18, padding: 3, borderRadius: 4, cursor: "pointer" },
  msgText: { color: "var(--text-primary)", lineHeight: 1.5, wordBreak: "break-word" as const, whiteSpace: "pre-wrap" as const, margin: 0 },
  msgImage: { maxWidth: 360, maxHeight: 280, borderRadius: 4, marginTop: 4, display: "block" },
  imageOverlay: { position: "fixed" as const, inset: 0, background: "rgba(0,0,0,0.85)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 300, cursor: "default" },
  imagePreview: { maxWidth: "90%", maxHeight: "90%", borderRadius: 8, objectFit: "contain" as const },
  forwardModal: { background: "var(--bg-primary)", borderRadius: 8, padding: 20, width: 320, maxHeight: "60%", overflowY: "auto" as const, cursor: "default" },
  forwardChatItem: { padding: "10px 12px", borderRadius: 4, cursor: "pointer", color: "var(--text-primary)", fontSize: 14, background: "var(--bg-secondary)", marginBottom: 4 },
  fileLink: { color: "var(--text-link)", display: "inline-flex", alignItems: "center", gap: 4, marginTop: 4 },
  replyPreview: { background: "var(--bg-secondary)", borderLeft: "3px solid var(--accent)", padding: "4px 8px", borderRadius: 4, marginBottom: 4, fontSize: 12 },
  replyAuthor: { color: "var(--accent)", fontWeight: 600, marginRight: 6 },
  replyText: { color: "var(--text-muted)" },
  replyBtn: { background: "none", color: "var(--text-muted)", fontSize: 14, padding: "2px 6px", opacity: 0.5, position: "absolute" as const, right: 24, top: 0 },
  reactionBtn: { background: "none", color: "var(--text-muted)", fontSize: 14, padding: "2px 6px", opacity: 0.5, position: "absolute" as const, right: 0, top: 0 },
  reactionPicker: { position: "absolute" as const, right: 0, top: -36, background: "var(--bg-tertiary)", borderRadius: 8, padding: 4, display: "flex", gap: 2, zIndex: 50, boxShadow: "0 4px 12px rgba(0,0,0,0.4)" },
  reactionEmoji: { background: "none", fontSize: 20, padding: 4, borderRadius: 4, cursor: "pointer" },
  reactionsRow: { display: "flex", gap: 4, marginTop: 4, flexWrap: "wrap" as const },
  reactionBadge: { background: "var(--bg-tertiary)", borderRadius: 10, padding: "2px 8px", fontSize: 13 },
  replyBar: { display: "flex", alignItems: "center", justifyContent: "space-between", padding: "6px 16px", background: "var(--bg-secondary)", borderTop: "1px solid var(--border)", fontSize: 13, color: "var(--text-secondary)" },
  replyBarClose: { background: "none", color: "var(--text-muted)", fontSize: 16, padding: "2px 8px" },
  typingBar: { padding: "4px 16px", fontSize: 12, color: "var(--text-muted)", fontStyle: "italic" },
  ctxMenu: { position: "fixed" as const, background: "var(--bg-tertiary)", borderRadius: 6, padding: 4, boxShadow: "0 4px 16px rgba(0,0,0,0.4)", zIndex: 200, width: 252 },
  ctxItem: { display: "block", width: "100%", background: "none", color: "var(--text-primary)", padding: "8px 12px", fontSize: 13, textAlign: "left" as const, borderRadius: 4 },
  editInput: { width: "100%", background: "var(--bg-input)", borderRadius: 4, padding: "6px 10px", fontSize: 13, color: "var(--text-primary)", outline: "none", whiteSpace: "pre-wrap" as const, wordBreak: "break-word" as const, minHeight: 32, maxHeight: 200, overflowY: "auto" as const, cursor: "text", userSelect: "text" as const },
  editSaveBtn: { background: "var(--accent)", color: "var(--accent-text)", borderRadius: 4, padding: "4px 10px", fontSize: 14 },
  editCancelBtn: { background: "var(--bg-tertiary)", color: "var(--text-muted)", borderRadius: 4, padding: "4px 10px", fontSize: 14 },
  dropOverlay: { position: "absolute" as const, inset: 0, background: "rgba(88,101,242,0.15)", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--accent)", fontSize: 18, fontWeight: 700, zIndex: 50, pointerEvents: "none" as const },
  formatBar: { display: "flex", gap: 4, padding: "4px 16px", background: "var(--bg-primary)", borderTop: "1px solid var(--border)" },
  formatBtn: { background: "none", color: "var(--text-muted)", padding: "4px 10px", borderRadius: 4, fontSize: 13, cursor: "pointer", border: "1px solid transparent" },
  inputBar: { display: "flex", alignItems: "center", gap: 8, padding: "8px 16px 12px", background: "var(--bg-primary)" },
  attachBtn: { background: "var(--bg-input)", color: "var(--text-secondary)", width: 36, height: 36, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 },
  emojiBtn: { background: "none", color: "var(--text-secondary)", padding: "4px", flexShrink: 0, display: "flex", alignItems: "center" },
  textInput: { flex: 1, background: "var(--bg-input)", borderRadius: 8, padding: "10px 14px", fontSize: 14, color: "var(--text-primary)", resize: "none" as const, fontFamily: "inherit", lineHeight: 1.4, maxHeight: 120, minHeight: 38 },
  sendBtn: { background: "var(--accent)", color: "var(--accent-text)", width: 36, height: 36, borderRadius: "50%", fontSize: 16, flexShrink: 0, opacity: 1, transition: "opacity 0.15s", display: "flex", alignItems: "center", justifyContent: "center" },
};
