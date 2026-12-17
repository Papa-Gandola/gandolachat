import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import { AppState, Platform } from "react-native";

import { userApi } from "./api";
import { isChatMutedSync } from "./mutedChats";

// Foreground notification policy:
//   - app is "active" (user is interacting): swallow the notification — they
//     already see new messages in-app; popping a banner over the same chat is
//     annoying.
//   - app is backgrounded/locked: show the banner + play the sound.
//   - per-chat mute: never show.
Notifications.setNotificationHandler({
  handleNotification: async (notification) => {
    const data = (notification.request?.content?.data ?? {}) as {
      chat_id?: number;
      type?: string;
      mention?: boolean | string;
    };
    // Упоминание меня (`@ник`, `@все`, ответ мне) пробивает мьют чата
    const isMention = data.mention === true || data.mention === "true";
    const isMuted = typeof data.chat_id === "number" && isChatMutedSync(Number(data.chat_id));
    // Always let incoming calls ring even when muted — calls are not "messages"
    // and the call_signal WS event drives the modal anyway. Users mute chats
    // to silence chatter, not to dodge phone calls.
    const isCall = data.type === "call";
    // Напоминания из «Заметок» показываем ВСЕГДА, даже в форграунде: человек
    // ставил будильник — он должен сработать заметно, а не утонуть в чате.
    if (data.type === "reminder") {
      return {
        shouldShowAlert: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
        shouldShowBanner: true,
        shouldShowList: true,
      } as unknown as Notifications.NotificationBehavior;
    }
    if (isMuted && !isCall && !isMention) {
      return {
        shouldShowAlert: false,
        shouldPlaySound: false,
        shouldSetBadge: false,
        shouldShowBanner: false,
        shouldShowList: false,
      } as unknown as Notifications.NotificationBehavior;
    }
    const isForeground = AppState.currentState === "active";
    const visible = !isForeground;
    return {
      shouldShowAlert: visible,
      shouldPlaySound: visible,
      shouldSetBadge: false,
      shouldShowBanner: visible,
      shouldShowList: visible,
    } as unknown as Notifications.NotificationBehavior;
  },
});

let currentToken: string | null = null;

async function ensureAndroidChannels(): Promise<void> {
  if (Platform.OS !== "android") return;
  // Two channels so the OS can apply per-category importance / sound / vibration.
  await Notifications.setNotificationChannelAsync("default", {
    name: "По умолчанию",
    importance: Notifications.AndroidImportance.DEFAULT,
    lightColor: "#c6ff3d",
  });
  await Notifications.setNotificationChannelAsync("messages", {
    name: "Сообщения",
    importance: Notifications.AndroidImportance.HIGH,
    vibrationPattern: [0, 200, 100, 200],
    lightColor: "#c6ff3d",
    sound: "default",
  });
  await Notifications.setNotificationChannelAsync("calls", {
    name: "Звонки",
    importance: Notifications.AndroidImportance.MAX,
    vibrationPattern: [0, 700, 700, 700],
    lightColor: "#c6ff3d",
    sound: "default",
    bypassDnd: true,
  });
}

async function getExpoToken(): Promise<string | null> {
  try {
    const projectId = Constants.expoConfig?.extra?.eas?.projectId
      ?? (Constants as unknown as { easConfig?: { projectId?: string } }).easConfig?.projectId;
    if (!projectId) {
      console.warn("[push] no EAS projectId in Constants — skipping push token");
      return null;
    }
    const res = await Notifications.getExpoPushTokenAsync({ projectId });
    return res.data ?? null;
  } catch (e) {
    console.warn("[push] getExpoPushTokenAsync failed", e);
    return null;
  }
}

/**
 * Request notification permission, fetch an Expo push token, and register it
 * with the backend. Safe to call repeatedly — same token is upserted on the
 * server.
 *
 * Called once after sign-in (from AuthContext).
 */
export async function registerForPushNotifications(): Promise<void> {
  try {
    // Веб (PWA): Expo-токенов нет — молча переподписываем Web Push, если
    // разрешение уже выдано. Первичное включение — кнопкой в профиле
    // (iOS требует жест пользователя для requestPermission).
    if (Platform.OS === "web") {
      const { webPushResubscribeSilent } = await import("./webPush");
      await webPushResubscribeSilent();
      return;
    }
    // Warm the muted-chats cache so the synchronous handler check above can
    // see it on the very first notification after launch.
    const { loadMutedChats } = await import("./mutedChats");
    await loadMutedChats();
    await ensureAndroidChannels();
    const { status: existing } = await Notifications.getPermissionsAsync();
    let granted = existing === "granted";
    if (!granted) {
      const req = await Notifications.requestPermissionsAsync();
      granted = req.status === "granted";
    }
    if (!granted) {
      console.log("[push] permission denied");
      return;
    }
    const token = await getExpoToken();
    if (!token) return;
    currentToken = token;
    await userApi.registerPushToken(token, Platform.OS);
    console.log("[push] token registered");
  } catch (e) {
    console.warn("[push] registerForPushNotifications failed", e);
  }
}

/**
 * Drop the push token from the backend (called on logout) so the user
 * doesn't keep getting notifications for the previous account.
 */
export async function unregisterCurrentPushToken(): Promise<void> {
  if (Platform.OS === "web") {
    const { webPushDisable } = await import("./webPush");
    await webPushDisable().catch(() => {});
    return;
  }
  if (!currentToken) return;
  try {
    await userApi.unregisterPushToken(currentToken);
  } catch {
    // Best-effort — server-side prune job will eventually GC.
  } finally {
    currentToken = null;
  }
}

// ---------- сквозное гашение уведомлений (просьба хозяина 03.10) ----------
// Прочитал чат на компе (или здесь же) — уведомление о нём в шторке должно
// пропасть. Пока приложение живо (и в фоне, с живым WS), гасим по
// message_read своего юзера (useChats.onReadSync); после холодного старта —
// прунинг по непрочитанным (useChats.doRefresh на старте и на _ws_open).
// Убитое приложение без expo-task-manager (= нативный модуль = новый APK)
// достать нечем — уведомление пропадёт при следующем открытии. В вебе
// (PWA) уведомления живут у service worker'а: закрываем через
// registration.getNotifications(); с закрытой страницей их гасит сам SW по
// тихому пушу {type:"read"} от сервера (push.send_read_sync).
type PushData = { chat_id?: unknown; type?: string };

async function webNotifications(): Promise<Array<{ data?: PushData; close: () => void }>> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sw = (globalThis as any).navigator?.serviceWorker;
  if (!sw) return [];
  const reg = await sw.ready;
  return (await reg?.getNotifications?.()) ?? [];
}

function sameChat(d: PushData | undefined, chatId: number): boolean {
  return !!d && d.type !== "call" && d.chat_id != null && String(d.chat_id) === String(chatId);
}

export async function dismissChatNotifications(chatId: number): Promise<void> {
  if (!Number.isFinite(chatId)) return;
  try {
    if (Platform.OS === "web") {
      for (const n of await webNotifications()) {
        if (sameChat(n.data, chatId)) n.close();
      }
      return;
    }
    for (const n of await Notifications.getPresentedNotificationsAsync()) {
      if (sameChat(n.request?.content?.data as PushData | undefined, chatId)) {
        await Notifications.dismissNotificationAsync(n.request.identifier);
      }
    }
  } catch (e) {
    console.warn("[push] dismiss failed", e);
  }
}

/** Снять уведомления чатов, в которых непрочитанных уже нет (список
 *  `unread` — ответ /api/chats/unread, ключи — id чатов строками). */
export async function pruneReadNotifications(unread: Record<string, number>): Promise<void> {
  const isRead = (d: PushData | undefined) =>
    !!d && d.type !== "call" && d.chat_id != null && !((unread[String(d.chat_id)] ?? 0) > 0);
  try {
    if (Platform.OS === "web") {
      for (const n of await webNotifications()) {
        if (isRead(n.data)) n.close();
      }
      return;
    }
    for (const n of await Notifications.getPresentedNotificationsAsync()) {
      if (isRead(n.request?.content?.data as PushData | undefined)) {
        await Notifications.dismissNotificationAsync(n.request.identifier);
      }
    }
  } catch (e) {
    console.warn("[push] prune failed", e);
  }
}
