import { ReactNode } from "react";
import { Text, View } from "react-native";

import { Btn } from "./primitives";
import { IconName } from "./Icon";
import { V2Theme } from "./theme";

// Шапка экрана нового интерфейса (макет MHeader): «назад» слева (если
// задан onBack), аватар/иконка, заголовок крупный или обычный с подзаголовком,
// кнопки-иконки справа.
export interface HeaderAction { icon: IconName; label: string; onPress: () => void; color?: string }

export function V2Header({ t, title, sub, big, onBack, avatar, actions = [], children }: {
  t: V2Theme; title: string; sub?: string | null; big?: boolean; onBack?: () => void;
  avatar?: ReactNode; actions?: HeaderAction[]; children?: ReactNode;
}) {
  return (
    <View
      style={{
        minHeight: 52, flexDirection: "row", alignItems: "center", gap: 10, paddingLeft: onBack ? 6 : 14, paddingRight: 8,
        paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: t.border, backgroundColor: t.bgHeader,
      }}
    >
      {onBack ? <Btn t={t} icon="arrow-left" label="Назад" onPress={onBack} color={t.text} /> : null}
      {avatar}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} accessibilityRole="header" style={{ fontSize: big ? 18 : 14.5, fontFamily: t.uiBold, fontWeight: "700", color: t.text, textTransform: t.mono && big ? "uppercase" : "none" }}>
          {title}
        </Text>
        {sub ? (
          <Text numberOfLines={1} style={{ fontSize: 11, color: t.textMuted, fontFamily: t.mono ? t.monoFont : t.ui, marginTop: 1 }}>
            {t.mono ? `> ${sub}` : sub}
          </Text>
        ) : null}
      </View>
      {children}
      {actions.map((a) => (
        <Btn key={a.icon + a.label} t={t} icon={a.icon} label={a.label} onPress={a.onPress} color={a.color ?? t.text} />
      ))}
    </View>
  );
}
