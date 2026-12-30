import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Alert, Platform, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Scanlines } from "../components/Scanlines";
import { XmasGarland } from "../components/XmasDecor";
import { ChatOpenParams, ChatTarget } from "../screens/chats/ChatsListPane";
import { apiErrorMessage, authApi, notesApi } from "../services/api";
import { useAuth } from "../services/AuthContext";
import { useChats } from "../services/useChats";
import { wsService } from "../services/ws";
import { Icon } from "./Icon";
import { Btn, Chip, V2Avatar } from "./primitives";
import { useV2Theme } from "./theme";
import { V2ChatRow } from "./V2ChatRow";
import { V2Header } from "./V2Header";

// Декабрь по часам телефона — гирлянда под шапкой, как в классике
const DECEMBER = [11, 0].includes(new Date().getMonth()); // декабрь и январь: гирлянда (хозяин 30.12 — оставить на Новый год)

type Filter = "all" | "unread" | "mentions" | "groups" | "dms";

interface Props {
  onOpenChat: (screen: ChatTarget, params: ChatOpenParams) => void;
  onOpenSearch: () => void;
  onOpenNewChat: () => void;
  activeChatId?: string | null;
  /** В боковой колонке широкого экрана таб-бара нет — FAB прижат к низу */
  sidebar?: boolean;
}

interface PendingUser { id: number; username: string; created_at: string }

// Список чатов нового интерфейса (макет MChats): шапка «Чаты» со своим
// аватаром и сводкой «заявки · в сети», кнопки Заметки/Поиск/Новый чат,
// чипы Все / Непрочит. / @ мне / Группы / ЛС, плашка заявок на вход у
// админа (раскрывается, одобрить/отклонить тут же), строки чатов, FAB.
export function V2ChatsPane({ onOpenChat, onOpenSearch, onOpenNewChat, activeChatId, sidebar }: Props) {
  const t = useV2Theme();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const { chats, loading, error, refresh } = useChats();
  const [filter, setFilter] = useState<Filter>("all");
  const [pending, setPending] = useState<PendingUser[]>([]);
  const [pendingOpen, setPendingOpen] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const isAdmin = !!user?.is_admin;

  // Заявки на вход — только админу: снимок + WS new_pending_user
  useEffect(() => {
    if (!isAdmin) return;
    authApi.getPendingUsers().then((r) => setPending(r.data)).catch(() => {});
    const onNew = (d: Record<string, unknown>) => {
      const id = d.id as number;
      setPending((prev) => (prev.some((p) => p.id === id) ? prev : [...prev, { id, username: d.username as string, created_at: d.created_at as string }]));
    };
    wsService.on("new_pending_user", onNew);
    return () => wsService.off("new_pending_user", onNew);
  }, [isAdmin]);

  const decide = async (id: number, approve: boolean) => {
    setBusyId(id);
    try {
      if (approve) await authApi.approveUser(id);
      else await authApi.rejectUser(id);
      setPending((p) => p.filter((x) => x.id !== id));
    } catch (e) {
      const msg = apiErrorMessage(e);
      if (Platform.OS === "web") window.alert(msg);
      else Alert.alert("Ошибка", msg);
    } finally {
      setBusyId(null);
    }
  };

  const counts = useMemo(() => {
    let unread = 0, mentions = 0;
    for (const c of chats) {
      if (c.unread) unread += 1;
      if (c.mentioned) mentions += 1;
    }
    return { unread, mentions };
  }, [chats]);

  const visible = chats.filter((c) => {
    if (filter === "groups") return c.group;
    if (filter === "dms") return !c.group;
    if (filter === "unread") return (c.unread ?? 0) > 0 || c.mentioned;
    if (filter === "mentions") return !!c.mentioned;
    return true;
  });

  const dms = chats.filter((c) => !c.group && !c.isNotes);
  const onlineFriends = dms.filter((c) => c.online).length;
  const subParts: string[] = [];
  if (isAdmin && pending.length) subParts.push(`${pending.length} ${plural(pending.length, "заявка", "заявки", "заявок")} на вход`);
  subParts.push(chats.length ? `${onlineFriends} в сети` : loading ? "загрузка…" : "нет чатов");

  const openNotes = () => {
    notesApi
      .open()
      .then((res) => onOpenChat("Chat", { chatId: String(res.data.id), name: "Заметки", isNotes: true }))
      .catch((e: unknown) => {
        const status = (e as { response?: { status?: number } })?.response?.status;
        const msg = status === 404 || status === 405 ? "Сервер ещё не обновлён до Заметок — нужен деплой сервера" : apiErrorMessage(e);
        if (Platform.OS === "web") window.alert(`Заметки: ${msg}`);
        else Alert.alert("Заметки", msg);
      });
  };

  return (
    <View style={{ flex: 1, backgroundColor: t.bg, paddingTop: sidebar ? 0 : insets.top }}>
      <View style={{ position: "relative", zIndex: 2, paddingBottom: DECEMBER ? 12 : 0, backgroundColor: t.bgHeader }}>
        <V2Header
          t={t}
          title="Чаты"
          big
          sub={subParts.join(" · ")}
          avatar={user ? <V2Avatar t={t} name={user.username} url={user.avatar_url} size={32} online /> : null}
          actions={[
            { icon: "note", label: "Заметки", onPress: openNotes },
            { icon: "search", label: "Поиск", onPress: onOpenSearch },
            { icon: "plus", label: "Новый чат", onPress: onOpenNewChat },
          ]}
        />
        {DECEMBER ? <XmasGarland bottom={-2} height={24} /> : null}
      </View>

      <View style={{ height: 44 }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 12, paddingVertical: 8, gap: 5, alignItems: "center" }}>
          <Chip t={t} active={filter === "all"} onPress={() => setFilter("all")}>Все</Chip>
          <Chip t={t} active={filter === "unread"} count={counts.unread} onPress={() => setFilter("unread")}>Непрочит.</Chip>
          <Chip t={t} active={filter === "mentions"} count={counts.mentions} color={counts.mentions ? t.accent : undefined} onPress={() => setFilter("mentions")}>@ мне</Chip>
          <Chip t={t} active={filter === "groups"} onPress={() => setFilter("groups")}>Группы</Chip>
          <Chip t={t} active={filter === "dms"} onPress={() => setFilter("dms")}>ЛС</Chip>
        </ScrollView>
      </View>

      {isAdmin && pending.length > 0 ? (
        <View style={{ marginHorizontal: 12, marginBottom: 6, borderRadius: t.r.md, backgroundColor: t.accentSoft, borderWidth: 1, borderColor: t.accent + "33", overflow: "hidden" }}>
          <Pressable
            onPress={() => setPendingOpen((o) => !o)}
            accessibilityRole="button"
            accessibilityLabel="Заявки на вход"
            style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 10, paddingVertical: 8 }}
          >
            <Icon name="users" size={14} color={t.accent} />
            <Text style={{ flex: 1, fontSize: 12, color: t.text, fontFamily: t.ui }}>
              {pending.length} {plural(pending.length, "заявка", "заявки", "заявок")} на вход
            </Text>
            <Icon name={pendingOpen ? "chevron-down" : "chevron-right"} size={13} color={t.accent} />
          </Pressable>
          {pendingOpen
            ? pending.map((p) => (
                <View key={p.id} style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 10, paddingVertical: 6, borderTopWidth: 1, borderTopColor: t.border }}>
                  <V2Avatar t={t} name={p.username} size={26} />
                  <Text numberOfLines={1} style={{ flex: 1, fontSize: 13, color: t.text, fontFamily: t.uiBold }}>{p.username}</Text>
                  {busyId === p.id ? (
                    <ActivityIndicator size="small" color={t.accent} />
                  ) : (
                    <>
                      <Btn t={t} kind="primary" size="sm" icon="check" label={`Одобрить ${p.username}`} onPress={() => decide(p.id, true)} />
                      <Btn t={t} kind="danger" size="sm" icon="x" label={`Отклонить ${p.username}`} onPress={() => decide(p.id, false)} />
                    </>
                  )}
                </View>
              ))
            : null}
        </View>
      ) : null}

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: 90 }}
        refreshControl={<RefreshControl refreshing={loading && chats.length > 0} onRefresh={refresh} tintColor={t.accent} />}
      >
        {error ? (
          <Text style={{ padding: 24, textAlign: "center", fontFamily: t.monoFont, color: t.danger, fontSize: 12 }}>{t.mono ? `! ${error}` : error}</Text>
        ) : null}
        {chats.length === 0 && loading ? (
          <View style={{ paddingVertical: 40, alignItems: "center" }}>
            <ActivityIndicator color={t.accent} />
          </View>
        ) : null}
        {visible.length === 0 && !loading && !error ? (
          <Text style={{ padding: 40, textAlign: "center", fontFamily: t.monoFont, color: t.textMuted, fontSize: 12 }}>
            {t.mono ? "// пусто" : filter === "all" ? "Пусто" : "Ничего нет"}
          </Text>
        ) : null}
        {visible.map((c) => (
          <V2ChatRow
            key={c.id}
            t={t}
            chat={c}
            active={activeChatId != null && activeChatId === c.id}
            onPress={() =>
              onOpenChat(c.group ? "GroupChat" : "Chat", {
                chatId: c.id, name: c.name, userId: c.peerId, avatarUrl: c.avatarUrl, isGroup: c.group,
                allowAllWrite: c.allowAllWrite, createdBy: c.createdBy, isNotes: c.isNotes,
              })
            }
          />
        ))}
      </ScrollView>

      <Pressable
        onPress={onOpenNewChat}
        accessibilityRole="button"
        accessibilityLabel="Новое сообщение"
        style={({ pressed }) => ({
          position: "absolute", right: 16, bottom: 16, width: 52, height: 52, borderRadius: t.mono ? t.r.md : 16,
          backgroundColor: t.accent, alignItems: "center", justifyContent: "center", opacity: pressed ? 0.8 : 1,
          shadowColor: t.decor ? t.accent : "#000", shadowOpacity: t.decor ? 0.35 : 0.4, shadowRadius: t.decor ? 14 : 10, shadowOffset: { width: 0, height: 6 }, elevation: 6,
        })}
      >
        <Icon name="edit" size={20} color={t.accentInk} strokeWidth={2} />
      </Pressable>
      <Scanlines />
    </View>
  );
}

function plural(n: number, one: string, few: string, many: string): string {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}
