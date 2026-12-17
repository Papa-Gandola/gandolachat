import { Pressable, Text, View } from "react-native";

import { Btn, V2Avatar } from "../primitives";
import { V2Theme } from "../theme";

// Шапка переписки нового интерфейса (макет MHeader в чате): назад,
// аватар чата, имя + подзаголовок (печатает / в сети / участники /
// созвон), кнопки поиск · звук · столы · позвонить.
interface Props {
  t: V2Theme;
  name: string;
  avatarUrl?: string | null;
  kind: "user" | "group" | "notes";
  online?: boolean;
  sub: string | null;
  subColor?: string;
  onBack: () => void;
  onOpenInfo?: () => void;
  onSearch: () => void;
  muted: boolean;
  onToggleMute: () => void;
  onPoker?: () => void;
  callColor: string;
  callDisabled: boolean;
  onCall: () => void;
}

export function V2ChatHeader({ t, name, avatarUrl, kind, online, sub, subColor, onBack, onOpenInfo, onSearch, muted, onToggleMute, onPoker, callColor, callDisabled, onCall }: Props) {
  return (
    <View style={{ minHeight: 52, flexDirection: "row", alignItems: "center", gap: 8, paddingLeft: 4, paddingRight: 6, paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: t.border, backgroundColor: t.bgHeader }}>
      <Btn t={t} icon="arrow-left" label="Назад" onPress={onBack} color={t.text} />
      <Pressable onPress={onOpenInfo} disabled={!onOpenInfo} accessibilityRole="button" accessibilityLabel={`Информация: ${name}`} style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 10 }}>
        <V2Avatar t={t} name={name} url={avatarUrl} size={34} kind={kind} online={online} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={1} accessibilityRole="header" style={{ fontSize: 14.5, fontFamily: t.uiBold, fontWeight: "700", color: t.text }}>{name}</Text>
          {sub ? (
            <Text numberOfLines={1} style={{ fontSize: 11, color: subColor ?? t.textMuted, fontFamily: t.mono ? t.monoFont : t.ui, marginTop: 1 }}>
              {t.mono ? `> ${sub}` : sub}
            </Text>
          ) : null}
        </View>
      </Pressable>
      <Btn t={t} icon="search" label="Поиск по сообщениям" onPress={onSearch} color={t.textDim} />
      <Btn t={t} icon={muted ? "bell-off" : "bell"} label={muted ? "Включить уведомления чата" : "Выключить уведомления чата"} onPress={onToggleMute} color={muted ? t.textMuted : t.textDim} />
      {onPoker ? <Btn t={t} icon="cards" label="Покерные столы" onPress={onPoker} color={t.textDim} /> : null}
      <Btn t={t} icon="phone" label="Позвонить" onPress={onCall} disabled={callDisabled} color={callColor} />
    </View>
  );
}
