import React, { useEffect, useRef, useState } from "react";
import { ChatOut, UserOut, chatApi, notesApi } from "../services/api";
import { wsService } from "../services/ws";
import { closeChatNotifications } from "../services/notify";
import { initPresence } from "../services/presence";
import { webrtcService } from "../services/webrtc";
import { playCallRing, playMessageSound } from "../services/sounds";
import Sidebar from "../components/Sidebar";
import ChatArea from "../components/ChatArea";
import MemberList from "../components/MemberList";
import VideoCall from "../components/VideoCall";
import ProfilePage from "../components/ProfilePage";
import GroupInfoPage from "../components/GroupInfoPage";
import Poker from "../components/Poker";
import CompendiumPage from "../components/CompendiumPage";
import { useTheme } from "../services/theme";
import { APP_VERSION, CHANGELOG } from "../changelog";
import Icon, { Gas } from "../components/Icon";
import { useUi } from "../services/ui";
import { useV2Theme } from "../v2/theme";
import V2Rail, { RailMode } from "../v2/V2Rail";
import V2Sidebar from "../v2/V2Sidebar";
import V2ChatArea from "../v2/V2ChatArea";
import V2Members from "../v2/V2Members";
import V2CompendiumPage from "../v2/V2CompendiumPage";
import V2Settings, { SettingsSection } from "../v2/V2Settings";
import { compendiumApi, CompendiumMe } from "../services/api";
import { Dot } from "../v2/primitives";

interface Props {
  token: string;
  user: UserOut;
  onLogout: () => void;
}

export default function Main({ token, user, onLogout }: Props) {
  const theme = useTheme();
  const isNeo = theme === "neo";
  const [chats, setChats] = useState<ChatOut[]>([]);
  const [activeChat, setActiveChat] = useState<ChatOut | null>(null);
  const [currentUser, setCurrentUser] = useState<UserOut>(user);
  const [incomingCalls, setIncomingCalls] = useState<Array<{ chatId: number; fromUserId: number }>>([]);
  const [callChat, setCallChat] = useState<ChatOut | null>(null);
  const [callInitiator, setCallInitiator] = useState(false);
  // Mirror of callChat for sync access from the WS handler. Without this the
  // call_signal listener captures a stale `callChat` and re-adds the incoming
  // banner for every ICE candidate that arrives between Accept and the moment
  // webrtcService.isInCall() flips true (getUserMedia takes a beat).
  const callChatRef = useRef<ChatOut | null>(null);
  useEffect(() => { callChatRef.current = callChat; }, [callChat]);
  // Кто реально позвал в звонок, который мы приняли, — VideoCall целится в
  // него responder-соединением (раньше брался «первый участник чата», и в
  // группах слот мог занять не тот юзер — «Марк не видит Яна»).
  const [callFrom, setCallFrom] = useState<number | null>(null);
  // Кто сейчас в созвоне по чатам (call_active) — для плашки в шапке чата.
  // Ref-зеркало нужно WS-хендлерам (их замыкание живёт от первого рендера).
  // «Я уже в этом звонке (на любом устройстве)» выводится ИЗ ЭТОГО реестра
  // (membership), а не из отдельного набора — реестр самоочищается сервером
  // (call_active после каждого выхода + снапшот при коннекте), поэтому не
  // бывает «вечной глушилки» после пропущенного call_end.
  const [activeCalls, setActiveCalls] = useState<Map<number, number[]>>(new Map());
  const activeCallsRef = useRef<Map<number, number[]>>(new Map());
  // Подключение к уже идущему созвону (call_join), а не по входящему офферу.
  const [callJoinExisting, setCallJoinExisting] = useState(false);
  // Таймеры 20-секундного самогашения баннеров: chatId → штамп постановки
  // (гасим только «свой» баннер — редиал не убьётся старым таймером).
  const bannerTsRef = useRef<Map<number, number>>(new Map());
  const [viewingProfile, setViewingProfile] = useState<UserOut | null>(null);
  const [viewingGroupInfo, setViewingGroupInfo] = useState<ChatOut | null>(null);
  const [pendingChatSearch, setPendingChatSearch] = useState<number | null>(null);
  const [pendingAddMember, setPendingAddMember] = useState<number | null>(null);
  const [sidebarWidth, setSidebarWidth] = useState(240);
  const [resizing, setResizing] = useState(false);
  const [connQuality, setConnQuality] = useState<string>("good");
  const [connPing, setConnPing] = useState(0);
  const [showCloseDialog, setShowCloseDialog] = useState(false);
  // Режимов два: чат и Гандолиум. Покер режимом БЫЛ (до 2.3.13) — липкий,
  // в localStorage, с тем же сайдбаром: люди не понимали, что «в покере»,
  // кликали чаты в надежде попасть в переписку и получали столы. Теперь
  // столы — часть чата: открываются кнопкой «Столы» в шапке переписки или
  // карточкой стола, а клик по чату ВСЕГДА открывает переписку.
  // Режим НЕ запоминается между запусками (решение хозяина 02.10): раньше
  // закрыл приложение в Гандолиуме — при следующем старте сразу играла
  // заставка на всю. Теперь старт всегда в чате с пустым «Выбери чат»;
  // старый ключ localStorage стираем, чтобы не вводил в заблуждение.
  const [appMode, setAppMode] = useState<"chat" | "compendium">(() => {
    try { localStorage.removeItem("gandola-mode"); } catch { /* ок */ }
    return "chat";
  });
  const [showModeMenu, setShowModeMenu] = useState(false);
  // Новый интерфейс (тумблер в настройках, services/ui.ts): rail режимов +
  // сайдбар v2 вместо меню «GandolaChat ▾» и классического сайдбара;
  // внутренние экраны пока прежние (переезжают по одному).
  const ui = useUi();
  const t2 = useV2Theme();
  const [unreadTotal, setUnreadTotal] = useState(0);
  // Панель участников в v2 сворачивается кнопкой в шапке чата (помнится)
  const [membersOpen, setMembersOpen] = useState<boolean>(() => localStorage.getItem("gandola-v2-members") !== "false");
  // Настройки v2 — полноэкранный оверлей (V2Settings); свой профиль в v2
  // живёт там, чужие — по-прежнему ProfilePage. Раздел помнится на сессию.
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState<SettingsSection>("profile");
  const openSettings = (section?: SettingsSection) => { if (section) setSettingsSection(section); setSettingsOpen(true); };
  const openProfile = (u: UserOut) => {
    setViewingGroupInfo(null);
    if (ui === "v2" && u.id === currentUser.id) { openSettings("profile"); return; }
    setViewingProfile(u);
  };
  // «Посмотреть заставку» из настроек: открыть Гандолиум и прокрутить
  // ролик один раз, не трогая флаг «отключить заставку» (useCompendiumLogic
  // ловит флаг на монтировании и событие, если уже открыт).
  const playIntro = () => {
    setSettingsOpen(false);
    try { sessionStorage.setItem("gandolium.introOnce", "1"); } catch { /* ок */ }
    setViewingProfile(null);
    setViewingGroupInfo(null);
    setAppMode("compendium");
    setTimeout(() => window.dispatchEvent(new CustomEvent("gandola-play-intro")), 50);
  };
  // Звонок в v2: пане в основной области, пока открыт чат звонка; иначе
  // (другой чат, профиль, Гандолиум, «Свернуть») — докнутая полоса над
  // содержимым. VideoCall остаётся на верхнем уровне и рисует порталами.
  const [callDocked, setCallDocked] = useState(false);
  const [callPaneEl, setCallPaneEl] = useState<HTMLDivElement | null>(null);
  const [callBarEl, setCallBarEl] = useState<HTMLDivElement | null>(null);
  useEffect(() => { setCallDocked(false); }, [callChat?.id]);
  const toggleMembers = () => setMembersOpen((v) => { localStorage.setItem("gandola-v2-members", String(!v)); return !v; });
  // Для rail (кольцо уровня) и шапки (газ · уровень) — /api/compendium/me,
  // перечитывается по карточкам Гандолиума в чатах и раз в 10 минут.
  const [compMe, setCompMe] = useState<CompendiumMe | null>(null);
  useEffect(() => {
    if (ui !== "v2") return;
    let alive = true;
    const load = () => compendiumApi.me().then((r) => { if (alive) setCompMe(r.data); }).catch(() => {});
    load();
    const onMsg = (data: any) => {
      if (typeof data?.content === "string" && data.content.startsWith("/quest_card")) load();
    };
    wsService.on("message", onMsg);
    wsService.on("_ws_open", load);
    const timer = setInterval(load, 10 * 60 * 1000);
    return () => {
      alive = false;
      wsService.off("message", onMsg);
      wsService.off("_ws_open", load);
      clearInterval(timer);
    };
  }, [ui]);
  // Чаты, в которых сейчас открыты столы вместо переписки. На сессию, НЕ
  // persisted: ушёл из чата посреди раздачи и вернулся — стол на месте, а
  // после перезапуска все чаты открываются перепиской.
  const [pokerChats, setPokerChats] = useState<Set<number>>(() => new Set());
  // Колонка переписки рядом со столом (вкл по умолчанию, запоминается).
  const [pokerChatColumn, setPokerChatColumn] = useState<boolean>(
    () => localStorage.getItem("gandola-poker-chat-column") !== "false",
  );
  const setPokerOpen = (chatId: number, open: boolean) =>
    setPokerChats((prev) => {
      if (prev.has(chatId) === open) return prev;
      const next = new Set(prev);
      if (open) next.add(chatId);
      else next.delete(chatId);
      return next;
    });
  // «Что нового»: один раз после обновления версии (см. changelog.ts).
  const [showWhatsNew, setShowWhatsNew] = useState(false);
  useEffect(() => {
    const last = localStorage.getItem("gandola-last-version");
    if (last === APP_VERSION) return;
    localStorage.setItem("gandola-last-version", APP_VERSION);
    // Показываем всем, у кого версия сменилась ИЛИ метки ещё нет: отличить
    // свежую установку от «обновился в релиз, где фича дебютирует» нельзя —
    // проверка на null молча съела показ у всех в 2.3.6.
    if ((CHANGELOG[APP_VERSION]?.length ?? 0) > 0) setShowWhatsNew(true);
  }, []);

  useEffect(() => {
    wsService.connect(token);
    initPresence(); // перелогин стирает WS-хендлеры — перевешиваем 🎮-презенс
    wsService.onQualityChange = (q, p) => { setConnQuality(q); setConnPing(p); };
    webrtcService.init(user.id);
    chatApi.list().then((res) => setChats(res.data));

    wsService.on("new_chat", async () => {
      const res = await chatApi.list();
      setChats(res.data);
    });

    wsService.on("message", (data) => {
      setChats((prev) =>
        prev.map((c) =>
          c.id === data.chat_id ? { ...c, last_message: data } : c
        )
      );
      // Сработавшее напоминание приходит как «своё» сообщение — обычная
      // логика уведомлений его молча пропустила бы. Будильник обязан быть
      // слышен: звук + системное уведомление.
      if (data.reminder_fired && data.sender_id === user.id) {
        playMessageSound();
        try {
          new Notification("⏰ Напоминание", { body: String(data.content || "").replace(/^⏰ /, "") });
        } catch { /* без разрешения — хотя бы звук */ }
      }
    });

    wsService.on("message_edited", (data) => {
      setChats((prev) =>
        prev.map((c) =>
          c.id === data.chat_id && c.last_message?.id === data.message_id
            ? { ...c, last_message: { ...c.last_message!, content: data.content, is_edited: true } }
            : c
        )
      );
    });

    wsService.on("message_deleted", (_data) => { /* sidebar updated via chat-last-message-changed event from ChatArea */ });

    wsService.on("profile_updated", (data) => {
      const merge = (m: UserOut): UserOut => ({
        ...m,
        username: data.username,
        avatar_url: data.avatar_url,
        status: data.status,
        // Данные Доты приходят не из каждого источника profile_updated —
        // затираем только когда поле реально прислали
        ...(data.dota_rank_tier !== undefined ? {
          dota_rank_tier: data.dota_rank_tier,
          dota_leaderboard_rank: data.dota_leaderboard_rank,
          dota_account_id: data.dota_account_id,
        } : {}),
        ...(data.comp_max_level !== undefined ? {
          comp_max_level: data.comp_max_level,
          comp_badge: data.comp_badge,
          comp_title: data.comp_title,
          comp_color: data.comp_color,
          comp_frame: data.comp_frame,
          // Косметика 13–30 (значок-эмодзи, свечение, обводка, титул, звезда)
          // — без неё чужие обновки висели бы до перезапуска
          comp_extra: data.comp_extra,
        } : {}),
      });
      setChats((prev) => prev.map((c) => ({
        ...c,
        members: c.members.map((m) => m.id === data.user_id ? merge(m) : m),
      })));
      if (data.user_id === user.id) {
        setCurrentUser((prev) => merge(prev));
      }
      setViewingProfile((prev) => prev && prev.id === data.user_id ? merge(prev) : prev);
    });

    wsService.on("chat_deleted", (data) => {
      setChats((prev) => prev.filter((c) => c.id !== data.chat_id));
      setActiveChat((prev) => prev?.id === data.chat_id ? null : prev);
    });

    // Broadcast when a group's avatar or metadata changes (e.g. creator uploaded new avatar)
    wsService.on("chat_updated", (data) => {
      const updated: ChatOut = data.chat;
      if (!updated) return;
      // PATCH-и чата приходят без last_message — не затираем превью в сайдбаре
      const merge = (c: ChatOut): ChatOut => ({ ...c, ...updated, last_message: updated.last_message ?? c.last_message });
      setChats((prev) => prev.map((c) => c.id === updated.id ? merge(c) : c));
      setActiveChat((prev) => prev && prev.id === updated.id ? merge(prev) : prev);
      setViewingGroupInfo((prev) => prev && prev.id === updated.id ? merge(prev) : prev);
    });

    wsService.on("call_signal", (data) => {
      // Skip if we're already in a call OR already accepting one for this chat
      // (callChatRef is set the moment Accept is clicked, before getUserMedia
      // resolves and isInCall() flips true).
      if (webrtcService.isInCall() || callChatRef.current?.id === data.chat_id) return;
      // Баннер поднимает только ОФФЕР: кандидаты/ансверы — трафик чужого
      // разговора (например, к нашему же телефону, взявшему трубку) — раньше
      // они перезапускали звонилку до бесконечности.
      const sig = data.signal;
      if (!sig || sig.type !== "offer") return;
      // Я уже в этом звонке на другом устройстве (реестр call_active) —
      // молчим, в т.ч. на ре-офферы включения камеры посреди разговора.
      if ((activeCallsRef.current.get(data.chat_id) ?? []).includes(user.id)) return;
      const ts = Date.now();
      bannerTsRef.current.set(data.chat_id, ts);
      setIncomingCalls((prev) => {
        if (prev.some((c) => c.chatId === data.chat_id)) return prev;
        return [...prev, { chatId: data.chat_id, fromUserId: data.from_user_id }];
      });
      // Баннер живёт максимум 20 секунд — дальше гаснет сам (звонок НЕ
      // сбрасываем: пока созвон жив, войти можно кнопкой в чате). Штамп
      // защищает от старого таймера: быстрый редиал ставит свежий, и чужой
      // баннер 20-секундник не убьёт.
      window.setTimeout(() => {
        if (bannerTsRef.current.get(data.chat_id) !== ts) return;
        setIncomingCalls((prev) => prev.filter((c) => c.chatId !== data.chat_id));
      }, 20000);
    });

    // Реестр «кто в созвоне». Сервер шлёт call_active при СМЕНЕ состава,
    // снимком при коннекте и после каждого выхода/таймаута; пустой список =
    // конец звонка (авторитетный) — заодно гасим баннер. Дедуп по составу,
    // чтобы не дёргать ререндеры зря.
    wsService.on("call_active", (data) => {
      const parts: number[] = Array.isArray(data.participants) ? data.participants : [];
      const prevParts = activeCallsRef.current.get(data.chat_id) ?? [];
      if (parts.length === prevParts.length && parts.every((p) => prevParts.includes(p))) return;
      const next = new Map(activeCallsRef.current);
      if (parts.length === 0) next.delete(data.chat_id);
      else next.set(data.chat_id, parts);
      activeCallsRef.current = next;
      setActiveCalls(next);
      if (parts.length === 0) {
        setIncomingCalls((prev) => prev.filter((c) => c.chatId !== data.chat_id));
      }
    });

    // Гасим баннер по call_end ТОЛЬКО когда звонить дальше нечего: отбой
    // сделал я сам (другое моё устройство) или сам ЗВОНЯЩИЙ отменил вызов.
    // Выход/отказ третьего участника группы звонок НЕ заканчивает — баннер
    // у остальных живёт (раньше любой call_end глушил звонилку всем).
    wsService.on("call_end", (data) => {
      setIncomingCalls((prev) => prev.filter((c) =>
        c.chatId !== data.chat_id ||
        (data.from_user_id !== user.id && data.from_user_id !== c.fromUserId)
      ));
    });

    // Трубку взяли (на любом устройстве, в т.ч. этом через «Войти») —
    // гасим баннер безусловно: висящий баннер при живом звонке = рингтон
    // играет фоном весь разговор.
    wsService.on("call_taken", (data) => {
      setIncomingCalls((prev) => prev.filter((c) => c.chatId !== data.chat_id));
    });

    // Сквозное гашение уведомлений (03.10): чат прочитан на телефоне (или
    // здесь же) — системные уведомления этого чата закрываем. Сервер шлёт
    // message_read и нашим сокетам, без exclude_user.
    wsService.on("message_read", (data) => {
      if (data.user_id === user.id && data.chat_id) closeChatNotifications(Number(data.chat_id));
    });

    // Реконнект: реестр звонков мог протухнуть (звонок кончился, пока мы
    // были оффлайн — пустой call_active мы пропустили). Сбрасываем; сервер
    // тут же присылает свежий снимок живых звонков.
    wsService.on("_ws_open", () => {
      activeCallsRef.current = new Map();
      setActiveCalls(new Map());
    });

    return () => wsService.disconnect();
  }, [token, user.id]);

  // Ring loop while incoming calls
  useEffect(() => {
    if (incomingCalls.length === 0) return;
    playCallRing();
    const interval = setInterval(() => playCallRing(), 5000);
    return () => clearInterval(interval);
  }, [incomingCalls.length]);

  // Из Гандолиума нет чатов на экране — любой «открой чат» возвращает в chat-режим
  function leaveCompendiumForChat() {
    setAppMode((m) => (m !== "compendium" ? m : "chat"));
  }

  // Switch to a chat when a notification is clicked (dispatched from ChatArea)
  useEffect(() => {
    const handler = (e: Event) => {
      const chatId = (e as CustomEvent<{ chatId: number }>).detail?.chatId;
      if (!chatId) return;
      const target = chats.find((c) => c.id === chatId);
      if (target) {
        setActiveChat(target);
        leaveCompendiumForChat();
      }
    };
    window.addEventListener("switch-chat", handler as EventListener);
    return () => window.removeEventListener("switch-chat", handler as EventListener);
  }, [chats]);

  // Update sidebar last_message when ChatArea reports a deletion changed the last message
  useEffect(() => {
    const handler = (e: Event) => {
      const { chatId, message } = (e as CustomEvent<{ chatId: number; message: any }>).detail;
      setChats((prev) => prev.map((c) => c.id === chatId ? { ...c, last_message: message } : c));
    };
    window.addEventListener("chat-last-message-changed", handler as EventListener);
    return () => window.removeEventListener("chat-last-message-changed", handler as EventListener);
  }, []);

  // Карточки в переписке просят сменить режим (Гандолиум); «poker» из
  // старых карточек = открыть столы текущего чата.
  useEffect(() => {
    const handler = (e: Event) => {
      const mode = (e as CustomEvent<{ mode: string }>).detail?.mode;
      if (mode === "chat" || mode === "compendium") setAppMode(mode);
      else if (mode === "poker" && activeChat) setPokerOpen(activeChat.id, true);
    };
    window.addEventListener("set-app-mode", handler as EventListener);
    return () => window.removeEventListener("set-app-mode", handler as EventListener);
  }, [activeChat]);

  // Карточка стола: открыть ЭТОТ чат и его столы (Poker сам выберет стол
  // по tableId и посадит, если есть место).
  useEffect(() => {
    const handler = (e: Event) => {
      const chatId = (e as CustomEvent<{ chatId: number; tableId: number }>).detail?.chatId;
      if (!chatId) return;
      const target = chats.find((c) => c.id === chatId);
      if (!target) return;
      setActiveChat(target);
      setViewingProfile(null);
      setViewingGroupInfo(null);
      leaveCompendiumForChat();
      setPokerOpen(target.id, true);
    };
    window.addEventListener("open-poker-table", handler as EventListener);
    return () => window.removeEventListener("open-poker-table", handler as EventListener);
  }, [chats]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // Открыты настройки v2 — Escape закрывает только их
      if (settingsOpen) {
        setSettingsOpen(false);
        return;
      }
      // В Гандолиуме Escape закрывает сам Гандолиум, не трогая выбранный чат
      if (appMode === "compendium") {
        setAppMode("chat");
        return;
      }
      // Открыты столы — Escape возвращает в переписку, чат не сбрасывает
      if (activeChat && pokerChats.has(activeChat.id)) {
        setPokerOpen(activeChat.id, false);
        return;
      }
      setActiveChat(null);
      setViewingProfile(null);
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [appMode, activeChat, pokerChats, settingsOpen]);

  useEffect(() => {
    if (!resizing) return;
    const onMove = (e: MouseEvent) => {
      const w = Math.max(180, Math.min(400, e.clientX));
      setSidebarWidth(w);
    };
    const onUp = () => setResizing(false);
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [resizing]);

  function handleLogout() {
    // End active call first
    if (webrtcService.isInCall()) {
      webrtcService.endCall();
    }
    setCallChat(null);
    setCallInitiator(false);
    setIncomingCalls([]);
    wsService.disconnect();
    localStorage.removeItem("token");
    sessionStorage.removeItem("token");
    onLogout();
  }

  function handleChatUpdate(updated: ChatOut) {
    setChats((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
    if (activeChat?.id === updated.id) setActiveChat(updated);
  }

  function startCall(chat: ChatOut) {
    if (callChat) return; // уже в звонке на этом устройстве
    const ongoing = activeCalls.get(chat.id) ?? [];
    // Я уже в этом созвоне на другом устройстве — второй вход тем же юзером
    // ломает mesh (соединения ключуются по user_id).
    if (ongoing.includes(currentUser.id)) return;
    // Созвон уже идёт — не начинаем новый, а входим в него.
    if (ongoing.length > 0) {
      joinOngoingCall(chat);
      return;
    }
    setCallChat(chat);
    setCallInitiator(true);
    setCallFrom(null);
    setCallJoinExisting(false);
  }

  function joinOngoingCall(chat: ChatOut) {
    if (callChat) return; // уже в звонке на этом устройстве — не «перелейбливаем»
    if ((activeCalls.get(chat.id) ?? []).includes(currentUser.id)) return;
    setCallChat(chat);
    setCallInitiator(false);
    setCallFrom(null);
    setCallJoinExisting(true);
    setActiveChat(chat);
    // Вошёл через «Войти», пока баннер ещё звонил — гасим его и звонилку,
    // иначе рингтон продолжает играть фоном весь разговор.
    setIncomingCalls((prev) => prev.filter((c) => c.chatId !== chat.id));
    // Сторожок мёртвого входа: если за 12с сервер так и не зарегистрировал
    // нас в созвоне (звонок умер в момент нажатия — call_join тихо
    // проигнорирован), не сидим «в пустом звонке» с захваченным микро.
    const chatId = chat.id;
    window.setTimeout(() => {
      const inRoster = (activeCallsRef.current.get(chatId) ?? []).includes(currentUser.id);
      if (!inRoster && callChatRef.current?.id === chatId) {
        webrtcService.endCall();
        endCall();
      }
    }, 12000);
  }

  /** «Перейти сюда»: созвон держит другое наше устройство (или отвалившийся
   *  телефон, который сервер ещё считает живым). Вторым входом тем же
   *  user_id войти нельзя — сперва кладём трубку ТАМ (call_end от нашего
   *  имени выкидывает юзера из состава и гасит звонок на том устройстве),
   *  ждём свежий состав и входим здесь. */
  async function takeOverCall(chat: ChatOut) {
    if (callChat) return;
    wsService.send({ type: "call_end", chat_id: chat.id });
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 150));
      const parts = activeCallsRef.current.get(chat.id) ?? [];
      if (parts.length === 0) return; // звонок кончился целиком — входить некуда
      if (!parts.includes(currentUser.id)) {
        joinOngoingCall(chat);
        return;
      }
    }
  }

  function acceptCall(call: { chatId: number; fromUserId: number }) {
    const chat = chats.find((c) => c.id === call.chatId);
    if (chat) {
      setCallChat(chat);
      setCallInitiator(false);
      setCallFrom(call.fromUserId);
      setCallJoinExisting(false);
      setActiveChat(chat);
    }
    setIncomingCalls((prev) => prev.filter((c) => c.chatId !== call.chatId));
  }

  function rejectCall(chatId: number) {
    setIncomingCalls((prev) => prev.filter((c) => c.chatId !== chatId));
    // Tell the server this was an explicit decline — recorded as "Отклонён" in chat history
    wsService.send({ type: "call_end", chat_id: chatId, declined: true });
    // Оффер звонящего протух: по нашему call_end он снесёт свой peer к нам,
    // и ответ на этот оффер при позднем «Присоединиться» ушёл бы в никуда.
    webrtcService.discardPending(chatId);
  }

  function endCall() {
    setCallChat(null);
    setCallInitiator(false);
    setCallFrom(null);
    setCallJoinExisting(false);
    setIncomingCalls([]);
  }

  // «Заметки»: get-or-create личного чата + открыть его.
  async function openNotes() {
    try {
      const res = await notesApi.open();
      const chat = res.data;
      setChats((prev) => (prev.some((c) => c.id === chat.id) ? prev : [chat, ...prev]));
      setActiveChat(chat);
      setViewingProfile(null);
      setViewingGroupInfo(null);
      leaveCompendiumForChat();
    } catch { /* сеть — просто не открылось */ }
  }

  function getChatName(chat: ChatOut) {
    if (chat.is_notes) return chat.name || "Заметки";
    if (chat.is_group) return chat.name || "Группа";
    const other = chat.members.find((m) => m.id !== currentUser.id);
    return other?.username || "Unknown";
  }

  // Rail v2: режим выводится из состояния, а не хранится отдельно
  const railMode: RailMode = appMode === "compendium" ? "gandolium" : activeChat?.is_notes ? "notes" : "chat";
  function setRailMode(m: RailMode) {
    setViewingProfile(null);
    setViewingGroupInfo(null);
    if (m === "gandolium") { setAppMode("compendium"); return; }
    if (m === "notes") { openNotes(); return; }
    setAppMode("chat");
    if (activeChat?.is_notes) setActiveChat(null);
  }

  const callPaneShown = ui === "v2" && !!callChat && !callDocked && activeChat?.id === callChat.id && !viewingProfile && !viewingGroupInfo && appMode !== "compendium";
  function expandCall() {
    if (!callChat) return;
    setCallDocked(false);
    setViewingProfile(null);
    setViewingGroupInfo(null);
    setAppMode("chat");
    setActiveChat(callChat);
  }

  const pingColor = connQuality === "good" ? (ui === "v2" ? t2.success : "#3ba55d") : connQuality === "ok" ? "#faa61a" : connQuality === "bad" ? "#ed4245" : "#72767d";

  return (
    <div style={s.root}>
      {/* Title bar */}
      <div style={{ ...s.titleBar, ...(ui === "v2" ? { background: t2.bgHeader, borderBottom: `1px solid ${t2.border}` } : {}) }}>
        {ui === "v2" ? (
          <div style={{ display: "flex", alignItems: "center", gap: 10, WebkitAppRegion: "no-drag", fontFamily: t2.ui }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
              <span style={{ width: 16, height: 16, borderRadius: t2.r.xs, background: t2.accent, color: t2.accentInk, display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 10, fontWeight: 800, fontFamily: t2.monoFont }}>G</span>
              <span style={{ color: t2.text, fontWeight: 600, fontSize: 12.5 }}>Gandola{t2.mono ? <span style={{ color: t2.accent }}>Chat</span> : "Chat"}</span>
            </span>
            <span style={{ color: t2.textMuted, fontSize: 11, fontFamily: t2.monoFont }}>{`v${APP_VERSION}`}</span>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 10.5, color: t2.textMuted, fontFamily: t2.monoFont, padding: "1px 7px", background: t2.bgPanel, borderRadius: t2.r.pill }}>
              <Dot t={t2} color={pingColor} size={6} />
              {connQuality === "offline" ? "offline" : `${connPing} мс`}
            </span>
          </div>
        ) : (
        <div style={{ display: "flex", alignItems: "center", gap: 6, position: "relative", WebkitAppRegion: "no-drag" }}>
          <button
            onClick={() => setShowModeMenu((v) => !v)}
            style={{
              ...s.titleText,
              background: "none",
              border: "none",
              cursor: "pointer",
              padding: "2px 6px",
              fontFamily: isNeo ? "var(--font-mono)" : undefined,
              fontWeight: 700,
              display: "flex",
              alignItems: "center",
              gap: 4,
            }}
            title="Переключить режим"
          >
            <span>
              {appMode === "compendium"
                ? (isNeo ? <span style={{ color: "var(--accent)" }}>Гандолиум</span> : "Гандолиум")
                : <>Gandola{isNeo ? <span style={{ color: "var(--accent)" }}>Chat</span> : "Chat"}</>}
            </span>
            <span style={{ fontSize: 10, opacity: 0.7 }}>▾</span>
          </button>
          {showModeMenu && (
            <>
              <div style={{ position: "fixed", inset: 0, zIndex: 90 }} onClick={() => setShowModeMenu(false)} />
              <div style={{
                position: "absolute",
                top: 26,
                left: 0,
                background: "var(--bg-tertiary)",
                border: `1px solid ${isNeo ? "var(--accent)" : "var(--border)"}`,
                borderRadius: isNeo ? 0 : 6,
                boxShadow: "0 4px 16px rgba(0,0,0,0.4)",
                zIndex: 100,
                minWidth: 160,
                padding: 4,
                fontFamily: isNeo ? "var(--font-mono)" : undefined,
              }}>
                {(["chat", "compendium"] as const).map((m) => (
                  <button
                    key={m}
                    onClick={() => { setAppMode(m); setShowModeMenu(false); }}
                    style={{
                      display: "block",
                      width: "100%",
                      textAlign: "left",
                      padding: "8px 12px",
                      fontSize: 13,
                      background: appMode === m ? (isNeo ? "var(--accent)" : "var(--bg-active)") : "transparent",
                      color: appMode === m && isNeo ? "var(--accent-text)" : "var(--text-primary)",
                      border: "none",
                      cursor: "pointer",
                      borderRadius: isNeo ? 0 : 4,
                      fontFamily: "inherit",
                    }}
                  >
                    {m === "compendium" ? <>Гандолиум <Gas size={12} /></> : "GandolaChat"}
                  </button>
                ))}
              </div>
            </>
          )}
          <span style={{ ...s.titleText, fontSize: 10, opacity: 0.6 }}>{`v${APP_VERSION}`}</span>
          <span
            style={{
              width: 8, height: 8, borderRadius: "50%", marginLeft: 4,
              background: connQuality === "good" ? "#3ba55d" : connQuality === "ok" ? "#faa61a" : connQuality === "bad" ? "#ed4245" : "#72767d",
            }}
          />
          <span style={{ ...s.titleText, fontSize: 11 }}>
            {connQuality === "offline" ? "offline" : `${connPing} мс`}
          </span>
        </div>
        )}
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          {ui === "v2" && compMe?.linked && (
            <span title="Газ и уровень сезона" style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 11, color: t2.textDim, fontFamily: t2.monoFont, WebkitAppRegion: "no-drag" }}>
              <Gas size={12} /><span style={{ color: t2.gas, fontWeight: 700 }}>{compMe.gas ?? 0}</span>
              <span style={{ color: t2.textMuted }}>ур. {compMe.level ?? 1}</span>
            </span>
          )}
        <div style={s.winControls}>
          <button style={s.winBtn} onClick={() => (window as any).electron?.minimize()}>─</button>
          <button style={s.winBtn} onClick={() => (window as any).electron?.maximize()}>□</button>
          <button style={{ ...s.winBtn, ...s.closeBtn }} onClick={() => setShowCloseDialog(true)}>✕</button>
        </div>
        </div>
      </div>

      {/* Incoming call banners — multiple */}
      {incomingCalls.map((call) => {
        const chatName = getChatName(chats.find((c) => c.id === call.chatId) || { id: 0, name: "...", is_group: false, members: [], last_message: null });
        const neoStyle: React.CSSProperties = isNeo ? {
          background: "transparent",
          color: "var(--accent)",
          border: "1.5px solid var(--accent)",
          borderRadius: 0,
          fontFamily: "var(--font-mono)",
          letterSpacing: "0.05em",
          boxShadow: "0 0 16px rgba(198,255,61,0.25)",
        } : {};
        const acceptNeo: React.CSSProperties = isNeo ? {
          background: "var(--accent)", color: "var(--accent-text)",
          borderRadius: 0, fontFamily: "var(--font-mono)", letterSpacing: "0.06em",
        } : {};
        const rejectNeo: React.CSSProperties = isNeo ? {
          background: "transparent", color: "#ff3d6b",
          border: "1px solid #ff3d6b", borderRadius: 0,
          fontFamily: "var(--font-mono)", letterSpacing: "0.06em",
        } : {};
        return (
          <div key={call.chatId} style={{ ...s.incomingCallBanner, ...neoStyle }}>
            <span>{isNeo ? `● ВХОДЯЩИЙ · ${chatName}` : <><Icon name="phone" size={14} style={{ marginRight: 6 }} />Звонок: {chatName}</>}</span>
            <div style={{ display: "flex", gap: 8 }}>
              <button style={{ ...s.acceptBtn, ...acceptNeo }} onClick={() => acceptCall(call)}>
                {isNeo ? "[ПРИНЯТЬ]" : "Принять"}
              </button>
              <button style={{ ...s.rejectBtn, ...rejectNeo }} onClick={() => rejectCall(call.chatId)}>
                {isNeo ? "[ОТКЛОНИТЬ]" : "Отклонить"}
              </button>
            </div>
          </div>
        );
      })}

      <div style={s.body}>
        {ui === "v2" && (
          <V2Rail
            t={t2}
            mode={railMode}
            onMode={setRailMode}
            unreadTotal={unreadTotal}
            gandolium={compMe ? { level: compMe.level ?? 1, progress: compMe.level_progress ?? 0, target: compMe.level_target ?? 0, linked: !!compMe.linked } : null}
            theme={theme}
            onOpenSettings={() => openSettings()}
            onCheckUpdates={() => window.dispatchEvent(new CustomEvent("gandola-check-updates"))}
          />
        )}
        {ui === "v2" ? (
          <V2Sidebar
            t={t2}
            chats={chats}
            currentUser={currentUser}
            activeChatId={activeChat?.id ?? null}
            onSelectChat={(c) => { setActiveChat(c); setViewingProfile(null); setViewingGroupInfo(null); leaveCompendiumForChat(); }}
            onChatsUpdate={setChats}
            onAvatarUpdate={setCurrentUser}
            onOpenProfile={() => openProfile(currentUser)}
            onUnreadTotal={setUnreadTotal}
            width={sidebarWidth}
          />
        ) : (
        <Sidebar
          chats={chats}
          currentUser={currentUser}
          activeChatId={activeChat?.id ?? null}
          onSelectChat={(c) => { setActiveChat(c); setViewingProfile(null); setViewingGroupInfo(null); leaveCompendiumForChat(); }}
          onChatsUpdate={setChats}
          onLogout={handleLogout}
          onAvatarUpdate={setCurrentUser}
          onOpenProfile={() => setViewingProfile(currentUser)}
          onOpenNotes={openNotes}
          width={sidebarWidth}
        />
        )}
        <div style={s.resizer} onMouseDown={() => setResizing(true)} />

        <div style={{ flex: 1, display: "flex", flexDirection: "column", minWidth: 0, minHeight: 0 }}>
        {ui === "v2" && callChat && !callPaneShown && <div ref={setCallBarEl} style={{ flexShrink: 0 }} />}
        <div style={{ flex: 1, display: "flex", minHeight: 0, minWidth: 0 }}>
        {callPaneShown ? (
          <div ref={setCallPaneEl} style={{ flex: 1, position: "relative", overflow: "hidden", minWidth: 0 }} />
        ) : viewingProfile ? (
          <div style={{ flex: 1, position: "relative", overflow: "hidden" }}>
            <ProfilePage
              user={viewingProfile}
              currentUser={currentUser}
              onClose={() => setViewingProfile(null)}
              onUpdate={(u) => { if (u.id === currentUser.id) setCurrentUser(u); }}
            />
          </div>
        ) : viewingGroupInfo ? (
          <div style={{ flex: 1, position: "relative", overflow: "hidden" }}>
            <GroupInfoPage
              chat={chats.find((c) => c.id === viewingGroupInfo.id) || viewingGroupInfo}
              currentUser={currentUser}
              onClose={() => setViewingGroupInfo(null)}
              onOpenSearch={() => { setPendingChatSearch(viewingGroupInfo.id); setViewingGroupInfo(null); }}
              onAddMember={() => { setPendingAddMember(viewingGroupInfo.id); setViewingGroupInfo(null); }}
              onOpenUserProfile={(u) => openProfile(u)}
            />
          </div>
        ) : appMode === "compendium" && ui === "v2" ? (
          <div style={{ flex: 1, position: "relative", overflow: "hidden", minWidth: 0 }}>
            <V2CompendiumPage
              t={t2}
              currentUser={currentUser}
              onClose={() => setAppMode("chat")}
              onOpenProfile={() => openProfile(currentUser)}
            />
          </div>
        ) : appMode === "compendium" ? (
          <div style={{ flex: 1, position: "relative", overflow: "hidden" }}>
            <CompendiumPage
              currentUser={currentUser}
              onClose={() => setAppMode("chat")}
              onOpenProfile={() => openProfile(currentUser)}
            />
          </div>
        ) : activeChat && pokerChats.has(activeChat.id) ? (
          <>
            <div style={{ flex: 1, position: "relative", overflow: "hidden", minWidth: 0 }}>
              <Poker
                key={`poker-${activeChat.id}`}
                chat={activeChat}
                currentUser={currentUser}
                onBackToChat={() => setPokerOpen(activeChat.id, false)}
                chatColumn={pokerChatColumn}
                onToggleChatColumn={() => {
                  const next = !pokerChatColumn;
                  localStorage.setItem("gandola-poker-chat-column", String(next));
                  setPokerChatColumn(next);
                }}
              />
            </div>
            {/* Переписка узкой колонкой рядом со столом — переговариваться во
                время раздачи, не прыгая между столом и чатом. */}
            {pokerChatColumn && (
              <div style={{ width: 380, flexShrink: 0, borderLeft: "1px solid var(--border)", position: "relative", overflow: "hidden", display: "flex", flexDirection: "column" }}>
                {ui === "v2" ? (
                  <V2ChatArea
                    key={`chat-side-${activeChat.id}`}
                    t={t2}
                    compact
                    chat={activeChat}
                    currentUser={currentUser}
                    onStartCall={() => startCall(activeChat)}
                    activeCallUsers={activeCalls.get(activeChat.id) ?? []}
                    onJoinCall={() => joinOngoingCall(activeChat)}
                    onTakeOverCall={() => takeOverCall(activeChat)}
                    inCallHere={callChat?.id === activeChat.id}
                    allChats={chats}
                    onOpenProfile={(u) => openProfile(u)}
                    onOpenChatInfo={(c) => setViewingGroupInfo(c)}
                  />
                ) : (
                <ChatArea
                  key={`chat-side-${activeChat.id}`}
                  compact
                  chat={activeChat}
                  currentUser={currentUser}
                  onStartCall={() => startCall(activeChat)}
                  activeCallUsers={activeCalls.get(activeChat.id) ?? []}
                  onJoinCall={() => joinOngoingCall(activeChat)}
                  onTakeOverCall={() => takeOverCall(activeChat)}
                  inCallHere={callChat?.id === activeChat.id}
                  allChats={chats}
                  onOpenProfile={(u) => openProfile(u)}
                  onOpenChatInfo={(c) => setViewingGroupInfo(c)}
                />
                )}
              </div>
            )}
          </>
        ) : activeChat && ui === "v2" ? (
          <>
            <div style={{ flex: 1, position: "relative", overflow: "hidden", minWidth: 0 }}>
              <V2ChatArea
                key={`chat-${activeChat.id}`}
                t={t2}
                chat={activeChat}
                currentUser={currentUser}
                onStartCall={() => startCall(activeChat)}
                activeCallUsers={activeCalls.get(activeChat.id) ?? []}
                onJoinCall={() => joinOngoingCall(activeChat)}
                onTakeOverCall={() => takeOverCall(activeChat)}
                inCallHere={callChat?.id === activeChat.id}
                allChats={chats}
                onOpenProfile={(u) => openProfile(u)}
                onOpenChatInfo={(c) => setViewingGroupInfo(c)}
                onOpenPoker={() => setPokerOpen(activeChat.id, true)}
                pendingOpenSearch={pendingChatSearch === activeChat.id}
                pendingAddMember={pendingAddMember === activeChat.id}
                onPendingHandled={() => { setPendingChatSearch(null); setPendingAddMember(null); }}
                membersOpen={membersOpen}
                onToggleMembers={activeChat.is_group ? toggleMembers : undefined}
              />
            </div>
            {activeChat.is_group && membersOpen && (
              <V2Members
                t={t2}
                chat={activeChat}
                currentUser={currentUser}
                onChatUpdate={handleChatUpdate}
                onOpenProfile={(u) => openProfile(u)}
                activeCallUsers={activeCalls.get(activeChat.id) ?? []}
                inCallHere={callChat?.id === activeChat.id}
                onJoinCall={() => joinOngoingCall(activeChat)}
                onTakeOverCall={() => takeOverCall(activeChat)}
                onClose={toggleMembers}
                onDeleteChat={activeChat.created_by === currentUser.id ? async () => {
                  await chatApi.deleteChat(activeChat.id);
                  setChats((prev) => prev.filter((c) => c.id !== activeChat.id));
                  setActiveChat(null);
                } : undefined}
              />
            )}
          </>
        ) : activeChat ? (
          <>
            <div style={{ flex: 1, position: "relative", overflow: "hidden" }}>
              <ChatArea
                key={`chat-${activeChat.id}`}
                chat={activeChat}
                currentUser={currentUser}
                onStartCall={() => startCall(activeChat)}
                activeCallUsers={activeCalls.get(activeChat.id) ?? []}
                onJoinCall={() => joinOngoingCall(activeChat)}
                onTakeOverCall={() => takeOverCall(activeChat)}
                inCallHere={callChat?.id === activeChat.id}
                allChats={chats}
                onOpenProfile={(u) => openProfile(u)}
                onOpenChatInfo={(c) => setViewingGroupInfo(c)}
                onOpenPoker={() => setPokerOpen(activeChat.id, true)}
                pendingOpenSearch={pendingChatSearch === activeChat.id}
                pendingAddMember={pendingAddMember === activeChat.id}
                onPendingHandled={() => { setPendingChatSearch(null); setPendingAddMember(null); }}
              />
            </div>
            {activeChat.is_group && (
              <MemberList
                chat={activeChat}
                currentUser={currentUser}
                onChatUpdate={handleChatUpdate}
                onDeleteChat={activeChat.created_by === currentUser.id ? async () => {
                  await chatApi.deleteChat(activeChat.id);
                  setChats((prev) => prev.filter((c) => c.id !== activeChat.id));
                  setActiveChat(null);
                } : undefined}
              />
            )}
          </>
        ) : (
          <div style={s.empty}>
            <div style={s.emptyInner}>
              {isNeo ? (
                <>
                  <pre className="neo-gandola" aria-hidden="true">
{`    ╔═══════════╗
    ║  `}<span className="eye">◉</span>{`  ___  `}<span className="eye">◉</span>{`  ║
    ║     `}<span style={{ color: "#fff" }}>\\_/</span>{`     ║
    ║   [GANDOLA] ║
    ╚═══╦═════╦═══╝
        ║     ║
       ═╩═   ═╩═`}
                  </pre>
                  <h2 style={{ ...s.emptyTitle, fontFamily: "var(--font-mono)", color: "var(--accent)", letterSpacing: "0.1em", textTransform: "uppercase", fontSize: 18, marginTop: 24 }}>
                    &gt; выбери_чат<span className="neo-blink">_</span>
                  </h2>
                  <p style={{ ...s.emptyText, fontFamily: "var(--font-mono)", color: "var(--text-secondary)", letterSpacing: "0.03em" }}>
                    // найди_друга_в_строке_поиска<br/>// или_создай_группу_нажав [+]
                  </p>
                </>
              ) : (
                <>
                  <div className="gondola-scene" aria-hidden="true">
                    {/* Boat */}
                    <svg className="gondola-boat" width="90" height="70" viewBox="0 0 90 70" fill="none">
                      {/* Hull: classic gondola shape — long pointed crescent */}
                      <path d="M4 44 C 14 52, 30 56, 45 56 C 60 56, 76 52, 86 44 L 82 48 C 72 55, 58 58, 45 58 C 32 58, 18 55, 8 48 Z"
                            fill="#2a2a2a" opacity="0.9"/>
                      <path d="M4 44 C 14 50, 30 54, 45 54 C 60 54, 76 50, 86 44 L 86 46 C 76 52, 60 56, 45 56 C 30 56, 14 52, 4 46 Z"
                            fill="#1a1a1a"/>
                      {/* Prow curl (front) */}
                      <path d="M86 44 C 88 40, 86 36, 84 38 C 83 40, 84 42, 86 44 Z" fill="#2a2a2a"/>
                      {/* Stern flat */}
                      <path d="M4 44 C 2 42, 3 40, 5 41 Z" fill="#2a2a2a"/>
                      {/* Deck plank */}
                      <rect x="18" y="42" width="54" height="3" rx="1" fill="#4a3a28"/>
                      {/* Gondolier — body */}
                      <rect x="42" y="22" width="6" height="22" rx="1.5" fill="#1e2a42"/>
                      {/* Head */}
                      <circle cx="45" cy="18" r="4" fill="#e8c7a0"/>
                      {/* Striped shirt */}
                      <rect x="42" y="24" width="6" height="2" fill="#fff"/>
                      <rect x="42" y="28" width="6" height="2" fill="#fff"/>
                      <rect x="42" y="32" width="6" height="2" fill="#fff"/>
                      {/* Straw hat — with ribbon */}
                      <ellipse cx="45" cy="13" rx="8" ry="1.6" fill="#d9b272"/>
                      <path d="M40 13 Q 45 8 50 13 L 50 14 Q 45 10 40 14 Z" fill="#d9b272"/>
                      <rect x="41" y="12.5" width="8" height="1" fill="#ed4245"/>
                      {/* Oar (leaning) */}
                      <line x1="52" y1="26" x2="78" y2="60" stroke="#8b6b3d" strokeWidth="1.8" strokeLinecap="round"/>
                      <path d="M76 58 L 82 64 L 80 66 L 74 60 Z" fill="#8b6b3d"/>
                    </svg>
                    {/* Back waves (slower, paler) */}
                    <svg className="gondola-waves-back" viewBox="0 0 300 40" fill="none" preserveAspectRatio="none">
                      <path d="M0 20 Q 15 10 30 20 T 60 20 T 90 20 T 120 20 T 150 20 T 180 20 T 210 20 T 240 20 T 270 20 T 300 20 L 300 40 L 0 40 Z"
                            fill="#5865f2"/>
                    </svg>
                    {/* Front waves (faster, stronger) */}
                    <svg className="gondola-waves-front" viewBox="0 0 300 40" fill="none" preserveAspectRatio="none">
                      <path d="M0 22 Q 10 14 20 22 T 40 22 T 60 22 T 80 22 T 100 22 T 120 22 T 140 22 T 160 22 T 180 22 T 200 22 T 220 22 T 240 22 T 260 22 T 280 22 T 300 22 L 300 40 L 0 40 Z"
                            fill="#4752c4"/>
                    </svg>
                  </div>
                  <h2 style={s.emptyTitle}>Выбери чат</h2>
                  <p style={s.emptyText}>
                    Найди друга в строке поиска или создай группу нажав +
                  </p>
                </>
              )}
            </div>
          </div>
        )}
        </div>
        </div>
        {ui === "v2" && settingsOpen && (
          <V2Settings
            t={t2}
            section={settingsSection}
            onSection={setSettingsSection}
            currentUser={currentUser}
            onUserUpdate={setCurrentUser}
            chats={chats}
            onChatsUpdate={setChats}
            compMe={compMe}
            theme={theme}
            onClose={() => setSettingsOpen(false)}
            onLogout={handleLogout}
            onPlayIntro={playIntro}
          />
        )}
      </div>

      {/* Close dialog */}
      {showCloseDialog && (
        <div style={s.closeDialogOverlay} onClick={() => setShowCloseDialog(false)}>
          <div style={s.closeDialog} onClick={(e) => e.stopPropagation()}>
            <h3 style={{ margin: "0 0 16px", color: "var(--text-header)" }}>Закрыть GandolaChat?</h3>
            <p style={{ color: "var(--text-secondary)", marginBottom: 20 }}>Что сделать с приложением?</p>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <button style={s.closeDialogBtn} onClick={() => { (window as any).electron?.hide(); setShowCloseDialog(false); }}>
                Свернуть в фон
              </button>
              <button style={{ ...s.closeDialogBtn, background: "#ed4245" }} onClick={() => (window as any).electron?.quit()}>
                Полностью закрыть
              </button>
              <button style={{ ...s.closeDialogBtn, background: "var(--bg-hover)", color: "var(--text-primary)" }} onClick={() => setShowCloseDialog(false)}>
                Отмена
              </button>
            </div>
          </div>
      </div>
      )}

      {/* Video call overlay — lives at top level, persists across chat switches */}
      {/* «Что нового» после обновления */}
      {showWhatsNew && (
        <div style={s.whatsNewOverlay} onClick={() => setShowWhatsNew(false)}>
          <div
            style={{
              ...s.whatsNewBox,
              ...(isNeo ? { borderRadius: 0, border: "1px solid var(--accent)", fontFamily: "var(--font-mono)" } : {}),
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ ...s.whatsNewTitle, ...(isNeo ? { color: "var(--accent)", letterSpacing: "0.06em" } : {}) }}>
              {isNeo ? `// ОБНОВЛЕНИЕ v${APP_VERSION}` : `Обновление v${APP_VERSION}`}
            </div>
            <div style={s.whatsNewList}>
              {(CHANGELOG[APP_VERSION] ?? []).map((line, i) => (
                <div key={i} style={s.whatsNewItem}>
                  <span style={s.whatsNewNum}>{i + 1})</span>
                  <span>{line}</span>
                </div>
              ))}
            </div>
            <button style={{ ...s.whatsNewBtn, ...(isNeo ? { borderRadius: 0 } : {}) }} onClick={() => setShowWhatsNew(false)}>
              Понятно
            </button>
          </div>
        </div>
      )}

      {callChat && (
        <VideoCall
          key={`call-${callChat.id}`}
          chat={callChat}
          currentUser={currentUser}
          initiator={callInitiator}
          initiatorUserId={callFrom}
          joinExisting={callJoinExisting}
          onEnd={endCall}
          v2={ui === "v2" ? t2 : null}
          v2PaneEl={callPaneEl}
          v2BarEl={callBarEl}
          docked={!callPaneShown}
          onDock={() => setCallDocked(true)}
          onExpand={expandCall}
        />
      )}
    </div>
  );
}

const s: Record<string, React.CSSProperties> = {
  root: { display: "flex", flexDirection: "column", height: "100%", background: "var(--bg-tertiary)", position: "relative" },
  titleBar: {
    height: 32, background: "var(--bg-tertiary)", display: "flex",
    alignItems: "center", justifyContent: "space-between",
    padding: "0 8px", WebkitAppRegion: "drag", flexShrink: 0,
    borderBottom: "1px solid var(--border)",
  },
  titleText: { color: "var(--text-muted)", fontSize: 12, fontWeight: 600, userSelect: "none" },
  winControls: { display: "flex", gap: 4, WebkitAppRegion: "no-drag" },
  winBtn: {
    background: "none", color: "var(--text-muted)", width: 28, height: 22,
    borderRadius: 4, fontSize: 12, display: "flex", alignItems: "center", justifyContent: "center",
  },
  closeBtn: { color: "var(--text-muted)" },
  body: { flex: 1, display: "flex", overflow: "hidden", position: "relative" },
  resizer: { width: 4, cursor: "col-resize", background: "var(--border)", flexShrink: 0 },
  closeDialogOverlay: { position: "fixed" as const, inset: 0, background: "rgba(0,0,0,0.6)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 500 },
  closeDialog: { background: "var(--bg-primary)", borderRadius: 8, padding: 24, width: 320, boxShadow: "0 8px 32px rgba(0,0,0,0.5)" },
  closeDialogBtn: { background: "var(--accent)", color: "var(--accent-text)", border: "none", borderRadius: 6, padding: "10px 16px", fontSize: 14, fontWeight: 600, cursor: "pointer" },
  whatsNewOverlay: {
    position: "fixed", inset: 0, background: "rgba(0,0,0,0.6)",
    display: "flex", alignItems: "center", justifyContent: "center", zIndex: 2000,
  },
  whatsNewBox: {
    width: "min(460px, calc(100vw - 48px))", maxHeight: "70vh", overflowY: "auto",
    background: "var(--bg-primary)", border: "1px solid var(--border)",
    borderRadius: 12, padding: "20px 22px", boxShadow: "0 12px 40px rgba(0,0,0,0.5)",
  },
  whatsNewTitle: { color: "var(--text-header)", fontWeight: 700, fontSize: 16, marginBottom: 14 },
  whatsNewList: { display: "flex", flexDirection: "column", gap: 9 },
  whatsNewItem: {
    display: "flex", gap: 8, color: "var(--text-primary)", fontSize: 13, lineHeight: 1.5,
  },
  whatsNewNum: { color: "var(--text-muted)", flexShrink: 0 },
  whatsNewBtn: {
    marginTop: 16, width: "100%", padding: "10px 0", border: "none", borderRadius: 8,
    background: "var(--accent, #5865f2)", color: "#fff", fontWeight: 700, fontSize: 13, cursor: "pointer",
  },
  incomingCallBanner: {
    background: "#5865f2", display: "flex", alignItems: "center",
    justifyContent: "space-between", padding: "10px 16px", color: "#fff", fontWeight: 600,
  },
  acceptBtn: { background: "#57f287", color: "#000", fontWeight: 700, padding: "6px 16px", borderRadius: 4, fontSize: 13 },
  rejectBtn: { background: "#ed4245", color: "#fff", fontWeight: 700, padding: "6px 16px", borderRadius: 4, fontSize: 13 },
  empty: { flex: 1, display: "flex", alignItems: "center", justifyContent: "center", background: "var(--bg-primary)" },
  emptyInner: { textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", gap: 12 },
  emptyIcon: { fontSize: 64 },
  emptyTitle: { color: "var(--text-header)", fontSize: 24, fontWeight: 700 },
  emptyText: { color: "var(--text-secondary)", maxWidth: 300, lineHeight: 1.5 },
};
