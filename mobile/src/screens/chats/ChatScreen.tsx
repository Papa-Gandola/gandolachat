import { useIsFocused } from "@react-navigation/native";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import type { AudioRecorder } from "expo-audio";
import * as Clipboard from "expo-clipboard";
import * as DocumentPicker from "expo-document-picker";
import * as Haptics from "expo-haptics";
import * as ImagePicker from "expo-image-picker";
import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";

import { Avatar } from "../../components/Avatar";
import { Bubble } from "../../components/Bubble";
import { CircleMessage, isCircleName } from "../../components/CircleMessage";
import { noteCircleScroll, setChatFocused, setCircleViewport, stopCircle } from "../../services/circlePlayback";
import { CircleRecorder } from "../../components/CircleRecorder";
import type { CircleFile } from "../../components/CircleCamera";
import { ChevronLeftIcon, PhoneIcon, SearchIcon, SendIcon } from "../../components/icons";
import { IconBtn } from "../../components/IconBtn";
import { ScreenContainer } from "../../components/ScreenContainer";
import { SwipeableMessage } from "../../components/SwipeableMessage";
import { VideoMessage } from "../../components/VideoMessage";
import { VoiceMessage, unloadAllVoicePlayers } from "../../components/VoiceMessage";
import { ChatsStackParamList } from "../../navigation/types";
import { apiErrorMessage, chatApi, ChatOut, MessageOut, notesApi, userApi , pollsApi, pinsApi, PollOut, PinOut, UserOut } from "../../services/api";
import { cancelLocalReminder, scheduleLocalReminder } from "../../services/reminders";
import { API_URL } from "../../services/config";
import { useAuth } from "../../services/AuthContext";
import { useCall } from "../../services/CallContext";
import { clearDraft, getDraft, setDraft as persistDraft } from "../../services/drafts";
import { useMessages } from "../../services/useMessages";
import { markerPreview } from "../../services/useChats";
import {
  createVoiceRecorder,
  ensureMicPermission,
  releaseRecorder,
  resetAudioSubsystem,
  setRecordingMode,
} from "../../services/voiceRecorder";
import { wsService } from "../../services/ws";
import { useUi } from "../../services/ui";
import { useTheme } from "../../theme";
import { V2Bubble } from "../../v2/chat/V2Bubble";
import { Icon } from "../../v2/Icon";
import { V2AttachChips, V2ComposeContext, V2Composer, V2LiveBar, V2MentionChips, V2Notice, V2PinBar } from "../../v2/chat/V2ChatBars";
import { V2ChatHeader } from "../../v2/chat/V2ChatHeader";
import { useV2Theme } from "../../v2/theme";

const IMAGE_EXT = /\.(jpe?g|png|gif|webp|bmp|heic)$/i;
const AUDIO_EXT = /\.(m4a|mp3|aac|wav|ogg|opus|caf)$/i;
// Видео открываем во весь экран (VideoMessage → MediaViewer); список
// расширений — как VIDEO_EXTS на сервере.
const VIDEO_EXT = /\.(mp4|mov|m4v|webm|mkv|3gp)$/i;
// Лимит сервера на видео (MAX_FILE_SIZE_MB); проверяем до отправки, чтобы
// не гонять 200 МБ ради «Файл больше 50 МБ».
const VIDEO_MAX_MB = 50;

function isImage(url: string | null | undefined): boolean {
  return !!url && IMAGE_EXT.test(url);
}

function isAudio(url: string | null | undefined): boolean {
  return !!url && AUDIO_EXT.test(url);
}

function isVideo(url: string | null | undefined): boolean {
  return !!url && VIDEO_EXT.test(url);
}

function fileUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  if (url.startsWith("http")) return url;
  return `${API_URL}${url.startsWith("/") ? "" : "/"}${url}`;
}

// Module-level handle to the most recent recording: if one leaks (component
// re-render, fast taps) we can force-stop it before starting the next —
// two live recorders would fight for the mic. Сам рекордер — expo-audio,
// см. services/voiceRecorder.ts (там же лечилка застрявшего натива).
let lastRecording: AudioRecorder | null = null;

const FWD_PALETTE = ["#ef5350", "#7c4dff", "#ffa726", "#26a69a", "#ec407a", "#5c6bc0", "#ff7043", "#3949ab", "#66bb6a"];
const fwdColorFor = (id: number) => FWD_PALETTE[id % FWD_PALETTE.length];

type Props = NativeStackScreenProps<ChatsStackParamList, "Chat">;

export function ChatScreen({ navigation, route }: Props) {
  const theme = useTheme();
  // Новый интерфейс: та же логика, другая разметка шапки, ленты и композера
  const v2 = useUi() === "v2";
  const t2 = useV2Theme();
  const { user } = useAuth();
  const call = useCall();
  const { chatId, name, userId, avatarUrl, allowAllWrite, createdBy, isNotes } = route.params;
  // Кружок: пока этот чат в фокусе и кружок виден в ленте — играет в
  // ленте, иначе плавающим (services/circlePlayback, CircleFloat)
  const focused = useIsFocused();
  useEffect(() => {
    setChatFocused(Number(chatId), focused);
    return () => setChatFocused(Number(chatId), false);
  }, [chatId, focused]);
  const [showReminderSheet, setShowReminderSheet] = useState(false);
  // Параметры маршрута из пуша неполные: там только id и имя чата, а
  // peer_user_id у старых серверов — СВОЙ id получателя (сервер считал
  // «собеседника» относительно отправителя). Поэтому шапка была с пустым
  // кружком, тап по ней открывал свой профиль, а звонок из шапки пошёл бы
  // себе. Добираем карточку чата из списка и дописываем параметры через
  // setParams (аватарка, настоящий собеседник, права канала, создатель) —
  // дальше экран работает как открытый из списка.
  const groupLike = route.params.isGroup ?? userId == null;
  useEffect(() => {
    if (isNotes) return;
    const badPeer = !groupLike && (userId == null || userId === user?.id);
    const incomplete =
      avatarUrl === undefined || badPeer || (groupLike && (allowAllWrite === undefined || createdBy === undefined));
    if (!incomplete) return;
    let cancelled = false;
    chatApi
      .list()
      .then((r) => {
        if (cancelled) return;
        const c = r.data.find((x) => String(x.id) === String(chatId));
        if (!c) return;
        const peer = c.is_group ? undefined : c.members.find((m) => m.id !== user?.id);
        navigation.setParams({
          name: (c.is_group ? c.name : peer?.username) ?? name,
          userId: peer?.id ?? (c.is_group ? undefined : userId),
          avatarUrl: (c.is_group ? c.avatar_url : peer?.avatar_url) ?? null,
          isGroup: c.is_group,
          allowAllWrite: c.allow_all_write,
          createdBy: c.created_by,
          isNotes: c.is_notes,
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [avatarUrl, userId, chatId, groupLike, isNotes, allowAllWrite, createdBy, user?.id, name, navigation]);
  // Плашка «в созвоне»: кто сейчас в звонке этого чата (по call_active).
  const callParticipants = call.activeCalls.get(Number(chatId)) ?? [];
  const inThisCall = call.inCall && call.callChatId === Number(chatId);
  const callNamesRef = useRef<Map<number, string>>(new Map());
  const [, bumpCallNames] = useState(0);
  useEffect(() => {
    callParticipants.forEach((id) => {
      if (id === user?.id || callNamesRef.current.has(id)) return;
      callNamesRef.current.set(id, "…");
      userApi
        .getUser(id)
        .then((r) => {
          callNamesRef.current.set(id, r.data.username);
          bumpCallNames((n) => n + 1);
        })
        .catch(() => callNamesRef.current.delete(id));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [callParticipants.join(","), user?.id]);
  const callNamesLine = callParticipants
    .map((id) => (id === user?.id ? "ты" : callNamesRef.current.get(id) ?? "…"))
    .join(", ");
  // Group when there's no single DM peer. A channel (allow_all_write === false)
  // is read-only for everyone except its creator.
  const isGroup = route.params.isGroup ?? userId == null;
  const isChannelLocked = isGroup && allowAllWrite === false && createdBy !== user?.id;
  const { messages, loading, error, loadMore, hasMore } = useMessages(chatId);
  const scrollRef = useRef<ScrollView | null>(null);
  const [draft, setDraft] = useState("");
  // Участники чата — для подсветки `@ник` и подсказки при наборе «@»
  // Участники с косметикой — ник в ленте v2, подсказка «@», шапка группы
  const [members, setMembers] = useState<UserOut[]>([]);
  useEffect(() => {
    let cancelled = false;
    chatApi.list().then((r) => {
      if (cancelled) return;
      const c = r.data.find((x) => String(x.id) === String(chatId));
      if (c) setMembers(c.members);
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [chatId]);
  const mentionNames = members.map((m) => m.username);
  const mentionQuery = (() => { const m = /(^|[\s(])@([^\s@]{0,30})$/u.exec(draft); return m ? m[2] : null; })();
  const mentionItems = mentionQuery == null ? [] : (() => {
    const q = mentionQuery.toLowerCase();
    const people = members.filter((m) => m.id !== user?.id && (!q || m.username.toLowerCase().includes(q))).slice(0, 6).map((m) => m.username);
    const all = groupLike && (!q || "все".startsWith(q) || "all".startsWith(q)) ? ["все"] : [];
    return [...people, ...all];
  })();
  const insertMention = (name: string) => {
    setDraft((d) => d.replace(/(^|[\s(])@([^\s@]{0,30})$/u, (_m, pre) => `${pre}@${name} `));
  };
  const [attachOpen, setAttachOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [reactionFor, setReactionFor] = useState<number | null>(null);
  // Двойной тап по сообщению = ❤️ (повторный двойной тап снимает)
  const lastTapRef = useRef<{ id: number; ts: number }>({ id: 0, ts: 0 });
  const [polls, setPolls] = useState<Record<number, PollOut>>({});
  const [pins, setPins] = useState<PinOut[]>([]);
  const [showPollModal, setShowPollModal] = useState(false);
  const [replyTo, setReplyTo] = useState<MessageOut | null>(null);
  const [editing, setEditing] = useState<MessageOut | null>(null);
  const [forwardMsg, setForwardMsg] = useState<MessageOut | null>(null);
  const [forwardChats, setForwardChats] = useState<ChatOut[]>([]);
  const recordingRef = useRef<AudioRecorder | null>(null);
  // True while a recording is being created or torn down — the mic is
  // exclusive, so block a new start until teardown ends.
  const recBusyRef = useRef(false);
  const recBusySinceRef = useRef(0);
  const [recording, setRecording] = useState(false);
  const [recError, setRecError] = useState<string | null>(null);
  // Шторка записи кружка (components/CircleRecorder)
  const [circleOpen, setCircleOpen] = useState(false);
  const recStartRef = useRef(0);
  // Highest message id the OTHER side has read — drives the ✓✓ indicator on
  // my own bubbles.
  const [peerLastRead, setPeerLastRead] = useState(0);
  // Peer presence for the header subtitle (DM only).
  const [peerOnline, setPeerOnline] = useState(false);
  const [peerLastSeen, setPeerLastSeen] = useState<string | null>(null);
  // Someone in this chat is typing — drives the "печатает…" header subtitle.
  // Reset by a 4s timer that's re-armed on every typing event we receive.
  const [someoneTyping, setSomeoneTyping] = useState(false);
  const typingResetRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Throttle our own outgoing typing pings to at most one per 2.5s.
  const lastTypingSentRef = useRef(0);
  const onDraftChange = (text: string) => {
    setDraft(text);
    if (editing) return; // editing an existing message isn't "typing a new one"
    const now = Date.now();
    if (now - lastTypingSentRef.current > 2500) {
      lastTypingSentRef.current = now;
      wsService.send({ type: "typing", chat_id: Number(chatId) });
    }
  };
  useEffect(() => {
    const onTyping = (data: Record<string, unknown>) => {
      if ((data.chat_id as number) !== Number(chatId)) return;
      if ((data.user_id as number) === user?.id) return;
      setSomeoneTyping(true);
      if (typingResetRef.current) clearTimeout(typingResetRef.current);
      typingResetRef.current = setTimeout(() => setSomeoneTyping(false), 4000);
    };
    wsService.on("typing", onTyping);
    return () => {
      wsService.off("typing", onTyping);
      if (typingResetRef.current) clearTimeout(typingResetRef.current);
    };
  }, [chatId, user?.id]);

  // Restore a persisted draft when opening the chat. draftLoadedRef guards the
  // save effect below so it can't clobber the stored draft with the initial
  // empty string before the load resolves.
  const draftLoadedRef = useRef(false);
  useEffect(() => {
    draftLoadedRef.current = false;
    let cancelled = false;
    getDraft(chatId).then((d) => {
      if (!cancelled && d) setDraft(d);
      draftLoadedRef.current = true;
    });
    return () => { cancelled = true; };
  }, [chatId]);
  // Persist the draft (debounced) as the user types. Skipped while editing an
  // existing message, since `draft` then holds the edit text, not a new draft.
  useEffect(() => {
    if (!draftLoadedRef.current || editing) return;
    const t = setTimeout(() => { persistDraft(chatId, draft); }, 500);
    return () => clearTimeout(t);
  }, [draft, chatId, editing]);

  // Per-chat mute. Read from SecureStore-backed cache; toggled by the bell
  // icon in the header. Persists across restarts. Server keeps pushing, the
  // notification handler in services/notifications.ts silently drops the
  // alert for muted chats.
  const [muted, setMuted] = useState(false);
  useEffect(() => {
    let cancelled = false;
    import("../../services/mutedChats").then((mod) => {
      mod.isChatMuted(Number(chatId)).then((v) => { if (!cancelled) setMuted(v); }).catch(() => {});
    });
    return () => { cancelled = true; };
  }, [chatId]);
  const toggleMute = async () => {
    const mod = await import("../../services/mutedChats");
    const next = await mod.toggleChatMuted(Number(chatId));
    setMuted(next);
  };

  // When user taps a search result, we get `scrollToMessageId` + a fresh
  // `scrollToTick` in params. The effect below looks up the message, paging
  // older history if needed, then scrolls to it and shows a highlight pulse.
  const [highlightMsgId, setHighlightMsgId] = useState<number | null>(null);
  const messageOffsets = useRef<Map<number, number>>(new Map());
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scrollToMessageId = (route.params as { scrollToMessageId?: number }).scrollToMessageId;
  const scrollToTick = (route.params as { scrollToTick?: number }).scrollToTick;
  useEffect(() => {
    if (!scrollToMessageId || !scrollToTick) return;
    let cancelled = false;
    (async () => {
      let attempts = 0;
      // Page older history until the message is loaded or we give up.
      while (!cancelled && !messages.some((m) => m.id === scrollToMessageId) && hasMore && attempts < 5) {
        await loadMore();
        attempts++;
      }
      if (cancelled) return;
      // Defer the scroll one frame so any newly-prepended messages have
      // measured their layout and registered their y-offset.
      requestAnimationFrame(() => {
        if (cancelled) return;
        const y = messageOffsets.current.get(scrollToMessageId);
        if (y != null) {
          scrollRef.current?.scrollTo({ y: Math.max(0, y - 60), animated: true });
        }
        setHighlightMsgId(scrollToMessageId);
        if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
        highlightTimerRef.current = setTimeout(() => setHighlightMsgId(null), 1800);
      });
    })();
    return () => {
      cancelled = true;
      if (highlightTimerRef.current) {
        clearTimeout(highlightTimerRef.current);
        highlightTimerRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scrollToTick]);

  // Auto-scroll to bottom only when a NEW message lands at the bottom (or on the
  // first load) — never when older history is prepended on top, which would
  // otherwise yank the user back down. setTimeout(0) lets layout settle.
  const lastMsgIdRef = useRef<number | null>(null);
  useEffect(() => {
    if (messages.length === 0) return;
    const lastId = messages[messages.length - 1].id;
    if (lastMsgIdRef.current === lastId) return;
    lastMsgIdRef.current = lastId;
    const t = setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 0);
    return () => clearTimeout(t);
  }, [messages]);

  // Discard any in-progress recording if the screen unmounts mid-record.
  useEffect(() => {
    return () => {
      const rec = recordingRef.current;
      recordingRef.current = null;
      if (rec) {
        rec
          .stop()
          .catch(() => {})
          .finally(() => releaseRecorder(rec));
        if (lastRecording === rec) lastRecording = null;
      }
    };
  }, []);

  // Read receipts: fetch who's read what, then keep it live via WS.
  useEffect(() => {
    const numericId = Number(chatId);
    chatApi
      .getReadStatus(numericId)
      .then((res) => {
        const maxRead = res.data
          .filter((r) => r.user_id !== user?.id)
          .reduce((mx, r) => Math.max(mx, r.last_read_message_id ?? 0), 0);
        setPeerLastRead(maxRead);
      })
      .catch(() => {});
    const onRead = (d: Record<string, unknown>) => {
      if ((d.chat_id as number) !== numericId) return;
      if ((d.user_id as number) === user?.id) return;
      const last = d.last_read_message_id as number | undefined;
      if (typeof last === "number") setPeerLastRead((prev) => Math.max(prev, last));
    };
    wsService.on("message_read", onRead);
    return () => wsService.off("message_read", onRead);
  }, [chatId, user?.id]);

  // Закрепы + живые обновления опросов этого чата
  useEffect(() => {
    const cid = Number(chatId);
    setPolls({});
    let alive = true;
    if (!isNotes) {
      pinsApi.list(cid)
        .then((res) => { if (alive) setPins(res.data); })
        .catch(() => { if (alive) setPins([]); });
    }
    const onPollUpdated = (m: { poll?: PollOut }) => {
      const p = m?.poll;
      if (!p || p.chat_id !== cid) return;
      // mine считаем при рендере из voter_ids — бродкаст авторитетен
      setPolls((prev) => ({ ...prev, [p.id]: p }));
    };
    const onChatPins = (m: { chat_id?: number; pins?: PinOut[] }) => {
      if (m?.chat_id === cid && Array.isArray(m?.pins)) setPins(m.pins);
    };
    wsService.on("poll_updated", onPollUpdated);
    wsService.on("chat_pins", onChatPins);
    return () => {
      alive = false;
      wsService.off("poll_updated", onPollUpdated);
      wsService.off("chat_pins", onChatPins);
    };
  }, [chatId]);

  // Права на закреп проверяет СЕРВЕР (в группе — создатель/админы, в ЛС —
  // оба); кнопку показываем всем не-Заметкам, не-админ получит понятный алерт
  const loadPoll = async (pollId: number) => {
    try {
      const res = await pollsApi.get(pollId);
      setPolls((prev) => ({ ...prev, [pollId]: res.data }));
    } catch { /* спуф или гонка — покажем текст */ }
  };

  const togglePin = async (msgId: number) => {
    try {
      const inPins = pins.some((pn) => pn.message_id === msgId);
      const cid = Number(chatId);
      const res = inPins ? await pinsApi.unpin(cid, msgId) : await pinsApi.pin(cid, msgId);
      setPins(res.data);
    } catch (e) {
      if (Platform.OS === "web") window.alert(apiErrorMessage(e));
      else Alert.alert("Закреп", apiErrorMessage(e));
    }
  };

  // Peer presence (DM only): seed from REST, then track live via WS.
  useEffect(() => {
    if (userId == null) return;
    chatApi
      .getOnlineUsers()
      .then((res) => setPeerOnline(res.data.online_user_ids.includes(userId)))
      .catch(() => {});
    userApi
      .getUser(userId)
      .then((res) => setPeerLastSeen(res.data.last_seen ?? null))
      .catch(() => {});
    const onOnline = (d: Record<string, unknown>) => {
      if ((d.user_id as number) === userId) setPeerOnline(true);
    };
    const onOffline = (d: Record<string, unknown>) => {
      if ((d.user_id as number) === userId) {
        setPeerOnline(false);
        if (typeof d.last_seen === "string") setPeerLastSeen(d.last_seen);
      }
    };
    wsService.on("user_online", onOnline);
    wsService.on("user_offline", onOffline);
    return () => {
      wsService.off("user_online", onOnline);
      wsService.off("user_offline", onOffline);
    };
  }, [userId]);

  // Mark the newest message as read so the peer sees our ✓✓ and our unread
  // badge clears. Fires whenever the latest message changes. On cold start
  // (notification tap → app launches → ChatScreen mounts) the WS may not be
  // open yet — in that case wsService.send returns false and we re-arm on
  // `_ws_open` so the mark_read still fires once the socket is ready.
  useEffect(() => {
    if (messages.length === 0) return;
    const latest = messages[messages.length - 1];
    const payload = { type: "mark_read" as const, chat_id: Number(chatId), message_id: latest.id };
    if (wsService.send(payload)) return;
    const onOpen = () => {
      wsService.send(payload);
      wsService.off("_ws_open", onOpen);
    };
    wsService.on("_ws_open", onOpen);
    return () => wsService.off("_ws_open", onOpen);
  }, [chatId, messages]);

  const send = () => {
    const content = draft.trim();
    if (!content) return;
    if (editing) {
      wsService.send({ type: "edit_message", message_id: editing.id, content });
      setEditing(null);
      setDraft("");
      return;
    }
    const ok = wsService.send({
      type: "message",
      chat_id: Number(chatId),
      content,
      reply_to_id: replyTo?.id ?? null,
      _temp_id: `${Date.now()}-${Math.random()}`,
    });
    if (ok) {
      setDraft("");
      clearDraft(chatId);
      setReplyTo(null);
    }
    // Server echoes the message back over WebSocket; useMessages appends it.
  };

  const beginReply = (m: MessageOut) => {
    setEditing(null);
    setReplyTo(m);
    setReactionFor(null);
  };

  const beginEdit = (m: MessageOut) => {
    setReplyTo(null);
    setEditing(m);
    setDraft(m.content ?? "");
    setReactionFor(null);
  };

  const deleteMessage = (id: number) => {
    wsService.send({ type: "delete_message", message_id: id });
    setReactionFor(null);
  };

  const cancelCompose = () => {
    if (editing) setDraft("");
    setEditing(null);
    setReplyTo(null);
  };

  const beginForward = (m: MessageOut) => {
    setReactionFor(null);
    setForwardMsg(m);
    chatApi.list().then((res) => setForwardChats(res.data)).catch(() => {});
  };

  const doForward = (c: ChatOut) => {
    if (!forwardMsg) return;
    wsService.send({
      type: "forward_message",
      target_chat_id: Number(c.id),
      content: forwardMsg.content || (forwardMsg.file_url ? `[Файл: ${forwardMsg.file_name ?? "файл"}]` : ""),
      original_author: forwardMsg.sender_username,
      file_url: forwardMsg.file_url,
      file_name: forwardMsg.file_name,
    });
    setForwardMsg(null);
  };

  const doUpload = async (
    file: { uri: string; name: string; type: string },
    mediaGroupId?: string,
  ) => {
    setAttachOpen(false);
    setUploading(true);
    try {
      // The server broadcasts the resulting message over WS, so useMessages
      // appends it — no need to use the response here.
      await chatApi.uploadFile(Number(chatId), file, draft.trim(), mediaGroupId);
      setDraft("");
    } catch (err) {
      Alert.alert("Не удалось отправить", apiErrorMessage(err));
    } finally {
      setUploading(false);
    }
  };

  // Send several files as one media group. Caption (if any) is attached only
  // to the first file — matches the desktop client. Uploads sequentially so
  // the server preserves order under the same media_group_id.
  const doUploadPack = async (files: { uri: string; name: string; type: string }[]) => {
    setAttachOpen(false);
    if (files.length === 0) return;
    if (files.length === 1) {
      await doUpload(files[0]);
      return;
    }
    const mgid = `mg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const caption = draft.trim();
    setUploading(true);
    try {
      for (let i = 0; i < files.length; i++) {
        // Only the first file in the pack carries the caption — desktop does
        // the same and groups them visually as one mosaic.
        await chatApi.uploadFile(Number(chatId), files[i], i === 0 ? caption : "", mgid);
      }
      setDraft("");
    } catch (err) {
      Alert.alert("Не удалось отправить пакет", apiErrorMessage(err));
    } finally {
      setUploading(false);
    }
  };

  const pickPhoto = async () => {
    setAttachOpen(false);
    try {
      // No permission gate here — the system photo picker doesn't need
      // READ_MEDIA on Android 13+, and requesting it can silently deny.
      // Фото И видео из одной галереи: ролики уходят как обычный файл и
      // играются у всех (на телефоне — полноэкранный плеер по тапу).
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images", "videos"],
        quality: 0.8,
        allowsMultipleSelection: true,
        selectionLimit: 10,
      });
      if (res.canceled || res.assets.length === 0) return;
      const tooBig: string[] = [];
      const files = res.assets.flatMap((a, i) => {
        const isVid = a.type === "video";
        const name = a.fileName ?? (isVid ? `video_${Date.now()}_${i}.mp4` : `photo_${Date.now()}_${i}.jpg`);
        if (isVid && a.fileSize && a.fileSize > VIDEO_MAX_MB * 1024 * 1024) {
          tooBig.push(name);
          return [];
        }
        return [{ uri: a.uri, name, type: a.mimeType ?? (isVid ? "video/mp4" : "image/jpeg") }];
      });
      if (tooBig.length) {
        const msg = `Лимит ${VIDEO_MAX_MB} МБ: ${tooBig.join(", ")}`;
        // RN-web: Alert.alert — no-op, ролик выпал бы из пакета молча
        if (Platform.OS === "web") window.alert(`Слишком большое видео. ${msg}`);
        else Alert.alert("Слишком большое видео", msg);
      }
      await doUploadPack(files);
    } catch (err) {
      Alert.alert("Галерея недоступна", apiErrorMessage(err));
    }
  };

  const takePhoto = () => {
    // Open the in-app camera (instant) instead of the slow system intent.
    setAttachOpen(false);
    navigation.navigate("Camera", { chatId });
  };

  const startRecording = async () => {
    // Сторожок: если busy-флаг завис (непредвиденный путь) — через 6с
    // отпускаем, иначе «жму и ничего не происходит» до перезапуска
    if (recBusyRef.current && Date.now() - recBusySinceRef.current > 6000) {
      recBusyRef.current = false;
    }
    if (recBusyRef.current || recordingRef.current) return;
    recBusyRef.current = true;
    recBusySinceRef.current = Date.now();
    setRecError(null);
    try {
      if (!(await ensureMicPermission())) {
        setRecError("Нет доступа к микрофону — разреши его в настройках Android.");
        return;
      }
      // Force-release any recorder leaked from a previous attempt (ref cleared
      // but native object not stopped) — two recorders would fight for the mic.
      if (lastRecording) {
        const stale = lastRecording;
        lastRecording = null;
        try {
          await stale.stop();
        } catch {
          // already gone
        }
        releaseRecorder(stale);
      }
      // Живой плеер голосовых держит аудио-сессию на части андроидов —
      // выгружаем ВСЕ перед записью, иначе prepare записи падает и
      // микрофон клинит до перезапуска приложения.
      unloadAllVoicePlayers();
      await setRecordingMode(true);
      // Manual prepare → record. Hold the ref BEFORE record so the object
      // can't be garbage-collected.
      let rec = createVoiceRecorder();
      try {
        await rec.prepareToRecordAsync();
      } catch {
        // Previous recorder still held by the OS — force-release the whole
        // audio subsystem and retry once. ВАЖНО: со СВЕЖИМ объектом —
        // упавший prepare оставляет старый в состоянии, где повторный
        // prepare на нём падает всегда (ловили «одно голосовое за запуск»).
        releaseRecorder(rec);
        await resetAudioSubsystem();
        await setRecordingMode(true);
        rec = createVoiceRecorder();
        await rec.prepareToRecordAsync();
      }
      lastRecording = rec;
      recordingRef.current = rec;
      rec.record();
      recStartRef.current = Date.now();
      setRecording(true);
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    } catch (err) {
      recordingRef.current = null;
      lastRecording = null;
      setRecError(err instanceof Error ? err.message : String(err));
    } finally {
      recBusyRef.current = false;
    }
  };

  const stopRecording = async (send: boolean) => {
    const rec = recordingRef.current;
    if (!rec || recBusyRef.current) return;
    // Block any new start until this recording is fully stopped and released
    // (the mic is exclusive).
    recBusyRef.current = true;
    recordingRef.current = null;
    setRecording(false);
    let uri: string | null = null;
    let tooShort = true;
    try {
      await rec.stop();
      await setRecordingMode(false);
      uri = rec.uri;
      tooShort = Date.now() - recStartRef.current < 800;
    } catch (err) {
      setRecError(err instanceof Error ? err.message : String(err));
    } finally {
      lastRecording = null;
      // Release the native recorder right away so the NEXT recording starts
      // from a clean slate (expo-audio: рекордер одноразовый, новый — на
      // каждую запись, см. voiceRecorder.ts).
      releaseRecorder(rec);
      recBusyRef.current = false;
    }
    if (send && !tooShort && uri) {
      await doUpload({ uri, name: `voice_${Date.now()}.m4a`, type: "audio/m4a" });
    }
  };

  const openCircle = () => {
    // Камера и микрофон заняты звонком — кружок не записать
    if (call.inCall) {
      setRecError("во время звонка кружок не записать");
      return;
    }
    setRecError(null);
    // Живой плеер голосового держит аудиосессию на части андроидов —
    // запись звука кружка (CameraX, mute=false) упала бы, как у голосовых
    unloadAllVoicePlayers();
    stopCircle();
    setCircleOpen(true);
  };
  const sendCircle = async (file: CircleFile) => {
    setCircleOpen(false);
    await doUpload(file);
  };

  const copyMessage = async (text: string) => {
    if (!text) return;
    await Clipboard.setStringAsync(text);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    setReactionFor(null);
  };

  // Toggle my reaction: if I already reacted with this emoji, remove it; else add.
  const toggleReaction = (messageId: number, emoji: string) => {
    Haptics.selectionAsync().catch(() => {});
    const msg = messages.find((m) => m.id === messageId);
    const mineAlready = msg?.reactions?.some((r) => r.emoji === emoji && r.user_id === user?.id);
    wsService.send({
      type: mineAlready ? "remove_reaction" : "reaction",
      message_id: messageId,
      emoji,
      chat_id: Number(chatId),
    });
  };

  const pickFile = async () => {
    const res = await DocumentPicker.getDocumentAsync({
      copyToCacheDirectory: true,
      multiple: true,
    });
    if (res.canceled || res.assets.length === 0) return;
    const files = res.assets.map((a, i) => ({
      uri: a.uri,
      name: a.name ?? `file_${Date.now()}_${i}`,
      type: a.mimeType ?? "application/octet-stream",
    }));
    await doUploadPack(files);
  };

  const callColor = callParticipants.length > 0 || inThisCall ? theme.colors.online : userId == null ? theme.colors.inkMuted : theme.colors.ink;
  const onCallPress = () => {
    // Живой созвон → мгновенно подключаемся (или разворачиваем свой);
    // созвона нет → обычный дозвон (только ЛС).
    if (inThisCall) call.expand();
    else if (callParticipants.length > 0) call.joinOngoing(Number(chatId), name);
    else if (userId != null) call.startCall(Number(chatId), name, [userId]);
  };
  const v2Sub = someoneTyping
    ? "печатает…"
    : isNotes
      ? "личные заметки и напоминания"
      : isGroup
        ? `${members.length || "…"} участников${callParticipants.length ? ` · ${callParticipants.length} в созвоне` : ""}`
        : userId != null
          ? peerOnline ? "в сети" : `был(а) ${formatLastSeen(peerLastSeen)}`
          : null;

  const showPins = () => {
    const top = pins[0];
    if (Platform.OS === "web") window.alert(`📌 ${top.sender_username}: ${top.content ?? top.file_name ?? ""}`);
    else Alert.alert(`📌 Закреплено (${pins.length})`,
      pins.map((pn) => `• ${pn.sender_username}: ${pinPreview(pn).slice(0, 80)}`).join("\n"),
      pins.length === 1
        ? [{ text: "Открепить", onPress: () => togglePin(pins[0].message_id), style: "destructive" }, { text: "Ок" }]
        : [{ text: "Ок" }]);
  };

  return (
    <ScreenContainer>
      {v2 ? (
        <V2ChatHeader
          t={t2}
          name={name}
          avatarUrl={avatarUrl}
          kind={isNotes ? "notes" : isGroup ? "group" : "user"}
          online={!isNotes && !isGroup && peerOnline}
          sub={v2Sub}
          subColor={someoneTyping ? t2.accent : !isGroup && !isNotes && peerOnline ? t2.success : undefined}
          onBack={() => navigation.goBack()}
          onOpenInfo={isNotes ? undefined : () => { if (isGroup) navigation.navigate("ChatInfo", { chatId }); else if (userId != null) navigation.navigate("OtherProfile", { userId }); }}
          onSearch={() => navigation.navigate("MessageSearch", { chatId, chatName: name })}
          muted={muted}
          onToggleMute={toggleMute}
          onPoker={isNotes ? undefined : () => navigation.navigate("Poker", { chatId, chatName: name })}
          callColor={callColor}
          callDisabled={isNotes || (userId == null && callParticipants.length === 0 && !inThisCall)}
          onCall={onCallPress}
        />
      ) : (
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 10,
          paddingHorizontal: 8,
          paddingVertical: 8,
          borderBottomWidth: 1,
          borderBottomColor: theme.colors.border,
          backgroundColor: theme.colors.bg,
        }}
      >
        <IconBtn onPress={() => navigation.goBack()}>
          <ChevronLeftIcon color={theme.colors.ink} />
        </IconBtn>
        <Pressable
          style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 10 }}
          onPress={() => {
            if (isNotes) return; // «Заметки»: инфо-экранов у чата с собой нет
            if (isGroup) navigation.navigate("ChatInfo", { chatId });
            else if (userId != null) navigation.navigate("OtherProfile", { userId });
          }}
        >
          <Avatar letter={(name[0] ?? "?").toUpperCase()} size={36} bg="#ef5350" uri={avatarUrl} />
          <View style={{ flex: 1 }}>
            <Text
              style={{
                fontFamily: theme.fonts.mono,
                fontWeight: "700",
                fontSize: 14,
                color: theme.colors.ink,
              }}
            >
              {name}
            </Text>
            {someoneTyping ? (
              <Text
                style={{
                  fontFamily: theme.fonts.mono,
                  fontSize: 10.5,
                  color: theme.colors.accent,
                  fontStyle: "italic",
                  marginTop: 1,
                }}
              >
                {theme.decorate ? "> печатает…" : "печатает…"}
              </Text>
            ) : userId != null ? (
              <Text
                style={{
                  fontFamily: theme.fonts.mono,
                  fontSize: 10.5,
                  color: peerOnline ? theme.colors.online : theme.colors.inkMuted,
                  marginTop: 1,
                }}
              >
                {peerOnline
                  ? theme.decorate
                    ? "● в сети"
                    : "в сети"
                  : `был(а) ${formatLastSeen(peerLastSeen)}`}
              </Text>
            ) : null}
          </View>
        </Pressable>
        <IconBtn onPress={() => navigation.navigate("MessageSearch", { chatId, chatName: name })}>
          <SearchIcon color={theme.colors.ink} />
        </IconBtn>
        <IconBtn onPress={toggleMute}>
          <Text style={{ fontSize: 18, opacity: muted ? 0.55 : 1 }}>{muted ? "🔕" : "🔔"}</Text>
        </IconBtn>
        {!isNotes && (
          <IconBtn onPress={() => navigation.navigate("Poker", { chatId, chatName: name })}>
            <Text style={{ fontSize: 18 }}>🎴</Text>
          </IconBtn>
        )}
        <IconBtn
          label="Позвонить"
          disabled={isNotes || (userId == null && callParticipants.length === 0 && !inThisCall)}
          onPress={() => {
            // Живой созвон → мгновенно подключаемся (или разворачиваем свой);
            // созвона нет → обычный дозвон (только ЛС).
            if (inThisCall) call.expand();
            else if (callParticipants.length > 0) call.joinOngoing(Number(chatId), name);
            else if (userId != null) call.startCall(Number(chatId), name, [userId]);
          }}
        >
          <PhoneIcon color={callColor} />
        </IconBtn>
      </View>
      )}

      {/* Плашка идущего созвона: имена участников, тап — войти/вернуться */}
      {callParticipants.length > 0 && v2 && (
        <V2LiveBar t={t2} names={callNamesLine} count={callParticipants.length} inThisCall={inThisCall}
          onPress={() => (inThisCall ? call.expand() : call.joinOngoing(Number(chatId), name))} />
      )}
      {callParticipants.length > 0 && !v2 && (
        <Pressable
          onPress={() => (inThisCall ? call.expand() : call.joinOngoing(Number(chatId), name))}
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 8,
            paddingHorizontal: 14,
            paddingVertical: 7,
            backgroundColor: "rgba(80,200,120,0.14)",
            borderBottomWidth: 1,
            borderBottomColor: theme.colors.border,
          }}
        >
          <PhoneIcon color={theme.colors.online} size={14} />
          <Text
            numberOfLines={1}
            style={{ flex: 1, fontFamily: theme.fonts.mono, fontSize: 12, color: theme.colors.ink }}
          >
            В созвоне: {callNamesLine}
          </Text>
          <Text style={{ fontFamily: theme.fonts.mono, fontSize: 12, fontWeight: "700", color: theme.colors.online }}>
            {inThisCall ? "вернуться" : "войти →"}
          </Text>
        </Pressable>
      )}

      {pins.length > 0 && v2 ? (
        <V2PinBar t={t2} count={pins.length} author={pins[0].sender_username} preview={pinPreview(pins[0])} onPress={showPins} />
      ) : null}
      {pins.length > 0 && !v2 ? (
        <Pressable
          onPress={showPins}
          style={{
            flexDirection: "row", alignItems: "center", gap: 7,
            paddingHorizontal: 12, paddingVertical: 6,
            backgroundColor: theme.colors.bgElev,
            borderBottomWidth: 1, borderBottomColor: theme.colors.border,
          }}
        >
          <Text style={{ fontSize: 12 }}>📌</Text>
          <Text numberOfLines={1} style={{ flex: 1, fontFamily: theme.fonts.mono, fontSize: 11.5, color: theme.colors.inkDim }}>
            <Text style={{ color: theme.colors.inkMuted }}>{pins[0].sender_username}: </Text>
            {pinPreview(pins[0])}
          </Text>
          {pins.length > 1 ? (
            <Text style={{ fontFamily: theme.fonts.mono, fontSize: 10.5, color: theme.colors.inkMuted }}>+{pins.length - 1}</Text>
          ) : null}
        </Pressable>
      ) : null}
      <ScrollView
        ref={scrollRef}
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingVertical: 8 }}
        scrollEventThrottle={16}
        maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
        onLayout={() => {
          // окно ленты в координатах экрана — активный кружок меряет по нему видимость
          const sv = scrollRef.current as unknown as { getNativeScrollRef?: () => unknown; measureInWindow?: unknown } | null;
          const node = (sv?.getNativeScrollRef?.() ?? sv) as { measureInWindow?: (cb: (x: number, y: number, w: number, h: number) => void) => void } | null;
          node?.measureInWindow?.((_x, y, _w, h) => setCircleViewport(y, y + h));
        }}
        onScroll={(e) => {
          noteCircleScroll();
          // Near the top → page in older history. maintainVisibleContentPosition
          // keeps the visible messages from jumping when we prepend.
          if (e.nativeEvent.contentOffset.y <= 40 && hasMore && !loading) {
            loadMore();
          }
        }}
      >
        {loading && messages.length > 0 ? (
          <View style={{ paddingVertical: 10, alignItems: "center" }}>
            <ActivityIndicator size="small" color={theme.colors.accent} />
          </View>
        ) : null}
        {loading && messages.length === 0 ? (
          <View style={{ paddingVertical: 40, alignItems: "center" }}>
            <ActivityIndicator color={theme.colors.accent} />
          </View>
        ) : null}
        {error ? (
          <View style={{ padding: 24, alignItems: "center" }}>
            <Text
              style={{
                fontFamily: theme.fonts.mono,
                color: theme.colors.danger,
                fontSize: 12,
                textAlign: "center",
              }}
            >
              {theme.decorate ? `! ${error}` : error}
            </Text>
          </View>
        ) : null}
        {messages.length === 0 && !loading && !error ? (
          <View style={{ paddingVertical: 60, alignItems: "center" }}>
            <Text
              style={{
                fontFamily: theme.fonts.mono,
                color: theme.colors.inkMuted,
                fontSize: 11,
              }}
            >
              {theme.decorate ? "// пока пусто" : "Сообщений пока нет"}
            </Text>
          </View>
        ) : null}
        {messages.map((m, i) => {
          const mine = m.sender_id === user?.id;
          const showSender = isGroup && !mine && (i === 0 || messages[i - 1].sender_id !== m.sender_id);
          // v2: первое в серии автора — другой автор, пауза > 5 мин или
          // перед ним карточка (аватар и ник только у первого)
          const prev = i > 0 ? messages[i - 1] : null;
          const first = !prev || prev.sender_id !== m.sender_id
            || new Date(m.created_at).getTime() - new Date(prev.created_at).getTime() > 5 * 60 * 1000
            || !!(prev.content && /^\/(quest_card|poll|poker_table|call_record|reminder|dota_call)/.test(prev.content));
          const senderMember = members.find((mm) => mm.id === m.sender_id);
          const pokerMatch = m.content?.match(/^\/poker_table (\d+)$/);
          if (pokerMatch) {
            return (
              <PokerInviteCard
                key={m.id}
                theme={theme}
                tableId={Number(pokerMatch[1])}
                mine={mine}
                onOpen={() => navigation.navigate("Poker", { chatId, chatName: name })}
              />
            );
          }
          // Карточка напоминания — только в «Заметках» (анти-спуф: в чужих
          // чатах маркер остаётся обычным текстом).
          if (isNotes && m.content?.startsWith("/reminder ")) {
            let rp: { id: number; text: string; remind_at: string; fired?: boolean } | null = null;
            try {
              rp = JSON.parse(m.content.slice(10));
            } catch {
              /* покажем как текст */
            }
            if (rp) {
              return <ReminderCardMobile key={m.id} theme={theme} mine={mine} payload={rp} />;
            }
          }
          const callMatch = m.content?.match(/^\/call_record (completed|missed|declined|cancelled)\|(\d+)\|(\d+)\|(\d+)$/);
          if (callMatch) {
            return (
              <CallRecordCard
                key={m.id}
                theme={theme}
                mine={mine}
                kind={callMatch[1] as "completed" | "missed" | "declined" | "cancelled"}
                durationSec={Number(callMatch[2])}
                participants={Number(callMatch[3])}
                initiatorId={Number(callMatch[4])}
                meId={user?.id ?? -1}
              />
            );
          }
          const pollMatch = m.content?.match(/^\/poll (\d+)$/);
          if (pollMatch) {
            const pid = Number(pollMatch[1]);
            return (
              <PollCardMobile
                key={m.id}
                theme={theme}
                mine={mine}
                poll={polls[pid]}
                pollId={pid}
                chatId={Number(chatId)}
                meId={user?.id ?? -1}
                onNeedLoad={loadPoll}
                onChanged={(pl) => setPolls((prev) => ({ ...prev, [pl.id]: pl }))}
              />
            );
          }
          if (m.content?.startsWith("/quest_card ")) {
            let qp: any = null;
            try { qp = JSON.parse(m.content.slice(12)); } catch { /* покажем как текст */ }
            if (qp) {
              return <QuestCardMobile key={m.id} theme={theme} mine={mine} payload={qp} />;
            }
          }
          const audio = isAudio(m.file_url) ? fileUrl(m.file_url) : null;
          // Кружок — по имени файла (circle_<ts>.mp4|webm), раньше видео
          const circle = !audio && isCircleName(m.file_name) && m.file_url ? fileUrl(m.file_url) : null;
          const video = !audio && !circle && isVideo(m.file_url) ? fileUrl(m.file_url) : null;
          const img = !audio && !video && !circle && isImage(m.file_url) ? fileUrl(m.file_url) : null;
          const text = m.content ?? (m.file_url && !img && !audio && !video && !circle ? `📎 ${m.file_name ?? "файл"}` : "");
          const isHighlighted = highlightMsgId === m.id;
          return (
            <SwipeableMessage key={m.id} onReply={() => beginReply(m)}>
            <Pressable
              onLayout={(e) => messageOffsets.current.set(m.id, e.nativeEvent.layout.y)}
              onPress={() => {
                // Двойной тап — сердечко; одиночный ничего не делает,
                // так что задержек и конфликтов с лонг-прессом нет
                const now = Date.now();
                if (lastTapRef.current.id === m.id && now - lastTapRef.current.ts < 300) {
                  lastTapRef.current = { id: 0, ts: 0 };
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                  toggleReaction(m.id, "❤️");
                } else {
                  lastTapRef.current = { id: m.id, ts: now };
                }
              }}
              onLongPress={() => {
                Haptics.selectionAsync().catch(() => {});
                setReactionFor(m.id);
              }}
              delayLongPress={250}
              style={
                isHighlighted
                  ? { backgroundColor: theme.colors.accent + "22", borderRadius: theme.radius.md }
                  : undefined
              }
            >
{v2 ? (
              <V2Bubble
                t={t2}
                mine={mine}
                first={first}
                senderName={m.sender_username}
                senderAvatar={m.sender_avatar}
                senderUser={senderMember}
                onPressSender={!mine && !isNotes ? () => navigation.navigate("OtherProfile", { userId: m.sender_id }) : undefined}
                mentionNames={mentionNames}
                highlight={!mine && Array.isArray(m.mentions) && user != null && m.mentions.includes(user.id)}
                text={text}
                imageUri={img}
                bare={!!circle && !text}
                media={
                  circle ? <CircleMessage id={String(m.id)} chatId={Number(chatId)} uri={circle} poster={fileUrl(m.poster_url)} expired={!!m.file_expired} mine={mine} />
                    : audio ? <VoiceMessage uri={audio} mine={mine} />
                    : video ? (
                      <VideoMessage
                        name={m.file_name}
                        mine={mine}
                        onOpen={() => navigation.navigate("MediaViewer", { url: video, video: true })}
                      />
                    ) : undefined
                }
                onPressImage={() => img && navigation.navigate("MediaViewer", { url: img })}
                ts={formatTs(m.created_at)}
                edited={m.is_edited}
                reply={
                  m.reply_to_id && m.reply_to_username
                    ? { author: m.reply_to_username, text: m.reply_to_content ?? "…" }
                    : null
                }
                status={mine ? (peerLastRead >= m.id ? "read" : "delivered") : undefined}
              >
                <ReactionChips
                  reactions={m.reactions ?? []}
                  myId={user?.id}
                  onToggle={(emoji) => toggleReaction(m.id, emoji)}
                  theme={theme}
                />
              </V2Bubble>
              ) : (
              <Bubble
                mine={mine}
                senderName={showSender ? m.sender_username : undefined}
                mentionNames={mentionNames}
                highlight={!mine && Array.isArray(m.mentions) && user != null && m.mentions.includes(user.id)}
                text={text}
                imageUri={img}
                bare={!!circle && !text}
                media={
                  circle ? <CircleMessage id={String(m.id)} chatId={Number(chatId)} uri={circle} poster={fileUrl(m.poster_url)} expired={!!m.file_expired} mine={mine} />
                    : audio ? <VoiceMessage uri={audio} mine={mine} />
                    : video ? (
                      <VideoMessage
                        name={m.file_name}
                        mine={mine}
                        onOpen={() => navigation.navigate("MediaViewer", { url: video, video: true })}
                      />
                    ) : undefined
                }
                onPressImage={() => img && navigation.navigate("MediaViewer", { url: img })}
                ts={formatTs(m.created_at)}
                edited={m.is_edited}
                reply={
                  m.reply_to_id && m.reply_to_username
                    ? { author: m.reply_to_username, text: m.reply_to_content ? markerPreview(m.reply_to_content) ?? m.reply_to_content : "…" }
                    : null
                }
                status={mine ? (peerLastRead >= m.id ? "read" : "delivered") : undefined}
              >
                <ReactionChips
                  reactions={m.reactions ?? []}
                  myId={user?.id}
                  onToggle={(emoji) => toggleReaction(m.id, emoji)}
                  theme={theme}
                />
              </Bubble>
              )}
            </Pressable>
            </SwipeableMessage>
          );
        })}
      </ScrollView>

      {/* Меню сообщения — нижним шитом поверх экрана: инлайн-вариант у
          нижних сообщений уезжал за край и его приходилось доскролливать */}
      {(() => {
        const rxMsg = reactionFor != null ? messages.find((mm) => mm.id === reactionFor) : undefined;
        const rxMine = rxMsg?.sender_id === user?.id;
        return (
          <Modal
            visible={!!rxMsg}
            transparent
            animationType="fade"
            onRequestClose={() => setReactionFor(null)}
          >
            <Pressable
              onPress={() => setReactionFor(null)}
              style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.45)", justifyContent: "flex-end" }}
            >
              {rxMsg ? (
                <Pressable
                  onPress={() => {}}
                  style={{
                    backgroundColor: theme.colors.bgElev,
                    borderTopLeftRadius: 14,
                    borderTopRightRadius: 14,
                    borderWidth: 1,
                    borderColor: theme.colors.border,
                    paddingHorizontal: 14,
                    paddingTop: 12,
                    paddingBottom: 28,
                  }}
                >
                  <Text
                    numberOfLines={1}
                    style={{ fontFamily: theme.fonts.mono, fontSize: 11, color: theme.colors.inkMuted, marginBottom: 8 }}
                  >
                    {rxMsg.sender_username}: {rxMsg.content ?? (rxMsg.file_name ? `📎 ${rxMsg.file_name}` : "…")}
                  </Text>
                  <ReactionPicker
                    mine={rxMine}
                    theme={theme}
                    canCopy={!!rxMsg.content}
                    canEdit={rxMine && !!rxMsg.content}
                    onCopy={() => copyMessage(rxMsg.content ?? "")}
                    onReply={() => beginReply(rxMsg)}
                    onForward={() => beginForward(rxMsg)}
                    onPin={isNotes ? undefined : () => { togglePin(rxMsg.id); setReactionFor(null); }}
                    pinned={pins.some((pn) => pn.message_id === rxMsg.id)}
                    onEdit={() => beginEdit(rxMsg)}
                    onDelete={() => deleteMessage(rxMsg.id)}
                    onPick={(emoji) => {
                      toggleReaction(rxMsg.id, emoji);
                      setReactionFor(null);
                    }}
                  />
                </Pressable>
              ) : null}
            </Pressable>
          </Modal>
        );
      })()}

      {/* Клавиатуру объезжает не этот экран, а корень приложения
          (components/KeyboardInset.tsx): с SDK 57 edge-to-edge включён
          принудительно, окно под клавиатуру не ужимается, а штатный
          KeyboardAvoidingView на Android получает от RN неверную координату
          клавиатуры и отступа не даёт — поле ввода накрывало целиком. */}
      {v2 ? (
      <View style={{ borderTopWidth: 1, borderTopColor: t2.border, backgroundColor: t2.bgHeader }}>
        {isChannelLocked ? (
          <View style={{ paddingHorizontal: 16, paddingVertical: 14, alignItems: "center" }}>
            <Text style={{ fontFamily: t2.monoFont, fontSize: 12, color: t2.textMuted }}>
              {t2.mono ? "// канал · пишет только создатель" : "🔒 Канал — пишет только создатель"}
            </Text>
          </View>
        ) : (
          <>
            {recError ? (
              <V2Notice t={t2} color={t2.danger} onPress={() => setRecError(null)}>микрофон: {recError} (нажми, чтобы скрыть)</V2Notice>
            ) : null}
            {recording ? <V2Notice t={t2} color={t2.danger}>Идёт запись… ➤ отправить · ✕ отмена</V2Notice> : null}
            {attachOpen ? (
              <V2AttachChips t={t2} items={[
                { icon: "image", label: "Фото/видео", onPress: pickPhoto },
                { icon: "cam", label: "Камера", onPress: takePhoto },
                { icon: "clip", label: "Файл", onPress: pickFile },
                ...(!isNotes ? [{ icon: "poll" as const, label: "Опрос", onPress: () => { setAttachOpen(false); setShowPollModal(true); } }] : []),
              ]} />
            ) : null}
            {(replyTo || editing) && !recording ? (
              <V2ComposeContext
                t={t2}
                title={editing ? "Редактирование" : `Ответ · ${replyTo?.sender_username ?? ""}`}
                text={editing ? editing.content ?? "" : replyTo?.content ? markerPreview(replyTo.content) ?? replyTo.content : replyTo?.file_name ? `📎 ${replyTo.file_name}` : "…"}
                onCancel={cancelCompose}
              />
            ) : null}
            {mentionItems.length > 0 ? <V2MentionChips t={t2} items={mentionItems} onPick={insertMention} /> : null}
            <V2Composer
              t={t2}
              draft={draft}
              onChangeText={onDraftChange}
              attachOpen={attachOpen}
              onToggleAttach={() => setAttachOpen((v) => !v)}
              uploading={uploading}
              recording={recording}
              onStopRecording={(send) => stopRecording(send)}
              onStartRecording={startRecording}
              onCircle={openCircle}
              onSend={send}
              isNotes={!!isNotes}
              onReminder={() => setShowReminderSheet(true)}
            />
          </>
        )}
      </View>
      ) : (
      <View>
        {isChannelLocked ? (
          <View
            style={{
              paddingHorizontal: 16,
              paddingVertical: 14,
              borderTopWidth: 1,
              borderTopColor: theme.colors.border,
              backgroundColor: theme.colors.bgElev,
              alignItems: "center",
            }}
          >
            <Text style={{ fontFamily: theme.fonts.mono, fontSize: 12, color: theme.colors.inkMuted }}>
              {theme.decorate ? "// канал · пишет только создатель" : "🔒 Канал — пишет только создатель"}
            </Text>
          </View>
        ) : (
          <>
        {recError ? (
          <Pressable
            onPress={() => setRecError(null)}
            style={{
              paddingHorizontal: 14,
              paddingVertical: 8,
              backgroundColor: theme.colors.danger + "22",
              borderTopWidth: 1,
              borderTopColor: theme.colors.danger,
            }}
          >
            <Text style={{ fontFamily: theme.fonts.mono, fontSize: 11, color: theme.colors.danger }}>
              микрофон: {recError} (нажми чтобы скрыть)
            </Text>
          </Pressable>
        ) : null}
        {recording ? (
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 8,
              paddingHorizontal: 14,
              paddingVertical: 8,
              backgroundColor: theme.colors.danger + "22",
              borderTopWidth: 1,
              borderTopColor: theme.colors.danger,
            }}
          >
            <View
              style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: theme.colors.danger }}
            />
            <Text style={{ fontFamily: theme.fonts.mono, fontSize: 12, color: theme.colors.ink }}>
              Идёт запись… ➤ отправить · ✕ отмена
            </Text>
          </View>
        ) : null}
        {attachOpen ? (
          <View
            style={{
              flexDirection: "row",
              gap: 10,
              paddingHorizontal: 12,
              paddingVertical: 10,
              borderTopWidth: 1,
              borderTopColor: theme.colors.border,
              backgroundColor: theme.colors.bgElev,
            }}
          >
            <AttachOption label="Фото/видео" onPress={pickPhoto} theme={theme} />
            <AttachOption label="Камера" onPress={takePhoto} theme={theme} />
            <AttachOption label="Файл" onPress={pickFile} theme={theme} />
            {!isNotes ? (
              <AttachOption label="Опрос" onPress={() => { setAttachOpen(false); setShowPollModal(true); }} theme={theme} />
            ) : null}
          </View>
        ) : null}
        {(replyTo || editing) && !recording ? (
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 8,
              paddingHorizontal: 14,
              paddingVertical: 8,
              borderTopWidth: 1,
              borderTopColor: theme.colors.border,
              backgroundColor: theme.colors.bgElev,
            }}
          >
            <View style={{ width: 3, alignSelf: "stretch", backgroundColor: theme.colors.accent }} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={{ fontFamily: theme.fonts.mono, fontSize: 11, fontWeight: "700", color: theme.colors.accent }}>
                {editing
                  ? theme.decorate
                    ? "// редактирование"
                    : "Редактирование"
                  : `${theme.decorate ? "// ответ · " : "Ответ · "}${replyTo?.sender_username ?? ""}`}
              </Text>
              <Text
                numberOfLines={1}
                style={{ fontFamily: theme.fonts.body, fontSize: 12, color: theme.colors.inkDim, marginTop: 1 }}
              >
                {editing
                  ? editing.content ?? ""
                  : replyTo?.content
                    ? markerPreview(replyTo.content) ?? replyTo.content
                    : replyTo?.file_name ? `📎 ${replyTo.file_name}` : "…"}
              </Text>
            </View>
            <Pressable onPress={cancelCompose} hitSlop={8}>
              <Text style={{ color: theme.colors.inkMuted, fontSize: 18 }}>×</Text>
            </Pressable>
          </View>
        ) : null}
        {mentionItems.length > 0 ? (
          <View accessibilityLabel="Упомянуть" style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, paddingHorizontal: 10, paddingVertical: 6, borderTopWidth: 1, borderTopColor: theme.colors.border, backgroundColor: theme.colors.bgElev }}>
            {mentionItems.map((n) => (
              <Pressable key={n} onPress={() => insertMention(n)} accessibilityLabel={`Упомянуть ${n}`}
                         style={{ paddingHorizontal: 10, paddingVertical: 5, borderRadius: theme.radius.md, backgroundColor: theme.colors.bgInput, borderWidth: 1, borderColor: theme.colors.border }}>
                <Text style={{ color: theme.colors.ink, fontFamily: theme.fonts.body, fontSize: 13 }}><Text style={{ color: theme.colors.accent, fontWeight: "700" }}>@</Text>{n}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}
        <View
          style={{
            flexDirection: "row",
            alignItems: "flex-end",
            gap: 8,
            paddingHorizontal: 10,
            paddingVertical: 8,
            borderTopWidth: 1,
            borderTopColor: theme.colors.border,
            backgroundColor: theme.colors.bg,
          }}
        >
          <Pressable
            onPress={() => setAttachOpen((v) => !v)}
            disabled={uploading}
            style={{
              width: 36,
              height: 36,
              alignItems: "center",
              justifyContent: "center",
              borderRadius: theme.radius.md,
              backgroundColor: theme.colors.bgElev,
            }}
          >
            {uploading ? (
              <ActivityIndicator size="small" color={theme.colors.accent} />
            ) : (
              <Text style={{ color: theme.colors.accent, fontSize: 20, fontWeight: "700" }}>
                {attachOpen ? "×" : "+"}
              </Text>
            )}
          </Pressable>
          <View
            style={{
              flex: 1,
              backgroundColor: theme.colors.bgInput,
              borderRadius: theme.radius.md,
              borderWidth: 1,
              borderColor: theme.colors.border,
              paddingHorizontal: 12,
              paddingVertical: 8,
              maxHeight: 120,
            }}
          >
            <TextInput
              multiline
              value={draft}
              onChangeText={onDraftChange}
              placeholder={theme.decorate ? "> сообщение_" : "Сообщение"}
              placeholderTextColor={theme.colors.inkMuted}
              style={{
                color: theme.colors.ink,
                fontFamily: theme.fonts.body,
                fontSize: 14,
                padding: 0,
              }}
            />
          </View>
          {isNotes && (
            <Pressable
              onPress={() => setShowReminderSheet(true)}
              style={{
                width: 40,
                height: 40,
                borderRadius: theme.radius.md,
                backgroundColor: theme.colors.bgElev,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Text style={{ fontSize: 18 }}>⏰</Text>
            </Pressable>
          )}
          {recording ? (
            <>
              <Pressable
                onPress={() => stopRecording(false)}
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: theme.radius.md,
                  backgroundColor: theme.colors.bgElev,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text style={{ color: theme.colors.danger, fontSize: 18, fontWeight: "700" }}>×</Text>
              </Pressable>
              <Pressable
                onPress={() => stopRecording(true)}
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: theme.radius.md,
                  backgroundColor: theme.colors.accent,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <SendIcon color={theme.colors.accentText} />
              </Pressable>
            </>
          ) : draft.trim() ? (
            <Pressable
              onPress={send}
              accessibilityLabel="Отправить"
              style={{
                width: 40,
                height: 40,
                borderRadius: theme.radius.md,
                backgroundColor: theme.colors.accent,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <SendIcon color={theme.colors.accentText} />
            </Pressable>
          ) : (
            <>
            <Pressable
              onPress={openCircle}
              accessibilityLabel="Кружок"
              style={{
                width: 40,
                height: 40,
                borderRadius: theme.radius.md,
                backgroundColor: theme.colors.bgElev,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Icon name="circle-video" size={20} color={theme.colors.ink} />
            </Pressable>
            <Pressable
              onPress={startRecording}
              accessibilityLabel="Голосовое"
              style={{
                width: 40,
                height: 40,
                borderRadius: theme.radius.md,
                backgroundColor: theme.colors.bgElev,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Text style={{ fontSize: 18 }}>🎤</Text>
            </Pressable>
            </>
          )}
        </View>
          </>
        )}
      </View>
      )}

      <Modal
        visible={!!forwardMsg}
        transparent
        animationType="fade"
        onRequestClose={() => setForwardMsg(null)}
      >
        <Pressable
          onPress={() => setForwardMsg(null)}
          style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.6)", justifyContent: "center", padding: 24 }}
        >
          <Pressable
            onPress={() => {}}
            style={{
              backgroundColor: theme.colors.bg,
              borderRadius: theme.radius.lg,
              borderWidth: 1,
              borderColor: theme.colors.border,
              maxHeight: "70%",
              overflow: "hidden",
            }}
          >
            <Text
              style={{
                fontFamily: theme.fonts.mono,
                fontSize: 14,
                fontWeight: "700",
                color: theme.colors.ink,
                padding: 14,
                paddingBottom: forwardMsg?.content ? 4 : 10,
              }}
            >
              {theme.decorate ? "// переслать" : "Переслать"}
            </Text>
            {forwardMsg?.content ? (
              <Text
                numberOfLines={1}
                style={{
                  fontFamily: theme.fonts.body,
                  fontSize: 12,
                  color: theme.colors.inkMuted,
                  paddingHorizontal: 14,
                  paddingBottom: 8,
                }}
              >
                «{markerPreview(forwardMsg.content) ?? forwardMsg.content}»
              </Text>
            ) : null}
            <ScrollView>
              {forwardChats
                .filter((c) => String(c.id) !== chatId)
                .map((c) => {
                  const other = c.is_group ? null : c.members.find((mm) => mm.id !== user?.id);
                  const fname = c.is_group ? c.name ?? "Группа" : other?.username ?? "Личка";
                  const favatar = c.is_group ? c.avatar_url ?? null : other?.avatar_url ?? null;
                  return (
                    <Pressable
                      key={c.id}
                      onPress={() => doForward(c)}
                      style={({ pressed }) => ({
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 12,
                        paddingHorizontal: 14,
                        paddingVertical: 10,
                        backgroundColor: pressed ? theme.colors.bgElev : "transparent",
                      })}
                    >
                      <Avatar
                        letter={(fname[0] ?? "?").toUpperCase()}
                        size={36}
                        bg={fwdColorFor(c.id)}
                        uri={favatar}
                        square={c.is_group}
                      />
                      <Text
                        numberOfLines={1}
                        style={{ flex: 1, fontFamily: theme.fonts.mono, fontSize: 14, color: theme.colors.ink }}
                      >
                        {fname}
                      </Text>
                    </Pressable>
                  );
                })}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      <CircleRecorder visible={circleOpen} onCancel={() => setCircleOpen(false)} onDone={sendCircle} />
      {isNotes && (
        <ReminderSheet
          visible={showReminderSheet}
          onClose={() => setShowReminderSheet(false)}
          theme={theme}
        />
      )}
      <PollComposeMobile
        visible={showPollModal}
        theme={theme}
        onClose={() => setShowPollModal(false)}
        onCreate={async (data) => {
          const res = await pollsApi.create(Number(chatId), data);
          setPolls((prev) => ({ ...prev, [res.data.id]: res.data }));
          setShowPollModal(false);
        }}
      />
    </ScreenContainer>
  );
}

function formatTs(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getHours().toString().padStart(2, "0")}:${d.getMinutes().toString().padStart(2, "0")}`;
}

function formatLastSeen(iso: string | null): string {
  if (!iso) return "давно";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "давно";
  const diffMin = Math.floor((Date.now() - d.getTime()) / 60000);
  if (diffMin < 1) return "только что";
  if (diffMin < 60) return `${diffMin} мин назад`;
  const diffH = Math.floor(diffMin / 60);
  if (diffH < 24) return `${diffH} ч назад`;
  const diffD = Math.floor(diffH / 24);
  if (diffD < 7) return `${diffD} дн назад`;
  return `${d.getDate()}.${(d.getMonth() + 1).toString().padStart(2, "0")}`;
}

const QUICK_EMOJIS = ["👍", "❤️", "😂", "🔥", "😮", "😢"];

type ThemeT = ReturnType<typeof useTheme>;

function ReactionChips({
  reactions,
  myId,
  onToggle,
  theme,
}: {
  reactions: Array<{ emoji: string; user_id: number }>;
  myId: number | undefined;
  onToggle: (emoji: string) => void;
  theme: ThemeT;
}) {
  if (reactions.length === 0) return null;
  // Aggregate by emoji → count + whether I'm in it.
  const groups = new Map<string, { count: number; mine: boolean }>();
  reactions.forEach((r) => {
    const g = groups.get(r.emoji) ?? { count: 0, mine: false };
    g.count += 1;
    if (r.user_id === myId) g.mine = true;
    groups.set(r.emoji, g);
  });
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 4, marginTop: 4 }}>
      {[...groups.entries()].map(([emoji, g]) => (
        <Pressable
          key={emoji}
          onPress={() => onToggle(emoji)}
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 3,
            paddingHorizontal: 6,
            paddingVertical: 2,
            borderRadius: 10,
            backgroundColor: g.mine ? theme.colors.accent + "33" : "rgba(0,0,0,0.18)",
            borderWidth: 1,
            borderColor: g.mine ? theme.colors.accent : "transparent",
          }}
        >
          <Text style={{ fontSize: 12 }}>{emoji}</Text>
          <Text style={{ fontSize: 11, color: theme.colors.ink, fontFamily: theme.fonts.mono }}>
            {g.count}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

function ReactionPicker({
  mine,
  theme,
  onPick,
  canCopy,
  canEdit,
  onCopy,
  onReply,
  onForward,
  onPin,
  pinned,
  onEdit,
  onDelete,
}: {
  mine: boolean;
  theme: ThemeT;
  onPick: (emoji: string) => void;
  canCopy?: boolean;
  canEdit?: boolean;
  onCopy?: () => void;
  onReply?: () => void;
  onForward?: () => void;
  onPin?: () => void;
  pinned?: boolean;
  onEdit?: () => void;
  onDelete?: () => void;
}) {
  const chip = (label: string, onPress: (() => void) | undefined, danger?: boolean) =>
    onPress ? (
      <Pressable
        onPress={onPress}
        hitSlop={6}
        style={{
          paddingHorizontal: 10,
          paddingVertical: 6,
          borderRadius: theme.radius.sm,
          borderWidth: 1,
          borderColor: danger ? theme.colors.danger : theme.colors.border,
          backgroundColor: theme.colors.bgElevH,
        }}
      >
        <Text
          style={{
            fontFamily: theme.fonts.mono,
            fontSize: 12,
            color: danger ? theme.colors.danger : theme.colors.ink,
          }}
        >
          {label}
        </Text>
      </Pressable>
    ) : null;
  return (
    <View
      style={{
        alignSelf: mine ? "flex-end" : "flex-start",
        marginHorizontal: 14,
        marginTop: 2,
        marginBottom: 6,
        gap: 6,
      }}
    >
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 6,
          paddingHorizontal: 8,
          paddingVertical: 6,
          backgroundColor: theme.colors.bgElevH,
          borderWidth: 1,
          borderColor: theme.colors.border,
          borderRadius: 20,
        }}
      >
        {QUICK_EMOJIS.map((e) => (
          <Pressable key={e} onPress={() => onPick(e)} hitSlop={6}>
            <Text style={{ fontSize: 22 }}>{e}</Text>
          </Pressable>
        ))}
      </View>
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          gap: 6,
          justifyContent: mine ? "flex-end" : "flex-start",
        }}
      >
        {chip(theme.decorate ? "ответить" : "Ответить", onReply)}
        {chip(theme.decorate ? "переслать" : "Переслать", onForward)}
        {chip(pinned ? (theme.decorate ? "открепить" : "Открепить") : (theme.decorate ? "закрепить" : "Закрепить"), onPin)}
        {canCopy ? chip(theme.decorate ? "копир." : "Копир.", onCopy) : null}
        {canEdit ? chip(theme.decorate ? "изменить" : "Изменить", onEdit) : null}
        {mine ? chip(theme.decorate ? "удалить" : "Удалить", onDelete, true) : null}
      </View>
    </View>
  );
}

function AttachOption({
  label,
  onPress,
  theme,
}: {
  label: string;
  onPress: () => void;
  theme: ThemeT;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={{
        flex: 1,
        paddingVertical: 12,
        borderRadius: theme.radius.md,
        borderWidth: 1,
        borderColor: theme.colors.border,
        backgroundColor: theme.colors.bg,
        alignItems: "center",
      }}
    >
      <Text style={{ fontFamily: theme.fonts.mono, fontSize: 12, color: theme.colors.ink, fontWeight: "600" }}>
        {label}
      </Text>
    </Pressable>
  );
}

function PokerInviteCard({
  theme,
  tableId,
  mine,
  onOpen,
}: {
  theme: ThemeT;
  tableId: number;
  mine: boolean;
  onOpen: () => void;
}) {
  return (
    <View style={{ flexDirection: "row", justifyContent: mine ? "flex-end" : "flex-start", paddingHorizontal: 14, paddingVertical: 4 }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 10,
          maxWidth: "85%",
          padding: 10,
          borderRadius: theme.radius.bubble,
          borderWidth: 1,
          borderColor: theme.colors.accent,
          backgroundColor: theme.colors.bgElev,
        }}
      >
        <Text style={{ fontSize: 24 }}>🎴</Text>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ fontFamily: theme.fonts.mono, fontSize: 13, fontWeight: "700", color: theme.colors.ink }}>
            {theme.decorate ? `// ПОКЕР · СТОЛ #${tableId}` : `Покерный стол #${tableId}`}
          </Text>
          <Text style={{ fontFamily: theme.fonts.mono, fontSize: 11, color: theme.colors.inkDim, marginTop: 1 }}>
            {theme.decorate ? "зовут играть" : "Зовут играть в покер"}
          </Text>
        </View>
        <Pressable
          onPress={onOpen}
          style={{ paddingHorizontal: 12, paddingVertical: 8, borderRadius: theme.radius.sm, backgroundColor: theme.colors.accent }}
        >
          <Text style={{ fontFamily: theme.fonts.mono, fontSize: 12, fontWeight: "700", color: theme.colors.accentText }}>
            {theme.decorate ? "[сесть]" : "Сесть"}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

// Карточка Гандолиума ("/quest_card {json}" от поллера): закрытые задания,
// прожарки, командные, рампаги. Компакт-версия — экран компендиума пока
// только на десктопе.
function QuestCardMobile({ theme, mine, payload }: {
  theme: ThemeT;
  mine: boolean;
  payload: any;
}) {
  const BLOOD = "#ff6a5e";
  const GOLD = "#ffd24a";
  const kind: string = payload.kind || "quest";
  const special: string | undefined = payload.special;
  const isAnti = kind === "anti";
  const items: Array<{ name: string; gas: number; cat?: string }> = payload.items || [];
  // Тайные задания золотые везде, где встречаются — и в этой карточке.
  const secretCount = items.filter((it) => it.cat === "secret").length;
  const hasSecret = secretCount > 0;
  const edge = special === "rampage" ? BLOOD : special === "fullstack" ? GOLD : isAnti ? BLOOD : hasSecret ? GOLD : theme.colors.accent;
  const header = special === "rampage" ? "🚨 РАМПАГА!!!"
    : special === "fullstack" ? "🏆 СТАК ПОБЕДИЛ"
    : isAnti ? "💀 ПРОЖАРКА"
    : kind === "team" ? "🤝 КОМАНДНОЕ"
    : hasSecret && secretCount === items.length ? "🔓 ТАЙНОЕ ОТКРЫТО"
    : "⛽ ЗАДАНИЕ ЗАКРЫТО";
  const who = kind === "team"
    ? (payload.who || payload.names || []).join(" + ")
    : (payload.username || "");

  // Итоги недели (воскресная карточка)
  if (kind === "week_recap") {
    const topGas: Array<{ username: string; gas: number }> = payload.top_gas || [];
    const winrate: Array<{ username: string; wins: number; games: number; pct: number }> = payload.winrate || [];
    const grammar: { username: string; errors: number } | null = payload.grammar || null;
    const medals = ["🥇", "🥈", "🥉"];
    return (
      <View style={{ flexDirection: "row", justifyContent: mine ? "flex-end" : "flex-start", paddingHorizontal: 14, paddingVertical: 4 }}>
        <View style={{ maxWidth: "85%", padding: 10, borderRadius: theme.radius.bubble, borderWidth: 1, borderLeftWidth: 3, borderColor: theme.colors.accent, backgroundColor: theme.colors.bgElev }}>
          <Text style={{ fontFamily: theme.fonts.mono, fontSize: 12, fontWeight: "800", color: theme.colors.accent, letterSpacing: 0.5 }}>
            📅 ИТОГИ НЕДЕЛИ
          </Text>
          <Text style={{ fontFamily: theme.fonts.mono, fontSize: 11, color: theme.colors.inkDim, marginTop: 1 }}>
            {payload.week_label}
          </Text>
          {topGas.map((r, i) => (
            <View key={i} style={{ flexDirection: "row", justifyContent: "space-between", gap: 12, marginTop: i === 0 ? 6 : 3 }}>
              <Text style={{ fontFamily: theme.fonts.mono, fontSize: 12.5, fontWeight: "700", color: theme.colors.ink }}>
                {medals[i] || `${i + 1}.`} {r.username}
              </Text>
              <Text style={{ fontFamily: theme.fonts.mono, fontSize: 12, fontWeight: "800", color: theme.colors.accent }}>
                +{r.gas} ⛽
              </Text>
            </View>
          ))}
          {winrate.length ? (
            <Text style={{ fontFamily: theme.fonts.mono, fontSize: 10.5, color: theme.colors.inkMuted, marginTop: 6 }}>
              🎯 {winrate.map((w) => `${w.username} ${w.pct}% (${w.wins}/${w.games})`).join(" · ")}
            </Text>
          ) : null}
          {grammar ? (
            <Text style={{ fontFamily: theme.fonts.mono, fontSize: 10.5, color: theme.colors.inkMuted, marginTop: 4 }}>
              📖 Граммар-наци недели отмечает: {grammar.username} — {grammar.errors} очепяток
            </Text>
          ) : null}
        </View>
      </View>
    );
  }

  // Ставки рассудились: итоги по одной катке (зеркало десктопной)
  if (kind === "bet_result") {
    const m = payload.match || {};
    const bitems: Array<{ bettor: string; label: string; outcome: string; delta: number; stake: number }> =
      payload.items || [];
    const oColor = (o: string) => (o === "won" ? "#57f287" : o === "lost" ? BLOOD : theme.colors.inkMuted);
    const oText = (it: any) =>
      it.outcome === "won" ? `✅ +${it.delta}⛽` : it.outcome === "lost" ? `❌ -${it.stake}⛽` : "↩ возврат";
    return (
      <View style={{ flexDirection: "row", justifyContent: mine ? "flex-end" : "flex-start", paddingHorizontal: 14, paddingVertical: 4 }}>
        <View
          style={{
            maxWidth: "85%",
            padding: 10,
            borderRadius: theme.radius.bubble,
            borderWidth: 1,
            borderLeftWidth: 3,
            borderColor: theme.colors.accent,
            backgroundColor: theme.colors.bgElev,
          }}
        >
          <Text style={{ fontFamily: theme.fonts.mono, fontSize: 12, fontWeight: "800", color: theme.colors.accent, letterSpacing: 0.5 }}>
            🎲 СТАВКИ РАССУЖЕНЫ
          </Text>
          <Text style={{ fontFamily: theme.fonts.mono, fontSize: 11, color: theme.colors.inkDim, marginTop: 1 }}>
            катка {payload.target}: {m.is_win ? "победа" : "поражение"} · {m.kills}/{m.deaths}/{m.assists}
          </Text>
          {bitems.map((it, i) => (
            <View key={i} style={{ flexDirection: "row", justifyContent: "space-between", gap: 12, marginTop: i === 0 ? 6 : 3 }}>
              <Text numberOfLines={1} style={{ fontFamily: theme.fonts.mono, fontSize: 12, fontWeight: "700", color: theme.colors.ink, flexShrink: 1 }}>
                {it.bettor}: {it.label}
              </Text>
              <Text style={{ fontFamily: theme.fonts.mono, fontSize: 11.5, fontWeight: "800", color: oColor(it.outcome) }}>
                {oText(it)}
              </Text>
            </View>
          ))}
        </View>
      </View>
    );
  }

  // Финал сезона: карточка-подиум 🥇🥈🥉 (зеркало десктопной)
  if (kind === "season_final") {
    const podium: Array<{ place: number; username: string; gas: number; level: number }> = payload.podium || [];
    const placeColor = (pl: number) => (pl === 1 ? GOLD : pl === 2 ? "#c0c6cf" : "#cd7f32");
    return (
      <View style={{ flexDirection: "row", justifyContent: mine ? "flex-end" : "flex-start", paddingHorizontal: 14, paddingVertical: 4 }}>
        <View
          style={{
            maxWidth: "85%",
            padding: 10,
            borderRadius: theme.radius.bubble,
            borderWidth: 1,
            borderLeftWidth: 3,
            borderColor: GOLD,
            backgroundColor: theme.colors.bgElev,
          }}
        >
          <Text style={{ fontFamily: theme.fonts.mono, fontSize: 12, fontWeight: "800", color: GOLD, letterSpacing: 0.5 }}>
            🏆 ИТОГИ СЕЗОНА{payload.theme === "halloween" ? " 🎃" : payload.theme === "nonut" ? " 🍆" : payload.theme === "xmas" ? " 🎄" : payload.theme === "newyear" ? " 🎆" : ""}
          </Text>
          <Text style={{ fontFamily: theme.fonts.mono, fontSize: 11, color: theme.colors.inkDim, marginTop: 1 }}>
            Сезон {payload.season_name || payload.season} закрыт · игроков: {payload.players ?? podium.length}
          </Text>
          {podium.map((pl) => (
            <View key={pl.place} style={{ flexDirection: "row", justifyContent: "space-between", gap: 12, marginTop: pl.place === 1 ? 6 : 4 }}>
              <Text style={{ fontFamily: theme.fonts.mono, fontSize: pl.place === 1 ? 13.5 : 12.5, fontWeight: "800", color: placeColor(pl.place), flexShrink: 1 }} numberOfLines={1}>
                {pl.place === 1 ? "🥇" : pl.place === 2 ? "🥈" : "🥉"} {pl.username}
              </Text>
              <Text style={{ fontFamily: theme.fonts.mono, fontSize: 12, fontWeight: "800", color: theme.colors.accent }}>
                {pl.gas} ⛽ · ур.{pl.level}
              </Text>
            </View>
          ))}
          {payload.prize?.title ? (
            <Text style={{ fontFamily: theme.fonts.mono, fontSize: 12, fontWeight: "800", color: GOLD, marginTop: 6 }}>
              🎁 Приз сезона: {payload.prize.title}
              <Text style={{ fontWeight: "500", color: theme.colors.inkDim }}> — достаётся {payload.prize.winner}</Text>
            </Text>
          ) : null}
          <Text style={{ fontFamily: theme.fonts.mono, fontSize: 10.5, color: theme.colors.inkMuted, marginTop: 6 }}>
            Подиум получил рамки · чемпион — титул «Чемпион {payload.season_name || ""}» · архив — в Гандолиуме
          </Text>
        </View>
      </View>
    );
  }

  return (
    <View style={{ flexDirection: "row", justifyContent: mine ? "flex-end" : "flex-start", paddingHorizontal: 14, paddingVertical: 4 }}>
      <View
        style={{
          maxWidth: "85%",
          padding: 10,
          borderRadius: theme.radius.bubble,
          borderWidth: 1,
          borderLeftWidth: 3,
          borderColor: edge,
          backgroundColor: theme.colors.bgElev,
        }}
      >
        <Text style={{ fontFamily: theme.fonts.mono, fontSize: 12, fontWeight: "800", color: edge, letterSpacing: 0.5 }}>
          {header}
        </Text>
        {!!who && (
          <Text style={{ fontFamily: theme.fonts.mono, fontSize: 11, color: theme.colors.inkDim, marginTop: 1 }}>
            {who}
          </Text>
        )}
        {items.map((it, i) => {
          const secret = it.cat === "secret";
          return (
            <View key={i} style={{ flexDirection: "row", justifyContent: "space-between", gap: 12, marginTop: i === 0 ? 6 : 3 }}>
              <Text style={{ fontFamily: theme.fonts.mono, fontSize: 13, fontWeight: "700", color: secret ? GOLD : theme.colors.ink, flexShrink: 1 }}>
                {secret ? "🔓 " : ""}{it.name}
              </Text>
              <Text style={{ fontFamily: theme.fonts.mono, fontSize: 12, fontWeight: "800", color: isAnti ? BLOOD : secret ? GOLD : theme.colors.accent }}>
                {it.gas < 0 ? "" : "+"}{it.gas} ⛽
              </Text>
            </View>
          );
        })}
        {(payload.new_level || payload.gas_total != null) && (
          <Text style={{ fontFamily: theme.fonts.mono, fontSize: 10.5, color: theme.colors.inkMuted, marginTop: 6 }}>
            {payload.new_level ? `🆙 УРОВЕНЬ ${payload.new_level} · ` : ""}
            {payload.gas_total != null ? `всего: ${payload.gas_total} ⛽` : ""}
          </Text>
        )}
      </View>
    </View>
  );
}

function CallRecordCard({
  theme,
  mine,
  kind,
  durationSec,
  participants,
  initiatorId,
  meId,
}: {
  theme: ThemeT;
  mine: boolean;
  kind: "completed" | "missed" | "declined" | "cancelled";
  durationSec: number;
  participants: number;
  initiatorId: number;
  meId: number;
}) {
  const initiatedByMe = initiatorId === meId;
  let title = "";
  let icon = "📞";
  let color = theme.colors.ink;
  if (kind === "completed") {
    const m = Math.floor(durationSec / 60);
    const s = durationSec % 60;
    const time = m > 0 ? `${m} мин ${String(s).padStart(2, "0")} сек` : `${s} сек`;
    title = participants > 2 ? `Звонок · ${time} · ${participants} уч.` : `Звонок · ${time}`;
  } else if (kind === "missed") {
    title = initiatedByMe ? "Никто не ответил" : "Пропущенный звонок";
    icon = "📵";
    color = theme.colors.danger;
  } else if (kind === "declined") {
    title = initiatedByMe ? "Отклонён" : "Вы отклонили звонок";
    icon = "✕";
    color = theme.colors.danger;
  } else {
    title = initiatedByMe ? "Вы отменили звонок" : "Звонок отменён";
    icon = "↩";
    color = theme.colors.inkMuted;
  }
  return (
    <View style={{ flexDirection: "row", justifyContent: mine ? "flex-end" : "flex-start", paddingHorizontal: 14, paddingVertical: 4 }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
          paddingHorizontal: 12,
          paddingVertical: 8,
          borderRadius: theme.radius.bubble,
          borderWidth: 1,
          borderColor: theme.colors.border,
          backgroundColor: theme.colors.bgElev,
        }}
      >
        <Text style={{ fontSize: 16 }}>{icon}</Text>
        <Text style={{ fontFamily: theme.fonts.mono, fontSize: 13, color, fontWeight: "600" }}>{title}</Text>
      </View>
    </View>
  );
}

// «Заметки»: карточка напоминания — срок, текст, отмена до срабатывания.
function ReminderCardMobile({ theme, mine, payload }: {
  theme: ThemeT;
  mine: boolean;
  payload: { id: number; text: string; remind_at: string; fired?: boolean };
}) {
  const at = new Date(payload.remind_at);
  const when = at.toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  const fired = !!payload.fired;
  const edge = fired ? theme.colors.inkMuted : theme.colors.accent;
  return (
    <View
      style={{
        alignSelf: mine ? "flex-end" : "flex-start",
        maxWidth: "82%",
        borderWidth: 1,
        borderColor: edge,
        borderRadius: theme.radius.md,
        paddingHorizontal: 12,
        paddingVertical: 8,
        marginVertical: 3,
        gap: 3,
      }}
    >
      <Text style={{ fontFamily: theme.fonts.mono, fontSize: 10.5, fontWeight: "700", color: edge }}>
        {fired ? "✓ сработало" : `⏰ на ${when}`}
      </Text>
      <Text style={{ fontFamily: theme.fonts.body, fontSize: 14, color: theme.colors.ink }}>{payload.text}</Text>
      {!fired && (
        <Pressable
          onPress={() => {
            notesApi
              .cancelReminder(payload.id)
              .then(() => cancelLocalReminder(payload.id))
              .catch(() => {});
          }}
          hitSlop={6}
        >
          <Text style={{ fontFamily: theme.fonts.mono, fontSize: 11, color: edge, textDecorationLine: "underline" }}>
            отменить
          </Text>
        </Pressable>
      )}
    </View>
  );
}

// «Заметки»: шторка создания напоминания — текст + пресеты + своё время
// (без нативных пикеров: чипы «сегодня/завтра» + поле ЧЧ:ММ, JS-only → OTA).
function ReminderSheet({ visible, onClose, theme }: {
  visible: boolean;
  onClose: () => void;
  theme: ThemeT;
}) {
  const [text, setText] = useState("");
  const [day, setDay] = useState<"today" | "tomorrow">("today");
  const [hhmm, setHhmm] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const create = async (at: Date) => {
    if (!text.trim()) {
      setErr("Напиши текст напоминания");
      return;
    }
    if (at.getTime() <= Date.now()) {
      setErr("Время уже прошло");
      return;
    }
    setBusy(true);
    setErr("");
    try {
      const res = await notesApi.createReminder(text.trim(), at.toISOString());
      // Офлайн-гарантия на нативе: планируем локальное уведомление сразу.
      scheduleLocalReminder(res.data.id, res.data.text, res.data.remind_at).catch(() => {});
      setText("");
      setHhmm("");
      setBusy(false);
      onClose(); // карточка прилетит по WS
    } catch (e) {
      setErr(apiErrorMessage(e));
      setBusy(false);
    }
  };

  const customDate = (): Date | null => {
    const m = hhmm.trim().match(/^(\d{1,2})[:.](\d{2})$/);
    if (!m) return null;
    const h = Number(m[1]);
    const min = Number(m[2]);
    if (h > 23 || min > 59) return null;
    const d = new Date();
    if (day === "tomorrow") d.setDate(d.getDate() + 1);
    d.setHours(h, min, 0, 0);
    return d;
  };

  const presets: Array<[string, () => Date]> = [
    ["Через 30 мин", () => new Date(Date.now() + 30 * 60000)],
    ["Через час", () => new Date(Date.now() + 60 * 60000)],
    ["Через 3 часа", () => new Date(Date.now() + 180 * 60000)],
    ["Завтра в 10:00", () => {
      const d = new Date();
      d.setDate(d.getDate() + 1);
      d.setHours(10, 0, 0, 0);
      return d;
    }],
  ];

  const chip = (label: string, active: boolean, onPress: () => void) => (
    <Pressable
      key={label}
      onPress={onPress}
      style={{
        paddingHorizontal: 12,
        paddingVertical: 7,
        borderRadius: theme.radius.md,
        borderWidth: 1,
        borderColor: active ? theme.colors.accent : theme.colors.border,
        backgroundColor: active ? `${theme.colors.accent}22` : theme.colors.bgElev,
      }}
    >
      <Text style={{ fontFamily: theme.fonts.mono, fontSize: 12, color: active ? theme.colors.accent : theme.colors.ink }}>
        {label}
      </Text>
    </Pressable>
  );

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.65)", justifyContent: "center", padding: 22 }} onPress={onClose}>
        <Pressable
          onPress={() => {}}
          style={{
            backgroundColor: theme.colors.bg,
            borderRadius: theme.decorate ? 0 : 14,
            borderWidth: 1,
            borderColor: theme.decorate ? theme.colors.accent : theme.colors.border,
            padding: 18,
            gap: 12,
          }}
        >
          <Text style={{ fontFamily: theme.fonts.mono, fontSize: 15, fontWeight: "700", color: theme.colors.accent }}>
            {theme.decorate ? "// НАПОМИНАНИЕ" : "⏰ Напоминание"}
          </Text>
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder="О чём напомнить?"
            placeholderTextColor={theme.colors.inkMuted}
            maxLength={500}
            style={{
              borderWidth: 1,
              borderColor: theme.colors.border,
              borderRadius: theme.radius.md,
              backgroundColor: theme.colors.bgInput,
              color: theme.colors.ink,
              fontFamily: theme.fonts.body,
              paddingHorizontal: 12,
              paddingVertical: 9,
              fontSize: 14,
            }}
          />
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {presets.map(([label, fn]) => chip(label, false, () => !busy && create(fn())))}
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            {chip("сегодня", day === "today", () => setDay("today"))}
            {chip("завтра", day === "tomorrow", () => setDay("tomorrow"))}
            <TextInput
              value={hhmm}
              onChangeText={setHhmm}
              placeholder="18:45"
              placeholderTextColor={theme.colors.inkMuted}
              keyboardType="numbers-and-punctuation"
              style={{
                width: 74,
                borderWidth: 1,
                borderColor: theme.colors.border,
                borderRadius: theme.radius.md,
                backgroundColor: theme.colors.bgInput,
                color: theme.colors.ink,
                fontFamily: theme.fonts.mono,
                textAlign: "center",
                paddingVertical: 8,
                fontSize: 13,
              }}
            />
            <Pressable
              disabled={busy}
              onPress={() => {
                const d = customDate();
                if (!d) {
                  setErr("Время в формате ЧЧ:ММ");
                  return;
                }
                create(d);
              }}
              style={{
                flex: 1,
                paddingVertical: 10,
                borderRadius: theme.decorate ? 0 : theme.radius.md,
                backgroundColor: theme.colors.accent,
                alignItems: "center",
              }}
            >
              <Text style={{ fontFamily: theme.fonts.mono, fontSize: 13, fontWeight: "700", color: theme.colors.accentText }}>
                Создать
              </Text>
            </Pressable>
          </View>
          {err ? (
            <Text style={{ fontFamily: theme.fonts.mono, fontSize: 12, color: theme.colors.danger }}>{err}</Text>
          ) : null}
        </Pressable>
      </Pressable>
    </Modal>
  );
}


function pinPreview(pn: PinOut): string {
  const marker = pn.content ? markerPreview(pn.content) : null;
  return marker ?? pn.content ?? (pn.file_name ? `📎 ${pn.file_name}` : "");
}

// ===== Опросы =====
function PollCardMobile({ theme, mine, poll, pollId, chatId, meId, onNeedLoad, onChanged }: {
  theme: ThemeT;
  mine: boolean;
  poll?: PollOut;
  pollId: number;
  chatId: number;
  meId: number;
  onNeedLoad: (id: number) => void;
  onChanged: (p: PollOut) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [addText, setAddText] = useState("");

  useEffect(() => {
    if (!poll) onNeedLoad(pollId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pollId, !!poll]);

  if (!poll || poll.chat_id !== chatId) {
    return (
      <View style={{ paddingHorizontal: 14, paddingVertical: 4 }}>
        <Text style={{ fontFamily: theme.fonts.mono, fontSize: 12, color: theme.colors.inkMuted }}>{`/poll ${pollId}`}</Text>
      </View>
    );
  }

  const maxVotes = Math.max(1, ...poll.options.map((o) => o.votes));
  const votedMine = (o: { voter_ids?: number[]; mine: boolean }) =>
    o.voter_ids ? o.voter_ids.includes(meId) : o.mine;
  const act = async (fn: () => Promise<{ data: PollOut }>): Promise<boolean> => {
    if (busy) return false;
    setBusy(true);
    try {
      const res = await fn();
      onChanged(res.data);
      return true;
    } catch (e) {
      if (Platform.OS === "web") window.alert(apiErrorMessage(e));
      else Alert.alert("Опрос", apiErrorMessage(e));
      return false;
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ flexDirection: "row", justifyContent: mine ? "flex-end" : "flex-start", paddingHorizontal: 14, paddingVertical: 4 }}>
      <View style={{ width: "88%", padding: 11, borderRadius: theme.radius.bubble, borderWidth: 1, borderLeftWidth: 3, borderColor: theme.colors.accent, backgroundColor: theme.colors.bgElev }}>
        <Text style={{ fontFamily: theme.fonts.mono, fontSize: 10.5, fontWeight: "800", color: theme.colors.accent, letterSpacing: 0.5 }}>
          📊 ОПРОС{poll.closed ? " · ЗАВЕРШЁН" : poll.allow_multi ? " · НЕСКОЛЬКО ОТВЕТОВ" : ""}
        </Text>
        <Text style={{ fontFamily: theme.fonts.mono, fontSize: 13.5, fontWeight: "700", color: theme.colors.ink, marginTop: 3 }}>
          {poll.question}
        </Text>
        <View style={{ gap: 7, marginTop: 8 }}>
          {poll.options.map((o) => (
            <Pressable key={o.id} disabled={poll.closed || busy} onPress={() => act(() => pollsApi.vote(poll.id, o.id))}>
              <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
                <Text style={{ flex: 1, fontFamily: theme.fonts.mono, fontSize: 12, fontWeight: votedMine(o) ? "800" : "500", color: theme.colors.ink }}>
                  {votedMine(o) ? "☑ " : poll.closed ? "" : "☐ "}{o.text}
                  {o.author ? <Text style={{ color: theme.colors.inkMuted, fontSize: 10 }}> · от {o.author}</Text> : null}
                </Text>
                <Text style={{ fontFamily: theme.fonts.mono, fontSize: 11.5, color: theme.colors.inkMuted }}>{o.votes}</Text>
              </View>
              <View style={{ height: 4, backgroundColor: theme.colors.bg, borderRadius: 2, marginTop: 2, overflow: "hidden" }}>
                <View style={{ height: "100%", width: `${(o.votes / maxVotes) * 100}%`, backgroundColor: theme.colors.accent }} />
              </View>
            </Pressable>
          ))}
        </View>
        {!poll.closed && poll.allow_add ? (
          addOpen ? (
            <View style={{ flexDirection: "row", gap: 6, marginTop: 9 }}>
              <TextInput
                autoFocus value={addText} onChangeText={setAddText} placeholder="Свой вариант…"
                placeholderTextColor={theme.colors.inkMuted} maxLength={100}
                style={{ flex: 1, fontFamily: theme.fonts.mono, fontSize: 12, color: theme.colors.ink, backgroundColor: theme.colors.bg, borderWidth: 1, borderColor: theme.colors.border, borderRadius: theme.radius.sm, paddingHorizontal: 8, paddingVertical: 6 }}
              />
              <Pressable
                disabled={busy}
                onPress={() => {
                  const t = addText.trim();
                  if (!t) return;
                  act(() => pollsApi.addOption(poll.id, t)).then((ok) => {
                    if (ok) { setAddText(""); setAddOpen(false); }
                  });
                }}
                style={{ backgroundColor: theme.colors.accent, borderRadius: theme.radius.sm, paddingHorizontal: 12, justifyContent: "center" }}
              >
                <Text style={{ fontFamily: theme.fonts.mono, fontSize: 11.5, fontWeight: "800", color: theme.colors.accentText }}>OK</Text>
              </Pressable>
            </View>
          ) : (
            <Pressable onPress={() => setAddOpen(true)} style={{ marginTop: 9, alignSelf: "flex-start", borderWidth: 1, borderStyle: "dashed", borderColor: theme.colors.accent, borderRadius: theme.radius.sm, paddingHorizontal: 10, paddingVertical: 5 }}>
              <Text style={{ fontFamily: theme.fonts.mono, fontSize: 11.5, color: theme.colors.accent }}>➕ Свой вариант</Text>
            </Pressable>
          )
        ) : null}
        <View style={{ flexDirection: "row", justifyContent: "space-between", marginTop: 8 }}>
          <Text style={{ fontFamily: theme.fonts.mono, fontSize: 10, color: theme.colors.inkMuted }}>
            Проголосовало: {poll.total_voters}
          </Text>
          {!poll.closed && poll.created_by === meId ? (
            <Pressable onPress={() => act(() => pollsApi.close(poll.id))}>
              <Text style={{ fontFamily: theme.fonts.mono, fontSize: 10, color: theme.colors.inkMuted, textDecorationLine: "underline" }}>завершить</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    </View>
  );
}

function PollComposeMobile({ visible, theme, onClose, onCreate }: {
  visible: boolean;
  theme: ThemeT;
  onClose: () => void;
  onCreate: (data: { question: string; options: string[]; allow_multi: boolean; allow_add: boolean }) => Promise<void>;
}) {
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState<string[]>(["", ""]);
  const [allowMulti, setAllowMulti] = useState(false);
  const [allowAdd, setAllowAdd] = useState(true);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await onCreate({
        question: question.trim(),
        options: options.map((o) => o.trim()).filter(Boolean),
        allow_multi: allowMulti,
        allow_add: allowAdd,
      });
      setQuestion("");
      setOptions(["", ""]);
      setAllowMulti(false);
      setAllowAdd(true);
    } catch (e) {
      if (Platform.OS === "web") window.alert(apiErrorMessage(e));
      else Alert.alert("Опрос", apiErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const inputStyle = {
    fontFamily: theme.fonts.mono, fontSize: 13, color: theme.colors.ink,
    backgroundColor: theme.colors.bg, borderWidth: 1, borderColor: theme.colors.border,
    borderRadius: theme.radius.sm, paddingHorizontal: 10, paddingVertical: 8,
  } as const;

  const checkRow = (label: string, val: boolean, set: (v: boolean) => void) => (
    <Pressable onPress={() => set(!val)} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
      <Text style={{ fontFamily: theme.fonts.mono, fontSize: 14, color: theme.colors.accent }}>{val ? "☑" : "☐"}</Text>
      <Text style={{ fontFamily: theme.fonts.mono, fontSize: 12, color: theme.colors.inkDim }}>{label}</Text>
    </Pressable>
  );

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable onPress={onClose} style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.6)", justifyContent: "center", padding: 20 }}>
        <Pressable onPress={() => {}} style={{ backgroundColor: theme.colors.bgElev, borderWidth: 1, borderColor: theme.colors.border, borderRadius: theme.radius.md, padding: 16, gap: 10 }}>
          <Text style={{ fontFamily: theme.fonts.mono, fontSize: 14, fontWeight: "800", color: theme.colors.ink }}>📊 Новый опрос</Text>
          <TextInput value={question} onChangeText={setQuestion} placeholder="Вопрос" placeholderTextColor={theme.colors.inkMuted} maxLength={300} style={inputStyle} />
          {options.map((o, i) => (
            <View key={i} style={{ flexDirection: "row", gap: 6, alignItems: "center" }}>
              <TextInput
                value={o}
                onChangeText={(t) => setOptions((prev) => prev.map((x, j) => (j === i ? t : x)))}
                placeholder={`Вариант ${i + 1}`}
                placeholderTextColor={theme.colors.inkMuted}
                maxLength={100}
                style={{ ...inputStyle, flex: 1 }}
              />
              {options.length > 2 ? (
                <Pressable onPress={() => setOptions((prev) => prev.filter((_, j) => j !== i))} hitSlop={8}>
                  <Text style={{ color: theme.colors.inkMuted, fontSize: 15 }}>✕</Text>
                </Pressable>
              ) : null}
            </View>
          ))}
          {options.length < 12 ? (
            <Pressable onPress={() => setOptions((prev) => [...prev, ""])} style={{ alignSelf: "flex-start" }}>
              <Text style={{ fontFamily: theme.fonts.mono, fontSize: 12, color: theme.colors.accent }}>+ вариант</Text>
            </Pressable>
          ) : null}
          {checkRow("Можно выбрать несколько", allowMulti, setAllowMulti)}
          {checkRow("Участники могут дописывать свои варианты", allowAdd, setAllowAdd)}
          <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 10, marginTop: 4 }}>
            <Pressable onPress={onClose} style={{ paddingHorizontal: 14, paddingVertical: 9 }}>
              <Text style={{ fontFamily: theme.fonts.mono, fontSize: 12.5, color: theme.colors.inkMuted }}>Отмена</Text>
            </Pressable>
            <Pressable onPress={submit} disabled={busy} style={{ backgroundColor: theme.colors.accent, borderRadius: theme.radius.sm, paddingHorizontal: 16, paddingVertical: 9, opacity: busy ? 0.6 : 1 }}>
              <Text style={{ fontFamily: theme.fonts.mono, fontSize: 12.5, fontWeight: "800", color: theme.colors.accentText }}>Создать</Text>
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
