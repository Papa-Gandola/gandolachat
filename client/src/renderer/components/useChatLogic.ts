import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChatOut, MessageOut, UserOut, chatApi, dotaApi, pollsApi, pinsApi, PollOut, PinOut } from "../services/api";
import { wsService } from "../services/ws";
import { showChatNotification } from "../services/notify";
import { playMessageSound } from "../services/sounds";
import { filePreview, markerPreview } from "../services/markers";
import { getNotifyPrefs } from "../services/prefs";
import type { MentionItem } from "./MentionPopup";

// Вся логика переписки без разметки: сообщения и очередь отправки, WS
// (новые/правки/удаления/реакции/прочитанность/опросы/закрепы/созыв),
// подгрузка истории и скролл, отметка прочитанного по видимости,
// форматирование contenteditable ↔ markdown, вложения пачкой, поиск,
// уведомления. Вынесено из ChatArea.tsx ОДИН В ОДИН (15.12) ради нового
// интерфейса: классический ChatArea и v2/V2ChatArea рисуют одно и то же
// состояние по-разному. Поведение классики не менялось.
export interface ChatLogicProps {
  chat: ChatOut;
  currentUser: UserOut;
  pendingOpenSearch?: boolean;
  pendingAddMember?: boolean;
  onPendingHandled?: () => void;
}

export function useChatLogic({ chat, currentUser, pendingOpenSearch, pendingAddMember, onPendingHandled }: ChatLogicProps) {
  const [messages, setMessages] = useState<MessageOut[]>([]);
  const [pendingMsgs, setPendingMsgs] = useState<MessageOut[]>([]);
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(false);
  const [typingUsers, setTypingUsers] = useState<Map<number, string>>(new Map());
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<MessageOut[] | null>(null);
  const [editingMsg, setEditingMsg] = useState<MessageOut | null>(null);
  const [replyTo, setReplyToState] = useState<MessageOut | null>(null);
  const setReplyTo = (msg: MessageOut | null) => {
    setReplyToState(msg);
    if (msg) setTimeout(() => textInputRef.current?.focus(), 0);
  };
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; flipX: boolean; flipY: boolean; msg: MessageOut } | null>(null);
  const [showSearch, setShowSearch] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const dragCounterRef = useRef(0);
  const [showEmoji, setShowEmoji] = useState(false);
  const [showReminderModal, setShowReminderModal] = useState(false);
  const [showPollModal, setShowPollModal] = useState(false);
  // Оверлей записи кружка (components/CircleRecorder)
  const [showCircle, setShowCircle] = useState(false);
  const [polls, setPolls] = useState<Record<number, PollOut>>({});
  const [pins, setPins] = useState<PinOut[]>([]);
  const [showPinsList, setShowPinsList] = useState(false);
  const [previewImage, setPreviewImage] = useState<string | null>(null);
  const [imgCtxMenu, setImgCtxMenu] = useState<{ x: number; y: number; flipX: boolean; flipY: boolean; url: string; filename: string } | null>(null);
  const [onlineUserIds, setOnlineUserIds] = useState<Set<number>>(new Set());
  const [reactions, setReactions] = useState<Map<number, Array<{ emoji: string; userId: number }>>>(new Map());
  const [showReactionPicker, setShowReactionPicker] = useState<number | null>(null);
  const [forwardMsg, setForwardMsg] = useState<MessageOut | null>(null);
  const [readBy, setReadBy] = useState<Map<number, number>>(new Map()); // userId -> lastReadMsgId
  // /dota_call cards: message_id -> list of players who pressed "Играть".
  const [dotaReady, setDotaReady] = useState<Record<number, Array<{ user_id: number; username: string }>>>({});
  const [chatMuted, setChatMuted] = useState(() => {
    const muted = JSON.parse(localStorage.getItem("mutedChats") || "[]");
    return muted.includes(chat.id);
  });
  const [showFormatBar, setShowFormatBar] = useState(() => localStorage.getItem("showFormatBar") !== "false");
  const [sendFlash, setSendFlash] = useState(false);
  const [highlightMsgId, setHighlightMsgId] = useState<number | null>(null);
  const [pendingAttachments, setPendingAttachments] = useState<Array<{ file: File; caption: string; preview: string | null; video?: boolean }>>([]);
  const [uploadingPack, setUploadingPack] = useState(false);
  const [otherLastSeenAt, setOtherLastSeenAt] = useState<string | null | undefined>(undefined);
  const [, setTimeTick] = useState(0);

  // External request: GroupInfoPage asked us to open the search bar
  useEffect(() => {
    if (pendingOpenSearch) {
      setShowSearch(true);
      onPendingHandled?.();
    }
  }, [pendingOpenSearch]);
  // External request: GroupInfoPage asked us to show "add member" UI.
  // MemberList already has that flow; we just emit a custom event for it to pick up.
  useEffect(() => {
    if (pendingAddMember) {
      window.dispatchEvent(new CustomEvent("focus-add-member", { detail: { chatId: chat.id } }));
      onPendingHandled?.();
    }
  }, [pendingAddMember]);
  const [atBottom, setAtBottom] = useState(true);
  const [pendingSeenId, setPendingSeenId] = useState<number>(0); // highest msg id actually seen in viewport
  const unreadSinceScrollRef = useRef<number>(0);
  const [unreadSinceScroll, setUnreadSinceScroll] = useState(0);
  const bottomRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const textInputRef = useRef<HTMLDivElement>(null);
  const editInputRef = useRef<HTMLDivElement>(null);

  // ── Упоминания: `@` + префикс в поле ввода → подсказка участников ──
  // (пакет дизайнера 15.12; 3.1.3). Запрос считается от каретки назад до
  // «@», вставка заменяет этот кусок на «@Ник » через execCommand (обе
  // переписки — contenteditable, undo и форматирование не ломаются).
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [mentionIndex, setMentionIndex] = useState(0);
  const mentionsMe = (m: { mentions?: number[]; sender_id?: number }) =>
    !!m && Array.isArray(m.mentions) && m.mentions.includes(currentUser.id) && m.sender_id !== currentUser.id;
  const mentionNames = chat.members.map((m) => m.username);
  const mentionItems: MentionItem[] = mentionQuery == null ? [] : (() => {
    const q = mentionQuery.toLowerCase();
    const people = chat.members
      .filter((m) => m.id !== currentUser.id && (!q || m.username.toLowerCase().includes(q)))
      .slice(0, 6)
      .map((m) => ({ id: m.id, name: m.username, user: m } as MentionItem));
    const all: MentionItem[] = chat.is_group && (!q || "все".startsWith(q) || "all".startsWith(q)) ? [{ id: "all", name: "все" }] : [];
    return [...people, ...all];
  })();

  // Найти «@префикс» перед кареткой внутри поля ввода
  function mentionRangeAtCaret(): { node: Text; start: number; end: number; query: string } | null {
    const el = textInputRef.current;
    const sel = window.getSelection();
    if (!el || !sel || sel.rangeCount === 0 || !sel.isCollapsed) return null;
    const r = sel.getRangeAt(0);
    const node = r.startContainer;
    if (node.nodeType !== Node.TEXT_NODE || !el.contains(node)) return null;
    const before = (node.textContent || "").slice(0, r.startOffset);
    const m = /(^|[\s(])@([^\s@]{0,30})$/u.exec(before);
    if (!m) return null;
    const start = r.startOffset - m[2].length - 1;
    return { node: node as Text, start, end: r.startOffset, query: m[2] };
  }
  function updateMention() {
    const hit = mentionRangeAtCaret();
    const next = hit ? hit.query : null;
    setMentionQuery((prev) => (prev === next ? prev : next));
    if (hit) setMentionIndex(0);
  }
  function insertMention(item: MentionItem) {
    const hit = mentionRangeAtCaret();
    const el = textInputRef.current;
    if (!el) return;
    const sel = window.getSelection();
    if (hit && sel) {
      const range = document.createRange();
      range.setStart(hit.node, hit.start);
      range.setEnd(hit.node, hit.end);
      sel.removeAllRanges();
      sel.addRange(range);
    }
    document.execCommand("insertText", false, `@${item.name} `);
    setText(el.innerText.trim());
    setMentionQuery(null);
  }
  // Клавиши подсказки; true = событие съедено (вызывать первым в onKeyDown)
  function handleMentionKey(e: React.KeyboardEvent): boolean {
    if (mentionQuery == null || mentionItems.length === 0) return false;
    if (e.key === "ArrowDown") { e.preventDefault(); setMentionIndex((i) => (i + 1) % mentionItems.length); return true; }
    if (e.key === "ArrowUp") { e.preventDefault(); setMentionIndex((i) => (i - 1 + mentionItems.length) % mentionItems.length); return true; }
    if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); insertMention(mentionItems[Math.min(mentionIndex, mentionItems.length - 1)]); return true; }
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setMentionQuery(null); return true; }
    return false;
  }
  const typingTimerRef = useRef<ReturnType<typeof setTimeout>>();
  const atBottomRef = useRef(true);

  useEffect(() => {
    setMessages([]);
    setReplyTo(null);
    setEditingMsg(null);
    setSearchResults(null);
    setShowSearch(false);
    setTypingUsers(new Map());
    setChatMuted(JSON.parse(localStorage.getItem("mutedChats") || "[]").includes(chat.id));
    setReadBy(new Map());
    chatApi.getReadStatus(chat.id).then((res) => {
      const m = new Map<number, number>();
      res.data.forEach((r) => m.set(r.user_id, r.last_read_message_id));
      setReadBy(m);
    }).catch(() => {});
    loadMessages();
    return () => {
      if (typingTimerRef.current) {
        clearTimeout(typingTimerRef.current);
        typingTimerRef.current = undefined;
      }
    };
  }, [chat.id]);

  useEffect(() => {
    const handler = (data: any) => {
      if (data.chat_id !== chat.id) return;
      setMessages((prev) => prev.some((m) => m.id === data.id) ? prev : [...prev, data as MessageOut]);
      // If it's our own echoed message, drop the matching pending placeholder.
      // Match strictly by _temp_id so two identical messages sent in quick succession
      // don't share the same pending entry.
      if (data.sender_id === currentUser.id) {
        const tempId = data._temp_id;
        setPendingMsgs((prev) => {
          if (tempId != null) {
            const idx = prev.findIndex((p) => p.id === tempId);
            if (idx < 0) return prev;
            const next = [...prev];
            next.splice(idx, 1);
            return next;
          }
          // Fallback for any old client / server combination: content match (single one only)
          const idx = prev.findIndex((p) => p.content === data.content);
          if (idx < 0) return prev;
          const next = [...prev];
          next.splice(idx, 1);
          return next;
        });
      }
      const isMine = data.sender_id === currentUser.id;
      const atBottomNow = atBottomRef.current;
      if (!isMine) {
        const isMuted = JSON.parse(localStorage.getItem("mutedChats") || "[]").includes(chat.id);
        // Упоминания (`@ник`, `@все`, ответ мне) пробивают мьют чата
        const mentioned = Array.isArray(data.mentions) && data.mentions.includes(currentUser.id);
        if (!isMuted || mentioned) {
          // Настройки → Уведомления (3.1.1): звук и системные уведомления
          // можно выключить порознь; по умолчанию оба включены, как раньше
          const prefs = getNotifyPrefs();
          if (prefs.sound) playMessageSound();
          // Служебные маркеры (карточки компендиума и т.п.) — человеческим текстом
          const body = data.content ? (markerPreview(data.content) ?? data.content) : filePreview(data.file_name);
          showNotification(mentioned ? `@ ${data.sender_username}` : data.sender_username, body);
        }
        // Only auto-mark-read if the new message is going to be visible (we're at the bottom
        // and the window has focus). Otherwise leave it unread — IntersectionObserver will
        // mark it once it actually scrolls into view.
        if (atBottomNow && document.hasFocus()) {
          wsService.send({ type: "mark_read", chat_id: chat.id, message_id: data.id });
        } else {
          unreadSinceScrollRef.current += 1;
          setUnreadSinceScroll(unreadSinceScrollRef.current);
        }
      } else {
        // My own message: always mark as read (server knows this but keeps things consistent)
        wsService.send({ type: "mark_read", chat_id: chat.id, message_id: data.id });
      }
      // Auto-scroll only if we were already at the bottom (or the new message is ours)
      if (isMine || atBottomNow) {
        setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: "smooth" }), 50);
      }
    };

    const reconnectHandler = () => {
      // On WS (re)connect, flush the pending queue — server has never seen them.
      setPendingMsgs((prev) => {
        prev.forEach((p) => {
          wsService.send({
            type: "message",
            chat_id: chat.id,
            content: p.content,
            reply_to_id: p.reply_to_id || null,
            _temp_id: p.id,
          });
        });
        return prev;
      });
    };

    const typingHandler = (data: any) => {
      if (data.chat_id !== chat.id || data.user_id === currentUser.id) return;
      const member = chat.members.find((m) => m.id === data.user_id);
      setTypingUsers((prev) => {
        const next = new Map(prev);
        next.set(data.user_id, member?.username || "Someone");
        return next;
      });
      setTimeout(() => {
        setTypingUsers((prev) => {
          const next = new Map(prev);
          next.delete(data.user_id);
          return next;
        });
      }, 3000);
    };

    const editHandler = (data: any) => {
      if (data.chat_id !== chat.id) return;
      setMessages((prev) =>
        prev.map((m) => m.id === data.message_id ? { ...m, content: data.content, is_edited: true, ...(Array.isArray(data.mentions) ? { mentions: data.mentions } : {}) } : m)
      );
    };

    const deleteHandler = (data: any) => {
      if (data.chat_id !== chat.id) return;
      setMessages((prev) => {
        const filtered = prev.filter((m) => m.id !== data.message_id);
        if (prev.length > 0 && prev[prev.length - 1].id === data.message_id) {
          window.dispatchEvent(new CustomEvent("chat-last-message-changed", {
            detail: { chatId: chat.id, message: filtered[filtered.length - 1] ?? null },
          }));
        }
        return filtered;
      });
    };

    const reactionHandler = (data: any) => {
      if (data.chat_id !== chat.id) return;
      setReactions((prev) => {
        const next = new Map(prev);
        const list = next.get(data.message_id) || [];
        next.set(data.message_id, [...list, { emoji: data.emoji, userId: data.user_id }]);
        return next;
      });
    };

    const reactionRemovedHandler = (data: any) => {
      if (data.chat_id !== chat.id) return;
      setReactions((prev) => {
        const next = new Map(prev);
        const list = next.get(data.message_id) || [];
        const idx = list.findIndex((r) => r.userId === data.user_id && r.emoji === data.emoji);
        if (idx >= 0) {
          const newList = [...list];
          newList.splice(idx, 1);
          next.set(data.message_id, newList);
        }
        return next;
      });
    };

    const readHandler = (data: any) => {
      if (data.chat_id !== chat.id) return;
      setReadBy((prev) => new Map(prev).set(data.user_id, data.last_read_message_id));
    };

    // Live ready-list for /dota_call cards (keyed by the card's message id).
    const dotaReadyHandler = (data: any) => {
      if (data.chat_id !== chat.id || !data.message_id) return;
      setDotaReady((prev) => ({ ...prev, [data.message_id]: data.ready || [] }));
    };

    wsService.on("dota_ready_update", dotaReadyHandler);
    wsService.on("message", handler);
    // Опросы: живые обновления. mine в бродкасте всегда false — мержим со
    // своим прежним состоянием (свои действия приходят HTTP-ответом).
    const onPollUpdated = (m: any) => {
      const p: PollOut | undefined = m?.poll;
      if (!p || p.chat_id !== chat.id) return;
      // mine считаем при рендере из voter_ids — бродкаст авторитетен
      setPolls((prev) => ({ ...prev, [p.id]: p }));
    };
    const onChatPins = (m: any) => {
      if (m?.chat_id === chat.id && Array.isArray(m?.pins)) setPins(m.pins);
    };
    wsService.on("poll_updated", onPollUpdated);
    wsService.on("chat_pins", onChatPins);
    wsService.on("typing", typingHandler);
    wsService.on("message_edited", editHandler);
    wsService.on("message_deleted", deleteHandler);
    wsService.on("reaction", reactionHandler);
    wsService.on("reaction_removed", reactionRemovedHandler);
    wsService.on("message_read", readHandler);
    wsService.on("_ws_open", reconnectHandler);
    return () => {
      wsService.off("dota_ready_update", dotaReadyHandler);
      wsService.off("message", handler);
      wsService.off("poll_updated", onPollUpdated);
      wsService.off("chat_pins", onChatPins);
      wsService.off("typing", typingHandler);
      wsService.off("message_edited", editHandler);
      wsService.off("message_deleted", deleteHandler);
      wsService.off("reaction", reactionHandler);
      wsService.off("reaction_removed", reactionRemovedHandler);
      wsService.off("message_read", readHandler);
      wsService.off("_ws_open", reconnectHandler);
    };
  }, [chat.id, currentUser.id]);

  // Close context menu on click anywhere
  useEffect(() => {
    const close = () => setContextMenu(null);
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, []);

  // Track online users + capture last_seen on offline
  useEffect(() => {
    chatApi.getOnlineUsers().then((res) => setOnlineUserIds(new Set(res.data.online_user_ids))).catch(() => {});
    const onOnline = (d: any) => setOnlineUserIds((prev) => new Set([...prev, d.user_id]));
    const onOffline = (d: any) => {
      setOnlineUserIds((prev) => { const n = new Set(prev); n.delete(d.user_id); return n; });
      if (!chat.is_group && d.last_seen) {
        const other = chat.members.find((m) => m.id !== currentUser.id);
        if (other && d.user_id === other.id) setOtherLastSeenAt(d.last_seen);
      }
    };
    wsService.on("user_online", onOnline);
    wsService.on("user_offline", onOffline);
    return () => { wsService.off("user_online", onOnline); wsService.off("user_offline", onOffline); };
  }, [chat.id]);

  // Re-render every minute so relative "X min ago" timestamps stay current
  useEffect(() => {
    const id = setInterval(() => setTimeTick((t) => t + 1), 60_000);
    return () => clearInterval(id);
  }, []);

  // Blur + clear selection from text input when files are first queued
  useEffect(() => {
    if (pendingAttachments.length === 0) return;
    textInputRef.current?.blur();
    window.getSelection()?.removeAllRanges();
  }, [pendingAttachments.length > 0]); // eslint-disable-line react-hooks/exhaustive-deps

  // Global Enter → send attachments when files are queued (works regardless of focus)
  useEffect(() => {
    if (pendingAttachments.length === 0) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key !== "Enter" || e.ctrlKey || e.shiftKey) return;
      if ((e.target as HTMLElement).tagName === "INPUT") return; // let caption inputs handle their own Enter
      e.preventDefault();
      sendAttachmentPack();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [pendingAttachments, uploadingPack]); // re-bind on every change so closure has fresh state

  // ESC closes image preview (capture phase, before global ESC handler)
  useEffect(() => {
    if (!previewImage) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setPreviewImage(null);
      }
    };
    window.addEventListener("keydown", handler, true);
    return () => window.removeEventListener("keydown", handler, true);
  }, [previewImage]);


  const [hasMore, setHasMore] = useState(true);
  const messagesRef = useRef<HTMLDivElement>(null);
  const seenIdRef = useRef<number>(0);
  const prevScrollHeightRef = useRef<number>(0);
  const didLoadOlderRef = useRef(false);
  const didInitialLoadRef = useRef(false);

  // Mark messages as read only when they actually become visible in the viewport.
  useEffect(() => {
    const root = messagesRef.current;
    if (!root) return;
    const obs = new IntersectionObserver((entries) => {
      let maxSeen = seenIdRef.current;
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const idStr = (entry.target as HTMLElement).dataset.msgId;
        if (!idStr) continue;
        const id = Number(idStr);
        if (id > maxSeen && id > 0) maxSeen = id;
      }
      if (maxSeen > seenIdRef.current && document.hasFocus()) {
        seenIdRef.current = maxSeen;
        wsService.send({ type: "mark_read", chat_id: chat.id, message_id: maxSeen });
      }
    }, { root, threshold: 0.6 });
    // Observe every rendered message row
    root.querySelectorAll("[data-msg-id]").forEach((el) => obs.observe(el));
    return () => obs.disconnect();
  }, [chat.id, messages.length, pendingMsgs.length]);

  // When the user focuses the window and we're at the bottom, flush-mark the last visible message.
  useEffect(() => {
    const onFocus = () => {
      if (!atBottomRef.current) return;
      const last = messages[messages.length - 1];
      if (last && last.id > seenIdRef.current) {
        seenIdRef.current = last.id;
        wsService.send({ type: "mark_read", chat_id: chat.id, message_id: last.id });
        unreadSinceScrollRef.current = 0;
        setUnreadSinceScroll(0);
      }
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [chat.id, messages]);

  async function loadMessages() {
    setLoading(true);
    setHasMore(true);
    try {
      const res = await chatApi.getMessages(chat.id);
      setMessages(res.data);
      setHasMore(res.data.length >= 50);
      // Load reactions from API response
      const rMap = new Map<number, Array<{ emoji: string; userId: number }>>();
      res.data.forEach((m: any) => {
        if (m.reactions?.length) {
          rMap.set(m.id, m.reactions.map((r: any) => ({ emoji: r.emoji, userId: r.user_id })));
        }
      });
      setReactions(rMap);
      didInitialLoadRef.current = true;
    } finally {
      setLoading(false);
    }
  }

  useLayoutEffect(() => {
    if (didInitialLoadRef.current) {
      didInitialLoadRef.current = false;
      const el = messagesRef.current;
      if (el) el.scrollTop = el.scrollHeight;
      atBottomRef.current = true;
      setAtBottom(true);
      return;
    }
    if (!didLoadOlderRef.current) return;
    didLoadOlderRef.current = false;
    const el = messagesRef.current;
    if (!el) return;
    el.scrollTop = el.scrollTop + (el.scrollHeight - prevScrollHeightRef.current);
  }, [messages]);

  async function loadOlderMessages() {
    if (!hasMore || loading || messages.length === 0) return;
    const oldest = messages[0];
    const el = messagesRef.current;
    if (el) prevScrollHeightRef.current = el.scrollHeight;
    didLoadOlderRef.current = true;
    setLoading(true);
    try {
      const res = await chatApi.getMessages(chat.id, 50, oldest.id);
      if (res.data.length < 50) setHasMore(false);
      if (res.data.length > 0) setMessages((prev) => [...res.data, ...prev]);
    } finally {
      setLoading(false);
    }
  }

  function handleMessagesScroll(e: React.UIEvent<HTMLDivElement>) {
    const el = e.currentTarget;
    if (el.scrollTop === 0 && hasMore) {
      loadOlderMessages();
    }
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const isAtBottom = distanceFromBottom < 80;
    atBottomRef.current = isAtBottom;
    setAtBottom(isAtBottom);
    if (isAtBottom && unreadSinceScrollRef.current > 0) {
      unreadSinceScrollRef.current = 0;
      setUnreadSinceScroll(0);
    }
  }

  function jumpToBottom() {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
    unreadSinceScrollRef.current = 0;
    setUnreadSinceScroll(0);
  }

  function htmlToMarkdown(el: HTMLElement): string {
    type Sty = { bold: boolean; italic: boolean; underline: boolean; strike: boolean; spoiler: boolean };
    const none: Sty = { bold: false, italic: false, underline: false, strike: false, spoiler: false };
    const leaves: { text: string; sty: Sty }[] = [];

    function collect(node: Node, sty: Sty) {
      if (node.nodeType === Node.TEXT_NODE) {
        const t = node.textContent || "";
        if (t) leaves.push({ text: t, sty: { ...sty } });
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      const elem = node as HTMLElement;
      const tag = elem.tagName.toLowerCase();
      // Trailing <br> (no nextSibling) is a Chromium layout artifact — skip it
      if (tag === "br") { if (node.nextSibling) leaves.push({ text: "\n", sty: { ...none } }); return; }
      if ((tag === "div" || tag === "p") && leaves.length > 0) leaves.push({ text: "\n", sty: { ...none } });
      const ns: Sty = { ...sty };
      if (tag === "b" || tag === "strong") ns.bold = true;
      if (tag === "i" || tag === "em") ns.italic = true;
      if (tag === "u") ns.underline = true;
      if (tag === "s" || tag === "strike" || tag === "del") ns.strike = true;
      if (elem.dataset.format === "spoiler") ns.spoiler = true;
      elem.childNodes.forEach(c => collect(c, ns));
    }
    collect(el, { ...none });

    const groups: { text: string; sty: Sty }[] = [];
    for (const leaf of leaves) {
      const last = groups[groups.length - 1];
      if (last && last.sty.bold === leaf.sty.bold && last.sty.italic === leaf.sty.italic &&
          last.sty.underline === leaf.sty.underline && last.sty.strike === leaf.sty.strike &&
          last.sty.spoiler === leaf.sty.spoiler) {
        last.text += leaf.text;
      } else {
        groups.push({ text: leaf.text, sty: { ...leaf.sty } });
      }
    }

    function wrap(text: string, s: Sty): string {
      if (!s.bold && !s.italic && !s.underline && !s.strike && !s.spoiler) return text;
      let r = text;
      if (s.spoiler) r = `||${r}||`;
      if (s.strike) r = `~~${r}~~`;
      if (s.underline) r = `__${r}__`;
      if (s.bold && s.italic) r = `***${r}***`;
      else if (s.bold) r = `**${r}**`;
      else if (s.italic) r = `*${r}*`;
      return r;
    }

    let result = "";
    for (const g of groups) {
      const str = wrap(g.text, g.sty);
      // Insert ZWS between adjacent `*`/`_` markers to prevent parser ambiguity
      if (result.length > 0 && str.length > 0) {
        const lc = result[result.length - 1];
        const fc = str[0];
        if ((lc === "*" || lc === "_") && (fc === "*" || fc === "_")) result += "​";
      }
      result += str;
    }
    return result;
  }

  // Convert markdown string → HTML for initializing the contenteditable edit area.
  function markdownToHtml(text: string): string {
    let out = "";
    let i = 0;
    const markers: [string, string][] = [
      ["***", "bolditalic"], ["**", "b"], ["__", "u"], ["~~", "s"], ["||", "spoiler"], ["*", "i"],
    ];
    while (i < text.length) {
      if (text[i] === "\n") { out += "<br>"; i++; continue; }
      if (text[i] === "&") { out += "&amp;"; i++; continue; }
      if (text[i] === "<") { out += "&lt;"; i++; continue; }
      if (text[i] === ">") { out += "&gt;"; i++; continue; }
      let matched = false;
      for (const [marker, type] of markers) {
        if (text.startsWith(marker, i)) {
          const end = text.indexOf(marker, i + marker.length);
          if (end > i + marker.length) {
            const inner = markdownToHtml(text.slice(i + marker.length, end));
            if (type === "bolditalic") out += `<b><i>${inner}</i></b>`;
            else if (type === "spoiler") out += `<span data-format="spoiler" style="background:var(--bg-tertiary);color:var(--text-muted);border-radius:3px;padding:0 2px;cursor:default">${inner}</span>`;
            else out += `<${type}>${inner}</${type}>`;
            i = end + marker.length;
            matched = true;
            break;
          }
        }
      }
      if (!matched) { out += text[i]; i++; }
    }
    return out;
  }

  // Populate the edit contenteditable when a message is opened for editing.
  useEffect(() => {
    if (!editingMsg || !editInputRef.current) return;
    editInputRef.current.innerHTML = markdownToHtml(editingMsg.content || "");
    editInputRef.current.style.height = "auto";
    editInputRef.current.style.height = Math.min(editInputRef.current.scrollHeight, 200) + "px";
    editInputRef.current.focus();
    const range = document.createRange();
    range.selectNodeContents(editInputRef.current);
    range.collapse(false);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
  }, [editingMsg?.id]);

  function applyFormat(command: string) {
    const el = textInputRef.current;
    if (!el) return;
    el.focus();
    const _sel = window.getSelection();
    if (!_sel || _sel.rangeCount === 0 || _sel.getRangeAt(0).collapsed) return;
    if (command === "spoiler") {
      const range = _sel.getRangeAt(0);
      // Check if selection starts inside an existing spoiler span
      let startNode: globalThis.Node | null = range.startContainer;
      if (startNode.nodeType === globalThis.Node.TEXT_NODE) startNode = startNode.parentElement;
      const startSpoiler = (startNode as HTMLElement).closest?.("[data-format='spoiler']");
      if (startSpoiler) {
        // Unwrap the spoiler containing the selection start
        const parent = startSpoiler.parentNode!;
        while (startSpoiler.firstChild) parent.insertBefore(startSpoiler.firstChild, startSpoiler);
        parent.removeChild(startSpoiler);
      } else {
        // Unwrap any spoilers the selection intersects, or wrap if none
        const intersecting = Array.from(el.querySelectorAll("[data-format='spoiler']"))
          .filter(sp => range.intersectsNode(sp));
        if (intersecting.length > 0) {
          for (const sp of intersecting) {
            const p = sp.parentNode!;
            while (sp.firstChild) p.insertBefore(sp.firstChild, sp);
            p.removeChild(sp);
          }
        } else {
          const span = document.createElement("span");
          span.dataset.format = "spoiler";
          span.style.cssText = "background:var(--bg-tertiary);color:var(--text-muted);border-radius:3px;padding:0 2px;cursor:default";
          try {
            range.surroundContents(span);
          } catch {
            const fragment = range.extractContents();
            span.appendChild(fragment);
            range.insertNode(span);
          }
          // Place cursor after the span so subsequent typing is outside the spoiler
          const after = document.createRange();
          after.setStartAfter(span);
          after.collapse(true);
          _sel.removeAllRanges();
          _sel.addRange(after);
        }
      }
    } else {
      document.execCommand(command);
    }
    setText(el.innerText.trim());
  }

  function resetInlineFormat() {
    if (document.queryCommandState("bold")) document.execCommand("bold");
    if (document.queryCommandState("italic")) document.execCommand("italic");
    if (document.queryCommandState("underline")) document.execCommand("underline");
    if (document.queryCommandState("strikeThrough")) document.execCommand("strikeThrough");
  }

  const canPin = !chat.is_group
    || chat.created_by === currentUser.id
    || (chat.admin_ids || []).includes(currentUser.id);

  useEffect(() => {
    // Закрепы и кэш опросов — на каждый чат свои
    setPolls({});
    setShowPinsList(false);
    let alive = true;
    pinsApi.list(chat.id)
      .then((res) => { if (alive) setPins(res.data); })
      .catch(() => { if (alive) setPins([]); });
    return () => { alive = false; };
  }, [chat.id]);

  async function loadPoll(pollId: number) {
    try {
      const res = await pollsApi.get(pollId);
      setPolls((prev) => ({ ...prev, [pollId]: res.data }));
    } catch { /* спуф-маркер или гонка удаления — карточка покажет текст */ }
  }

  async function togglePin(msgId: number) {
    try {
      const inPins = pins.some((pn) => pn.message_id === msgId);
      const res = inPins ? await pinsApi.unpin(chat.id, msgId) : await pinsApi.pin(chat.id, msgId);
      setPins(res.data);
    } catch { /* права проверит сервер */ }
  }

  async function scrollToMessage(msgId: number) {
    // If the target isn't in the current list, page older messages in until it is (or we run out).
    let attempts = 0;
    while (!messages.some((m) => m.id === msgId) && hasMore && attempts < 5) {
      await loadOlderMessages();
      attempts++;
    }
    const el = messagesRef.current?.querySelector(`[data-msg-id="${msgId}"]`);
    if (!el) return;
    (el as HTMLElement).scrollIntoView({ behavior: "smooth", block: "center" });
    setHighlightMsgId(msgId);
    setTimeout(() => setHighlightMsgId((curr) => (curr === msgId ? null : curr)), 1500);
  }

  function handleTyping() {
    if (typingTimerRef.current) return;
    wsService.send({ type: "typing", chat_id: chat.id });
    typingTimerRef.current = setTimeout(() => {
      typingTimerRef.current = undefined;
    }, 2000);
  }

  function sendMessage(e: React.FormEvent) {
    e.preventDefault();
    const el = textInputRef.current;
    const content = el ? htmlToMarkdown(el).trim() : "";
    if (!content) return;
    // /dota — turn the command into a "Газуем в дотан" card instead of a
    // plain message. The server drops the card into the chat and pushes
    // everyone's phones; no optimistic placeholder needed.
    if (content.toLowerCase() === "/dota") {
      dotaApi.call(chat.id).catch(() => {});
      if (el) { el.innerHTML = ""; el.style.height = "auto"; }
      setText("");
      setReplyTo(null);
      return;
    }
    // Optimistic: always enqueue pending placeholder so user sees something immediately,
    // even when WS is offline. It gets removed when the server echoes the real message.
    const tempMsg: MessageOut = {
      id: -Date.now(),
      chat_id: chat.id,
      sender_id: currentUser.id,
      sender_username: currentUser.username,
      sender_avatar: currentUser.avatar_url,
      content,
      file_url: null,
      file_name: null,
      is_edited: false,
      created_at: new Date().toISOString(),
      reply_to_id: replyTo?.id ?? null,
      reply_to_username: replyTo?.sender_username ?? null,
      reply_to_content: replyTo?.content ?? null,
    };
    setPendingMsgs((prev) => [...prev, tempMsg]);
    wsService.send({
      type: "message",
      chat_id: chat.id,
      content,
      reply_to_id: replyTo?.id || null,
      _temp_id: tempMsg.id,
    });
    if (el) { el.innerHTML = ""; el.style.height = "auto"; }
    setText("");
    setReplyTo(null);
    // Trigger SEND glow flash
    setSendFlash(true);
    setTimeout(() => setSendFlash(false), 300);
    setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: "smooth" }), 50);
  }

  async function sendFile(file: File) {
    await chatApi.uploadFile(chat.id, file);
  }

  function queueFiles(files: File[]) {
    if (files.length === 0) return;
    // Cap at 10 per pack; if user dropped 12 we keep the first 10
    const toAdd = files.slice(0, 10 - pendingAttachments.length);
    const enriched = toAdd.map((file) => {
      const video = isVideoFile(file);
      return {
        file,
        caption: "",
        // Картинке и видео — превью (у видео в <video> покажется первый кадр)
        preview: file.type.startsWith("image/") || video ? URL.createObjectURL(file) : null,
        video,
      };
    });
    setPendingAttachments((prev) => [...prev, ...enriched].slice(0, 10));
  }

  function handleFileInput(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || []);
    queueFiles(files);
    e.target.value = "";
  }

  function handleDrop(e: React.DragEvent) {
    e.preventDefault();
    dragCounterRef.current = 0;
    setDragOver(false);
    if (e.dataTransfer.types.includes("gandola/internal-image")) return;
    const files = Array.from(e.dataTransfer.files || []);
    queueFiles(files);
  }

  async function sendAttachmentPack() {
    if (pendingAttachments.length === 0) return;
    setUploadingPack(true);
    const groupId = pendingAttachments.length > 1 ? `mg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}` : undefined;
    try {
      // Upload sequentially so the server-side broadcast order matches the user's order
      for (const att of pendingAttachments) {
        // Лимиты сервера: видео до 50 МБ (играется инлайн), остальное — 10 МБ
        const limitMb = isVideoFile(att.file) ? 50 : 10;
        if (att.file.size > limitMb * 1024 * 1024) {
          alert(`Файл "${att.file.name}" больше ${limitMb} МБ`);
          continue;
        }
        await chatApi.uploadFile(chat.id, att.file, att.caption, groupId);
      }
      // Free preview URLs
      pendingAttachments.forEach((a) => { if (a.preview) URL.revokeObjectURL(a.preview); });
      setPendingAttachments([]);
    } catch (err: any) {
      alert(err?.response?.data?.detail || "Ошибка загрузки файлов");
    } finally {
      setUploadingPack(false);
    }
  }

  function removePendingAttachment(idx: number) {
    setPendingAttachments((prev) => {
      const next = [...prev];
      const removed = next.splice(idx, 1)[0];
      if (removed?.preview) URL.revokeObjectURL(removed.preview);
      return next;
    });
  }

  function setPendingCaption(idx: number, caption: string) {
    setPendingAttachments((prev) => prev.map((a, i) => i === idx ? { ...a, caption } : a));
  }

  function handleEditSave() {
    if (!editingMsg) return;
    const content = editInputRef.current ? htmlToMarkdown(editInputRef.current).trim() : "";
    if (!content) return;
    wsService.send({ type: "edit_message", message_id: editingMsg.id, content });
    setEditingMsg(null);
  }

  function handleDelete(msgId: number) {
    wsService.send({ type: "delete_message", message_id: msgId });
  }

  async function handleSearch() {
    if (!searchQuery.trim()) { setSearchResults(null); return; }
    const res = await chatApi.searchMessages(chat.id, searchQuery);
    setSearchResults(res.data);
  }

  function showNotification(title: string, body: string) {
    if (!getNotifyPrefs().system) return;
    // Через реестр services/notify.ts — чтобы погасить по message_read с
    // другого устройства (телефон прочитал → уведомление на компе исчезает)
    showChatNotification(chat.id, title, body, () => {
      (window as any).electron?.focus?.();
      window.dispatchEvent(new CustomEvent("switch-chat", { detail: { chatId: chat.id } }));
    });
  }

  function getChatTitle() {
    if (chat.is_notes) return chat.name || "Заметки";
    if (chat.is_group) return chat.name;
    const other = chat.members.find((m) => m.id !== currentUser.id);
    return other?.username || "Unknown";
  }

  function formatTime(iso: string) {
    return new Date(iso).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
  }

  function formatDate(iso: string) {
    const d = new Date(iso);
    const today = new Date();
    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);
    if (d.toDateString() === today.toDateString()) return "Сегодня";
    if (d.toDateString() === yesterday.toDateString()) return "Вчера";
    return d.toLocaleDateString("ru-RU");
  }

  function isImage(url: string) {
    return /\.(jpg|jpeg|png|gif|webp)$/i.test(url);
  }
  // Аудио играем инлайн-плеером вместо ссылки «📎 voice_….m4a».
  // webm нарочно не в списке: с телефона это чаще видео.
  function isAudio(url: string) {
    return /\.(m4a|mp3|ogg|opus|wav|aac|flac)$/i.test(url);
  }
  function isVoiceName(name: string | null | undefined) {
    return !!name && /^voice_\d+\./i.test(name);
  }
  // Видео — инлайн-плеер (VideoPlayer); список тот же, что VIDEO_EXTS на сервере.
  function isVideo(url: string) {
    return /\.(mp4|mov|m4v|webm|mkv|3gp)$/i.test(url);
  }
  function isVideoFile(file: File) {
    return file.type.startsWith("video/") || isVideo(file.name);
  }

  function formatLastSeen(iso: string | null | undefined): string | null {
    if (!iso) return null;
    const d = new Date(iso);
    const now = Date.now();
    const diff = Math.floor((now - d.getTime()) / 1000);
    if (diff < 60) return "был только что";
    if (diff < 3600) return `был ${Math.floor(diff / 60)} мин. назад`;
    if (diff < 86400) return `был ${Math.floor(diff / 3600)} ч. назад`;
    return `был ${d.toLocaleDateString("ru-RU")}`;
  }

  const typingText = typingUsers.size > 0
    ? [...typingUsers.values()].join(", ") + " печатает..."
    : null;

  async function downloadImage(url: string, filename: string) {
    const res = await fetch(url);
    const buf = await res.arrayBuffer();
    (window as any).electron?.saveFileAs(buf, filename);
  }

  async function copyImage(url: string) {
    const res = await fetch(url);
    const blob = await res.blob();
    const item = new ClipboardItem({ [blob.type]: blob });
    await navigator.clipboard.write([item]);
  }

  function openImgCtxMenu(e: React.MouseEvent, url: string, filename: string) {
    e.preventDefault();
    e.stopPropagation();
    const MENU_W = 220;
    const MENU_H = 80;
    const flipX = e.clientX + MENU_W + 8 > window.innerWidth;
    const flipY = e.clientY + MENU_H + 8 > window.innerHeight;
    setImgCtxMenu({ x: e.clientX, y: e.clientY, flipX, flipY, url, filename });
  }

  // Group messages by date (search results never include pending — they came from server)
  const displayMessages = searchResults ?? [...messages, ...pendingMsgs];
  const grouped: Array<{ date: string; messages: MessageOut[] }> = [];
  displayMessages.forEach((msg) => {
    const date = formatDate(msg.created_at);
    const last = grouped[grouped.length - 1];
    if (!last || last.date !== date) grouped.push({ date, messages: [msg] });
    else last.messages.push(msg);
  });


  return {
    mentionsMe, mentionNames, mentionQuery, setMentionQuery, mentionItems, mentionIndex, setMentionIndex, updateMention, insertMention, handleMentionKey,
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
    showCircle, setShowCircle,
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
  };
}
