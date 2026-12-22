import { ReactNode } from "react";
import { ActivityIndicator, Pressable, Text, TextInput, View } from "react-native";

import { Icon, IconName } from "../Icon";
import { Btn } from "../primitives";
import { V2Theme, v2Label } from "../theme";

// Полосы и композер переписки нового интерфейса — чисто презентационные,
// состояние и обработчики живут в ChatScreen (та же логика, что в
// классике; ChatScreen выбирает разметку по тумблеру).

// LIVE-полоса идущего созвона
export function V2LiveBar({ t, names, count, inThisCall, onPress }: { t: V2Theme; names: string; count: number; inThisCall: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={inThisCall ? "Вернуться в созвон" : "Войти в созвон"}
      style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 10, paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: t.success + "44", backgroundColor: t.success + "12" }}>
      <View style={{ width: 7, height: 7, borderRadius: t.mono ? 0 : 4, backgroundColor: t.success, shadowColor: t.success, shadowOpacity: 0.9, shadowRadius: 6, shadowOffset: { width: 0, height: 0 } }} />
      <Text style={{ fontSize: 10.5, fontFamily: t.monoFont, fontWeight: "800", color: t.success }}>LIVE</Text>
      <Text numberOfLines={1} style={{ flex: 1, fontSize: 11.5, color: t.text, fontFamily: t.ui }}>
        созвон · {count} · <Text style={{ color: t.textDim }}>{names}</Text>
      </Text>
      <Text style={{ fontSize: 11.5, fontFamily: t.uiBold, fontWeight: "700", color: t.success }}>{inThisCall ? "вернуться" : "войти →"}</Text>
    </Pressable>
  );
}

// Плашка закрепа: «ЗАКРЕП N ИЗ 20» + превью последнего
export function V2PinBar({ t, count, author, preview, onPress }: { t: V2Theme; count: number; author: string; preview: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel="Закреплённые сообщения"
      style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 10, paddingVertical: 5, borderBottomWidth: 1, borderBottomColor: t.border, backgroundColor: t.bgSidebar }}>
      <View style={{ width: 3, height: 24, borderRadius: 2, backgroundColor: t.accent }} />
      <Icon name="pin" size={12} color={t.accent} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontSize: 10, color: t.accent, fontFamily: t.monoFont }}>{v2Label(t, `ЗАКРЕП ${count} ИЗ 20`)}</Text>
        <Text numberOfLines={1} style={{ fontSize: 11.5, color: t.text, fontFamily: t.ui }}>
          <Text style={{ color: t.textMuted }}>{author}: </Text>{preview}
        </Text>
      </View>
      <Icon name="chevron-down" size={13} color={t.textMuted} />
    </Pressable>
  );
}

// Полоса над композером: ответ / редактирование
export function V2ComposeContext({ t, title, text, onCancel }: { t: V2Theme; title: string; text: string; onCancel: () => void }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginHorizontal: 8, marginTop: 6, paddingVertical: 5, paddingHorizontal: 8, borderRadius: t.r.md, backgroundColor: t.bgPanel, borderLeftWidth: 2, borderLeftColor: t.accent }}>
      <Icon name="reply" size={12} color={t.accent} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={{ fontSize: 10.5, fontFamily: t.uiBold, fontWeight: "700", color: t.accent }}>{title}</Text>
        <Text numberOfLines={1} style={{ fontSize: 11.5, color: t.textDim, fontFamily: t.ui }}>{text}</Text>
      </View>
      <Btn t={t} size="sm" icon="x" label="Отменить" onPress={onCancel} color={t.textMuted} />
    </View>
  );
}

// Чипы «Упомянуть N»
export function V2MentionChips({ t, items, onPick }: { t: V2Theme; items: string[]; onPick: (n: string) => void }) {
  return (
    <View accessibilityLabel="Упомянуть" style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, paddingHorizontal: 8, paddingTop: 6 }}>
      {items.map((n) => (
        <Pressable key={n} onPress={() => onPick(n)} accessibilityLabel={`Упомянуть ${n}`}
          style={{ height: 28, paddingHorizontal: 10, justifyContent: "center", borderRadius: t.r.pill === 0 ? 0 : 14, backgroundColor: t.bgPanel, borderWidth: 1, borderColor: t.border }}>
          <Text style={{ color: t.text, fontFamily: t.ui, fontSize: 12.5 }}><Text style={{ color: t.accent, fontWeight: "700" }}>@</Text>{n}</Text>
        </Pressable>
      ))}
    </View>
  );
}

// Чипы вложений под «+»
export function V2AttachChips({ t, items }: { t: V2Theme; items: { icon: IconName; label: string; onPress: () => void }[] }) {
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, paddingHorizontal: 8, paddingTop: 6 }}>
      {items.map((it) => (
        <Pressable key={it.label} onPress={it.onPress} accessibilityRole="button" accessibilityLabel={it.label}
          style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 6, height: 32, paddingHorizontal: 12, borderRadius: t.r.pill === 0 ? 0 : 16, backgroundColor: pressed ? t.bgElevated : t.bgPanel, borderWidth: 1, borderColor: t.border })}>
          <Icon name={it.icon} size={14} color={t.accent} />
          <Text style={{ color: t.text, fontFamily: t.ui, fontSize: 12.5 }}>{it.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

// Строка-уведомление над композером (запись / ошибка микрофона)
export function V2Notice({ t, color, children, onPress }: { t: V2Theme; color: string; children: ReactNode; onPress?: () => void }) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={{ flexDirection: "row", alignItems: "center", gap: 8, marginHorizontal: 8, marginTop: 6, paddingVertical: 6, paddingHorizontal: 10, borderRadius: t.r.md, backgroundColor: color + "1f", borderWidth: 1, borderColor: color + "55" }}>
      <View style={{ width: 8, height: 8, borderRadius: t.mono ? 0 : 4, backgroundColor: color }} />
      <Text style={{ flex: 1, fontFamily: t.monoFont, fontSize: 11.5, color: t.text }}>{children}</Text>
    </Pressable>
  );
}

// Композер: «+», поле-пилюля, ⏰ (Заметки), отправить / микрофон / запись
export function V2Composer({ t, draft, onChangeText, attachOpen, onToggleAttach, uploading, recording, onStopRecording, onStartRecording, onCircle, onSend, isNotes, onReminder }: {
  t: V2Theme; draft: string; onChangeText: (v: string) => void; attachOpen: boolean; onToggleAttach: () => void; uploading: boolean;
  recording: boolean; onStopRecording: (send: boolean) => void; onStartRecording: () => void; onCircle?: () => void; onSend: () => void; isNotes: boolean; onReminder: () => void;
}) {
  const round = t.mono ? t.r.md : 18;
  return (
    <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 6, paddingHorizontal: 8, paddingTop: 6, paddingBottom: 8 }}>
      <Btn t={t} kind="soft" icon={attachOpen ? "x" : "plus"} label={attachOpen ? "Закрыть вложения" : "Вложение"} onPress={onToggleAttach} disabled={uploading} color={t.accent}>
        {uploading ? <ActivityIndicator size="small" color={t.accent} /> : undefined}
      </Btn>
      <View style={{ flex: 1, minHeight: 36, maxHeight: 120, justifyContent: "center", paddingHorizontal: 12, paddingVertical: 7, borderRadius: t.r.xl === 0 ? 0 : 18, backgroundColor: t.bgInput, borderWidth: 1, borderColor: t.borderStrong, flexDirection: "row", alignItems: "center", gap: 6 }}>
        {t.mono ? <Text style={{ color: t.accent, fontFamily: t.monoFont, fontSize: 14 }}>{">"}</Text> : null}
        <TextInput
          multiline
          value={draft}
          onChangeText={onChangeText}
          placeholder="Сообщение"
          placeholderTextColor={t.textMuted}
          accessibilityLabel="Сообщение"
          style={{ flex: 1, color: t.text, fontFamily: t.ui, fontSize: 14, padding: 0, maxHeight: 100 }}
        />
      </View>
      {isNotes ? <Btn t={t} kind="soft" icon="clock" label="Напоминание" onPress={onReminder} color={t.accent} /> : null}
      {recording ? (
        <>
          <Btn t={t} kind="danger" icon="x" label="Отменить запись" onPress={() => onStopRecording(false)} style={{ borderRadius: round }} />
          <Btn t={t} kind="primary" icon="send" label="Отправить голосовое" onPress={() => onStopRecording(true)} style={{ borderRadius: round }} />
        </>
      ) : draft.trim() ? (
        <Btn t={t} kind="primary" icon="send" label="Отправить" onPress={onSend} style={{ borderRadius: round }} />
      ) : (
        <>
          {onCircle ? <Btn t={t} kind="soft" icon="circle-video" label="Кружок" onPress={onCircle} color={t.accent} style={{ borderRadius: round }} /> : null}
          <Btn t={t} kind="soft" icon="mic" label="Голосовое" onPress={onStartRecording} color={t.accent} style={{ borderRadius: round }} />
        </>
      )}
    </View>
  );
}
