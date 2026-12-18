import { Pressable, Text, View } from "react-native";

import { ChatRowData } from "../components/ChatRow";
import { FormattedText } from "../components/FormattedText";
import { Icon } from "./Icon";
import { Pill, V2Avatar } from "./primitives";
import { V2Theme } from "./theme";

// Строка чата нового интерфейса (макет V2ChatRow): аватар 40, имя жирнее
// при непрочитанных, время моноширинным, превью последнего сообщения
// (или «печатает…»), пилюли «@» и непрочитанных, замьюченный — приглушён.
export function V2ChatRow({ t, chat, onPress, active }: { t: V2Theme; chat: ChatRowData; onPress?: () => void; active?: boolean }) {
  const subColor = chat.typing ? t.accent : chat.unread ? t.textDim : t.textMuted;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={chat.name}
      style={({ pressed }) => ({
        flexDirection: "row", alignItems: "center", gap: 10,
        paddingVertical: 8, paddingHorizontal: 10, marginHorizontal: t.mono ? 0 : 6, marginVertical: t.mono ? 0 : 1,
        borderRadius: t.r.md, opacity: chat.muted ? 0.6 : 1,
        backgroundColor: active ? t.bgActive : pressed ? t.bgHover : "transparent",
        borderLeftWidth: t.mono ? 2 : 0, borderLeftColor: active ? t.accent : "transparent",
      })}
    >
      {!t.mono && active ? (
        <View style={{ position: "absolute", left: -6, top: 10, bottom: 10, width: 3, borderRadius: 2, backgroundColor: t.accent }} />
      ) : null}
      <V2Avatar
        t={t}
        name={chat.name}
        url={chat.avatarUrl}
        size={40}
        kind={chat.isNotes ? "notes" : chat.group ? "group" : "user"}
        online={chat.online}
        color={chat.color}
      />
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: "row", alignItems: "baseline", gap: 6 }}>
          <Text numberOfLines={1} style={{ flex: 1, color: t.text, fontSize: 13.5, fontFamily: chat.unread ? t.uiBold : t.ui, fontWeight: chat.unread ? "600" : "500" }}>
            {chat.name}
          </Text>
          {chat.muted ? <Icon name="bell-off" size={11} color={t.textMuted} /> : null}
          <Text style={{ color: chat.unread ? t.accent : t.textMuted, fontSize: 10, fontFamily: t.monoFont }}>{chat.ts}</Text>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 2 }}>
          {chat.typing ? (
            <Text numberOfLines={1} style={{ flex: 1, color: subColor, fontSize: 12, fontFamily: t.ui, fontStyle: t.mono ? "normal" : "italic" }}>
              {t.mono ? "> печатает…" : "печатает…"}
            </Text>
          ) : (
            <FormattedText
              numberOfLines={1}
              noBold
              staticSpoiler
              text={(chat.lastStatus ? "✓ " : "") + chat.last}
              style={{ flex: 1, color: subColor, fontSize: 12, fontFamily: t.ui }}
            />
          )}
          {chat.mentioned ? <Pill t={t} color={t.danger} ink="#fff" label="Тебя упомянули">@</Pill> : null}
          {chat.unread ? (
            <Pill t={t} color={chat.muted ? t.textMuted : t.accent} ink={chat.muted ? t.bg : t.accentInk}>
              {chat.unread > 99 ? "99+" : chat.unread}
            </Pill>
          ) : null}
        </View>
      </View>
    </Pressable>
  );
}
