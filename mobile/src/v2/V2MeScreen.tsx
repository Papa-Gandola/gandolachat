import { CommonActions } from "@react-navigation/native";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import * as ImagePicker from "expo-image-picker";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, Modal, Platform, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { BugReportModal } from "../components/BugReportModal";
import { rankLabel } from "../components/DotaRankBadge";
import { Scanlines } from "../components/Scanlines";
import { navigationRef } from "../navigation/navigationRef";
import { ProfileStackParamList } from "../navigation/types";
import { apiErrorMessage, compendiumApi, notesApi, userApi } from "../services/api";
import { useAuth } from "../services/AuthContext";
import { myVersion, useUpdateBadge } from "../services/updates";
import { useTheme, useThemeControls } from "../theme";
import { Icon, IconName } from "./Icon";
import { Btn, Card, Chip, Nick, Pill, titleOf, V2Avatar } from "./primitives";
import { refreshGas, useShell } from "./shellStore";
import { useV2Theme, V2Theme } from "./theme";
import { V2Header } from "./V2Header";

type Props = NativeStackScreenProps<ProfileStackParamList, "MyProfile">;

// Экран «Я» нового интерфейса (макет MMe): карточка профиля (аватар,
// ник с косметикой, титул, статус — правятся тут же шторкой), три плитки
// уровень / газ / место, чипы «в Доте», меню настроек строками, «Выйти».
export function V2MeScreen({ navigation }: Props) {
  const t = useV2Theme();
  const insets = useSafeAreaInsets();
  const auth = useAuth();
  const { themeId } = useThemeControls();
  const u = auth.user;
  const shell = useShell();
  const updateBadge = useUpdateBadge();
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [bugOpen, setBugOpen] = useState(false);
  const [edit, setEdit] = useState<null | { field: "username" | "status" | "about"; label: string; value: string; multiline?: boolean; max: number }>(null);
  const [place, setPlace] = useState<{ place: number; total: number } | null>(null);
  const [reminders, setReminders] = useState<number | null>(null);
  const [presenceBusy, setPresenceBusy] = useState(false);
  const [webPushOpen, setWebPushOpen] = useState(false);

  // «Я» открыли раньше Гандолиума — плитки уровня/газа тянем сами
  useEffect(() => {
    if (!shell.gas) void refreshGas();
  }, [shell.gas]);

  // Место в таблице сезона — из /compendium/season (только привязанным)
  useEffect(() => {
    if (!shell.gas?.linked || !u) return;
    compendiumApi
      .season()
      .then((r) => {
        const idx = r.data.rows.findIndex((row) => row.user_id === u.id);
        setPlace(idx >= 0 ? { place: idx + 1, total: r.data.rows.length } : null);
      })
      .catch(() => {});
  }, [shell.gas?.gas, shell.gas?.linked, u?.id]);

  useEffect(() => {
    notesApi
      .listReminders()
      .then((r) => setReminders(r.data.filter((x) => new Date(x.remind_at).getTime() > Date.now()).length))
      .catch(() => setReminders(null));
  }, []);

  const pickAvatar = async () => {
    try {
      const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.8 });
      if (res.canceled || !res.assets[0]) return;
      const a = res.assets[0];
      setAvatarBusy(true);
      const updated = await userApi.uploadAvatar({ uri: a.uri, name: a.fileName ?? `avatar_${Date.now()}.jpg`, type: a.mimeType ?? "image/jpeg" });
      auth.updateUser(updated);
    } catch (err) {
      alertErr("Не удалось обновить аватар", apiErrorMessage(err));
    } finally {
      setAvatarBusy(false);
    }
  };

  const save = useCallback(
    async (field: "username" | "status" | "about", value: string) => {
      const res = await userApi.updateProfile({ [field]: value });
      auth.updateUser(res.data);
    },
    [auth],
  );

  const togglePresence = async () => {
    if (!u || presenceBusy) return;
    setPresenceBusy(true);
    try {
      const res = await userApi.updateProfile({ dota_presence_visible: !(u.dota_presence_visible !== false) });
      auth.updateUser(res.data);
    } catch (e) {
      alertErr("Ошибка", apiErrorMessage(e));
    } finally {
      setPresenceBusy(false);
    }
  };

  const openNotes = () => {
    notesApi
      .open()
      .then((res) => {
        if (!navigationRef.isReady()) return;
        navigationRef.dispatch(
          CommonActions.navigate("Main", {
            screen: "Chats",
            params: { screen: "Chat", params: { chatId: String(res.data.id), name: "Заметки", isNotes: true }, pop: true },
          }),
        );
      })
      .catch((e: unknown) => alertErr("Заметки", apiErrorMessage(e)));
  };

  const linked = !!u?.dota_account_id;
  const rank = rankLabel(u?.dota_rank_tier, u?.dota_leaderboard_rank);
  const invisible = u?.dota_presence_visible === false;
  const gas = shell.gas;
  const title = titleOf(u);

  const rows: { icon: IconName; label: string; sub?: string | null; color?: string; badge?: number | null; onPress: () => void }[] = [
    {
      icon: "pad", label: "Dota 2 и Steam",
      sub: linked ? `привязан${rank ? ` · ${rank}` : ""}` : "не привязан — задания и газ не считаются",
      color: linked ? t.success : undefined,
      onPress: () => navigation.navigate("ProfileDota"),
    },
    ...(Platform.OS === "web" ? [{ icon: "bell" as IconName, label: "Уведомления", sub: "push в браузере", onPress: () => setWebPushOpen(true) }] : []),
    {
      icon: "palette", label: "Оформление",
      sub: themeId === "neo" ? "Neo Venezia · новый интерфейс" : "Discord · Midnight Lagoon · новый интерфейс",
      onPress: () => navigation.navigate("Settings"),
    },
    {
      icon: "clock", label: "Напоминания",
      sub: reminders == null ? "в Заметках" : reminders ? `${reminders} впереди` : "нет запланированных",
      onPress: openNotes,
    },
    {
      icon: "reset", label: "Обновления", sub: myVersion(), badge: updateBadge || null, color: updateBadge ? t.info : undefined,
      onPress: () => navigation.navigate("Updates"),
    },
    { icon: "lock", label: "Пароль", sub: "сменить пароль", onPress: () => navigation.navigate("ProfileSecurity") },
    { icon: "bug", label: "Нашёл баг", sub: "отправить логи хозяину", onPress: () => setBugOpen(true) },
    ...(u?.is_admin ? [{ icon: "users" as IconName, label: "Админка", sub: "заявки на вход · очистка сообщений", onPress: () => navigation.navigate("Settings") }] : []),
  ];
  return (
    <View style={{ flex: 1, backgroundColor: t.bg, paddingTop: insets.top }}>
      <V2Header t={t} title="Я" big actions={[{ icon: "gear", label: "Настройки", onPress: () => navigation.navigate("Settings") }]} />
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 14, paddingBottom: 24 }}>
        <Card t={t} style={{ flexDirection: "row", alignItems: "center", gap: 14, padding: 14 }}>
          <View style={{ position: "relative" }}>
            <Pressable onPress={pickAvatar} disabled={avatarBusy} accessibilityRole="button" accessibilityLabel="Сменить фото">
              <V2Avatar t={t} name={u?.username ?? "?"} url={u?.avatar_url} size={64} />
              {avatarBusy ? (
                <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center" }}>
                  <ActivityIndicator color={t.accent} />
                </View>
              ) : null}
            </Pressable>
            <View style={{ position: "absolute", right: -4, bottom: -4 }}>
              <Btn t={t} kind="primary" size="sm" icon="edit" label="Сменить фото" onPress={pickAvatar} />
            </View>
          </View>
          <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
            <Pressable
              onPress={() => setEdit({ field: "username", label: "Никнейм", value: u?.username ?? "", max: 32 })}
              accessibilityRole="button"
              accessibilityLabel="Изменить никнейм"
              style={{ flexDirection: "row", alignItems: "center", gap: 6 }}
            >
              <Nick t={t} name={u?.username ?? "—"} user={u} size={15} withLevel />
              <Icon name="edit" size={11} color={t.accent} />
            </Pressable>
            {title ? (
              <Text numberOfLines={1} style={{ fontSize: 11, color: t.textMuted, fontFamily: t.monoFont }}>
                {t.mono ? `// ${title}` : title}
              </Text>
            ) : null}
            <Pressable
              onPress={() => setEdit({ field: "status", label: "Статус", value: u?.status ?? "", max: 50 })}
              accessibilityRole="button"
              accessibilityLabel="Изменить статус"
              style={{ flexDirection: "row", alignItems: "center", gap: 6 }}
            >
              <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 12, color: u?.status ? t.textDim : t.textMuted, fontFamily: t.ui, fontStyle: u?.status ? "normal" : "italic" }}>
                {u?.status || "статус не задан"}
              </Text>
              <Icon name="edit" size={11} color={t.accent} />
            </Pressable>
          </View>
        </Card>

        <View style={{ flexDirection: "row", gap: 6, marginTop: 10 }}>
          <Stat t={t} label="уровень" value={gas?.linked ? String(gas.level) : "—"} color={t.gas} />
          <Stat t={t} label="газ ⛽" value={gas?.linked ? String(gas.gas) : "—"} color={t.gas} />
          <Stat t={t} label="место" value={place ? `${place.place} / ${place.total}` : "—"} />
        </View>

        {linked ? (
          <View style={{ flexDirection: "row", gap: 6, marginTop: 10, flexWrap: "wrap" }}>
            <Chip t={t} active icon="pad">по Steam</Chip>
            <Chip t={t} active={invisible} icon={invisible ? "eye-off" : "eye"} onPress={togglePresence} testLabel="Невидимка в Доте">
              {invisible ? "невидимка" : "видно, что в Доте"}
            </Chip>
          </View>
        ) : null}

        <Pressable
          onPress={() => setEdit({ field: "about", label: "О себе", value: u?.about ?? "", multiline: true, max: 500 })}
          accessibilityRole="button"
          accessibilityLabel="Изменить «о себе»"
          style={{ marginTop: 12, paddingVertical: 10, paddingHorizontal: 4, borderBottomWidth: 1, borderBottomColor: t.border, flexDirection: "row", alignItems: "center", gap: 12 }}
        >
          <RowIcon t={t} icon="note" />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={{ fontSize: 13.5, color: t.text, fontFamily: t.ui }}>О себе</Text>
            <Text numberOfLines={2} style={{ fontSize: 11, color: u?.about ? t.textDim : t.textMuted, fontFamily: t.ui, fontStyle: u?.about ? "normal" : "italic" }}>
              {u?.about || "ничего не заполнено"}
            </Text>
          </View>
          <Icon name="edit" size={13} color={t.accent} />
        </Pressable>

        {rows.map((r) => (
          <Pressable
            key={r.label}
            onPress={r.onPress}
            accessibilityRole="button"
            accessibilityLabel={r.label}
            style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 11, paddingHorizontal: 4, borderBottomWidth: 1, borderBottomColor: t.border, backgroundColor: pressed ? t.bgHover : "transparent" })}
          >
            <RowIcon t={t} icon={r.icon} color={r.color} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={{ fontSize: 13.5, color: t.text, fontFamily: t.ui }}>{r.label}</Text>
              {r.sub ? <Text numberOfLines={1} style={{ fontSize: 11, color: r.color ?? t.textMuted, fontFamily: t.monoFont }}>{r.sub}</Text> : null}
            </View>
            {r.badge ? <Pill t={t} color={t.info} ink={t.accentInk}>{r.badge}</Pill> : null}
            <Icon name="chevron-right" size={14} color={t.textMuted} />
          </Pressable>
        ))}

        <Pressable
          onPress={() => auth.signOut()}
          accessibilityRole="button"
          accessibilityLabel="Выйти"
          style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 14, paddingHorizontal: 4, opacity: pressed ? 0.7 : 1 })}
        >
          <RowIcon t={t} icon="logout" color={t.danger} />
          <Text style={{ fontSize: 13.5, color: t.danger, fontFamily: t.ui }}>Выйти</Text>
        </Pressable>
      </ScrollView>

      <EditSheet t={t} edit={edit} onClose={() => setEdit(null)} onSave={save} />
      <BugReportModal visible={bugOpen} onClose={() => setBugOpen(false)} />
      {Platform.OS === "web" ? <WebPushSheet t={t} visible={webPushOpen} onClose={() => setWebPushOpen(false)} /> : null}
      <Scanlines />
    </View>
  );
}

function alertErr(title: string, msg: string) {
  if (Platform.OS === "web") window.alert(`${title}: ${msg}`);
  else Alert.alert(title, msg);
}

function Stat({ t, label, value, color }: { t: V2Theme; label: string; value: string; color?: string }) {
  return (
    <View style={{ flex: 1, paddingVertical: 8, paddingHorizontal: 6, borderRadius: t.r.md, backgroundColor: t.bgCard, borderWidth: 1, borderColor: t.border, alignItems: "center" }}>
      <Text style={{ fontFamily: t.monoFont, fontSize: 15, fontWeight: "800", color: color ?? t.text }}>{value}</Text>
      <Text style={{ fontSize: 9.5, color: t.textMuted, fontFamily: t.ui, textTransform: "uppercase", letterSpacing: 0.5, marginTop: 2 }}>{label}</Text>
    </View>
  );
}

function RowIcon({ t, icon, color }: { t: V2Theme; icon: IconName; color?: string }) {
  return (
    <View style={{ width: 32, height: 32, borderRadius: t.r.md, backgroundColor: t.bgPanel, alignItems: "center", justifyContent: "center" }}>
      <Icon name={icon} size={16} color={color ?? t.textDim} />
    </View>
  );
}

// Шторка правки поля профиля (ник / статус / о себе)
function EditSheet({ t, edit, onClose, onSave }: {
  t: V2Theme; edit: null | { field: "username" | "status" | "about"; label: string; value: string; multiline?: boolean; max: number };
  onClose: () => void; onSave: (field: "username" | "status" | "about", value: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    setDraft(edit?.value ?? "");
    setErr(null);
  }, [edit]);
  if (!edit) return null;
  const submit = async () => {
    setBusy(true);
    setErr(null);
    try {
      await onSave(edit.field, draft.trim());
      onClose();
    } catch (e) {
      setErr(apiErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <Pressable onPress={onClose} style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.55)", justifyContent: "flex-end" }}>
        <Pressable onPress={() => {}} style={{ backgroundColor: t.bgElevated, borderTopLeftRadius: t.r.xl, borderTopRightRadius: t.r.xl, padding: 16, paddingBottom: 28, gap: 10, borderTopWidth: 1, borderColor: t.borderStrong }}>
          <Text style={{ fontSize: 10, fontFamily: t.monoFont, fontWeight: "700", letterSpacing: 1, color: t.textMuted, textTransform: "uppercase" }}>
            {t.mono ? `// ${edit.label}` : edit.label}
          </Text>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            autoFocus
            multiline={edit.multiline}
            maxLength={edit.max}
            accessibilityLabel={edit.label}
            placeholderTextColor={t.textMuted}
            style={{ fontFamily: t.ui, fontSize: 15, color: t.text, backgroundColor: t.bgInput, borderRadius: t.r.md, borderWidth: 1, borderColor: t.accent, paddingHorizontal: 12, paddingVertical: 10, minHeight: edit.multiline ? 90 : undefined, textAlignVertical: "top" }}
          />
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Text style={{ flex: 1, fontSize: 10.5, fontFamily: t.monoFont, color: err ? t.danger : t.textMuted }}>{err ?? `${draft.length} / ${edit.max}`}</Text>
            <Pressable onPress={onClose} accessibilityRole="button" style={{ paddingHorizontal: 14, height: 36, justifyContent: "center", borderRadius: t.r.md, borderWidth: 1, borderColor: t.border }}>
              <Text style={{ fontFamily: t.ui, fontSize: 13, color: t.textDim }}>Отмена</Text>
            </Pressable>
            <Pressable onPress={submit} disabled={busy} accessibilityRole="button" accessibilityLabel="Сохранить" style={{ paddingHorizontal: 16, height: 36, justifyContent: "center", borderRadius: t.r.md, backgroundColor: t.accent, opacity: busy ? 0.6 : 1 }}>
              {busy ? <ActivityIndicator size="small" color={t.accentInk} /> : <Text style={{ fontFamily: t.uiBold, fontWeight: "700", fontSize: 13, color: t.accentInk }}>Сохранить</Text>}
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

// Web Push в PWA: включение обязано идти от жеста (iOS), поэтому шторка с
// кнопкой, а не авто-подписка (логика как в классическом WebPushRow)
function WebPushSheet({ t, visible, onClose }: { t: V2Theme; visible: boolean; onClose: () => void }) {
  const [state, setState] = useState<import("../services/webPush").WebPushState | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!visible) return;
    import("../services/webPush").then((m) => m.webPushState().then(setState)).catch(() => {});
  }, [visible]);
  if (!visible) return null;
  const toggle = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const m = await import("../services/webPush");
      if (state === "on") {
        await m.webPushDisable();
        setState("off");
      } else if (state === "off") setState(await m.webPushEnable());
      else alertErr("Уведомления запрещены", "Разреши их для этого сайта в настройках браузера (или переустанови ярлык) и попробуй снова.");
    } finally {
      setBusy(false);
    }
  };
  const label = state === "on" ? "включены" : state === "denied" ? "запрещены в браузере" : state === "unsupported" ? "браузер не умеет" : state === "off" ? "выключены" : "…";
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <Pressable onPress={onClose} style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.55)", justifyContent: "flex-end" }}>
        <Pressable onPress={() => {}} style={{ backgroundColor: t.bgElevated, borderTopLeftRadius: t.r.xl, borderTopRightRadius: t.r.xl, padding: 16, paddingBottom: 28, gap: 12, borderTopWidth: 1, borderColor: t.borderStrong }}>
          <Text style={{ fontSize: 10, fontFamily: t.monoFont, fontWeight: "700", letterSpacing: 1, color: t.textMuted, textTransform: "uppercase" }}>{t.mono ? "// УВЕДОМЛЕНИЯ" : "Уведомления"}</Text>
          <Text style={{ fontSize: 13, color: t.text, fontFamily: t.ui }}>Push в браузере: {label}</Text>
          <Text style={{ fontSize: 11.5, color: t.textMuted, fontFamily: t.ui, lineHeight: 16 }}>Сообщения, звонки и созывы приходят, даже когда вкладка закрыта. На iPhone — только с ярлыка на экране «Домой».</Text>
          {state === "on" || state === "off" || state === "denied" ? (
            <Pressable onPress={toggle} disabled={busy} accessibilityRole="button" accessibilityLabel={state === "on" ? "Выключить уведомления" : "Включить уведомления"} style={{ height: 40, borderRadius: t.r.md, backgroundColor: state === "on" ? t.bgPanel : t.accent, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: state === "on" ? t.border : t.accent }}>
              {busy ? <ActivityIndicator size="small" color={t.accent} /> : <Text style={{ fontFamily: t.uiBold, fontWeight: "700", fontSize: 13, color: state === "on" ? t.text : t.accentInk }}>{state === "on" ? "Выключить" : "Включить"}</Text>}
            </Pressable>
          ) : null}
        </Pressable>
      </Pressable>
    </Modal>
  );
}
