import { ReactNode } from "react";
import { Image, Pressable, StyleProp, Text, TextStyle, View, ViewStyle } from "react-native";

import { API_URL } from "../services/config";
import { Icon, IconName } from "./Icon";
import { avatarRadius, V2Theme, v2Label } from "./theme";

// Мелкие кирпичи нового интерфейса мобилки — порт `v2/tokens.jsx` дизайнера
// и десктопных `v2/primitives.tsx` на react-native. Все принимают тему `t`
// (useV2Theme), чтобы таб-бар, список чатов и экраны собирались из одних
// деталей в обеих шкурках.

const AVATAR_COLORS = ["#5865f2", "#57f287", "#fee75c", "#ed4245", "#eb459e", "#faa61a", "#00b0f4"];
export function stringToColor(str: string): string {
  let hash = 0;
  for (let i = 0; i < str.length; i++) hash = str.charCodeAt(i) + ((hash << 5) - hash);
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
}

function resolveUri(uri: string | null | undefined): string | null {
  if (!uri) return null;
  if (uri.startsWith("http://") || uri.startsWith("https://")) return uri;
  return `${API_URL}${uri.startsWith("/") ? "" : "/"}${uri}`;
}

// Аватар: картинка или инициал на цвете от имени; группа — # на синем,
// Заметки — блокнот на мягком акценте. online/inDota — точка в углу (в Neo
// — квадрат со свечением).
export function V2Avatar({ t, name, url, size = 32, kind = "user", online, inDota, color }: {
  t: V2Theme; name: string; url?: string | null; size?: number;
  kind?: "user" | "group" | "notes";
  online?: boolean; inDota?: boolean;
  /** Цвет подложки инициала (дефолт — от имени) */
  color?: string;
}) {
  const radius = kind === "user" ? avatarRadius(t, size) : t.r.avatarGroup;
  const src = resolveUri(url);
  const bg = kind === "group" ? "#4a3fb8" : kind === "notes" ? t.accentSoft : color ?? stringToColor(name || "?");
  const dot = Math.max(9, Math.round(size * 0.3));
  return (
    <View style={{ width: size, height: size, position: "relative" }}>
      {src ? (
        <Image source={{ uri: src }} style={{ width: size, height: size, borderRadius: radius, backgroundColor: bg }} />
      ) : (
        <View style={{ width: size, height: size, borderRadius: radius, backgroundColor: bg, alignItems: "center", justifyContent: "center" }}>
          {kind === "group" ? (
            <Icon name="hash" size={Math.round(size * 0.47)} color="#fff" strokeWidth={2} />
          ) : kind === "notes" ? (
            <Icon name="note" size={Math.round(size * 0.5)} color={t.accent} />
          ) : (
            <Text style={{ color: "#fff", fontFamily: t.uiBold, fontWeight: "700", fontSize: Math.round(size * 0.42) }}>
              {(name || "?").charAt(0).toUpperCase()}
            </Text>
          )}
        </View>
      )}
      {online || inDota ? (
        <View
          accessibilityLabel={inDota ? "в Доте" : "онлайн"}
          style={{
            position: "absolute", right: -2, bottom: -2, width: dot, height: dot,
            borderRadius: t.mono ? 0 : dot / 2, backgroundColor: inDota ? t.danger : t.success,
            borderWidth: 2, borderColor: t.bgSidebar,
            ...(t.decor ? { shadowColor: inDota ? t.danger : t.success, shadowOpacity: 0.9, shadowRadius: 6, shadowOffset: { width: 0, height: 0 } } : {}),
          }}
        />
      ) : null}
    </View>
  );
}

// Косметика Гандолиума у ника: цвет, свечение, значок, звезда, титул
export interface CosUserLite {
  comp_color?: string | null;
  comp_badge?: boolean;
  comp_title?: string | null;
  comp_max_level?: number;
  comp_extra?: { badge_emoji?: string; glow?: boolean; custom_title?: string; star?: boolean } | null;
}

export function titleOf(u?: CosUserLite | null): string | null {
  if (!u) return null;
  return u.comp_extra?.custom_title || u.comp_title || null;
}

export function Nick({ t, name, user, size = 13, withTitle, withLevel, style }: {
  t: V2Theme; name: string; user?: CosUserLite | null; size?: number;
  withTitle?: boolean; withLevel?: boolean; style?: StyleProp<ViewStyle>;
}) {
  const color = user?.comp_color || t.text;
  const title = withTitle ? titleOf(user) : null;
  const glow: TextStyle = user?.comp_extra?.glow
    ? { textShadowColor: color, textShadowRadius: 8, textShadowOffset: { width: 0, height: 0 } }
    : {};
  return (
    <View style={[{ flexDirection: "row", alignItems: "center", gap: 5, minWidth: 0, flexShrink: 1 }, style]}>
      <Text numberOfLines={1} style={{ color, fontFamily: t.uiBold, fontWeight: "600", fontSize: size, flexShrink: 1, ...glow }}>
        {name}
      </Text>
      {user?.comp_badge ? <Text style={{ fontSize: size - 1 }}>{user.comp_extra?.badge_emoji || "⛽"}</Text> : null}
      {user?.comp_extra?.star ? <Text style={{ fontSize: size - 1 }}>⭐</Text> : null}
      {withLevel && user?.comp_max_level ? (
        <View style={{ paddingHorizontal: 4, height: 16, borderWidth: 1, borderColor: t.gas + "55", borderRadius: t.r.xs, justifyContent: "center" }}>
          <Text style={{ fontSize: 9.5, fontFamily: t.monoFont, color: t.gas, fontWeight: "700" }}>{user.comp_max_level}</Text>
        </View>
      ) : null}
      {title ? (
        <Text numberOfLines={1} style={{ fontSize: size - 3, color: t.textMuted, fontFamily: t.monoFont, fontStyle: t.mono ? "normal" : "italic", flexShrink: 1 }}>
          {t.mono ? `// ${title}` : title}
        </Text>
      ) : null}
    </View>
  );
}

// Пилюля-счётчик
export function Pill({ t, children, color, ink, style, label }: {
  t: V2Theme; children: ReactNode; color?: string; ink?: string; style?: StyleProp<ViewStyle>; label?: string;
}) {
  return (
    <View
      accessibilityLabel={label}
      style={[{
        minWidth: 18, height: 18, paddingHorizontal: 5, borderRadius: t.r.pill === 0 ? 0 : 9,
        backgroundColor: color ?? t.accent, alignItems: "center", justifyContent: "center",
      }, style]}
    >
      <Text style={{ fontFamily: t.monoFont, fontWeight: "800", fontSize: 10.5, color: ink ?? t.accentInk }}>{children}</Text>
    </View>
  );
}

// Чип-фильтр: подпись + счётчик, активный залит мягким акцентом
export function Chip({ t, children, active, count, icon, onPress, color, style, testLabel }: {
  t: V2Theme; children: string; active?: boolean; count?: number | null; icon?: IconName;
  onPress?: () => void; color?: string; style?: StyleProp<ViewStyle>; testLabel?: string;
}) {
  const fg = active ? t.accent : color ?? t.textDim;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: !!active }}
      accessibilityLabel={testLabel ?? children}
      style={({ pressed }) => [{
        flexDirection: "row", alignItems: "center", gap: 5, height: 28, paddingHorizontal: 10,
        borderRadius: t.r.pill === 0 ? 0 : 14, borderWidth: 1,
        borderColor: active ? t.accent + "66" : color ? color + "66" : t.border,
        backgroundColor: active ? t.accentSoft : pressed ? t.bgHover : "transparent",
      }, style]}
    >
      {icon ? <Icon name={icon} size={12} color={fg} /> : null}
      <Text style={{ fontSize: 11.5, fontFamily: t.ui, fontWeight: "600", color: fg, textTransform: t.mono ? "uppercase" : "none", letterSpacing: t.mono ? 0.4 : 0 }}>
        {children}
      </Text>
      {count != null && count > 0 ? (
        <Text style={{ fontSize: 10.5, fontFamily: t.monoFont, fontWeight: "700", color: active ? t.accent : t.textMuted }}>{count > 99 ? "99+" : count}</Text>
      ) : null}
    </Pressable>
  );
}

// Кнопка-иконка: ghost (прозрачная) / soft (панель) / primary (акцент) /
// accentSoft / danger. Размеры md 36, sm 28.
export type BtnKind = "ghost" | "soft" | "primary" | "accentSoft" | "danger";
export function Btn({ t, icon, label, kind = "ghost", size = "md", onPress, disabled, color, style, children }: {
  t: V2Theme; icon?: IconName; label: string; kind?: BtnKind; size?: "md" | "sm";
  onPress?: () => void; disabled?: boolean; color?: string; style?: StyleProp<ViewStyle>; children?: ReactNode;
}) {
  const px = size === "sm" ? 28 : 36;
  const bg = kind === "primary" ? t.accent : kind === "soft" ? t.bgPanel : kind === "accentSoft" ? t.accentSoft : kind === "danger" ? t.danger + "26" : "transparent";
  const fg = color ?? (kind === "primary" ? t.accentInk : kind === "accentSoft" ? t.accent : kind === "danger" ? t.danger : t.textDim);
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [{
        width: px, height: px, borderRadius: t.r.md, backgroundColor: pressed && kind === "ghost" ? t.bgHover : bg,
        alignItems: "center", justifyContent: "center", opacity: disabled ? 0.4 : pressed ? 0.75 : 1,
      }, style]}
    >
      {children ?? (icon ? <Icon name={icon} size={size === "sm" ? 14 : 18} color={fg} /> : null)}
    </Pressable>
  );
}

// Полоса прогресса
export function Bar({ t, value, max, color, height = 6, style }: {
  t: V2Theme; value: number; max: number; color?: string; height?: number; style?: StyleProp<ViewStyle>;
}) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return (
    <View style={[{ height, backgroundColor: t.border, borderRadius: t.mono ? 0 : height / 2, overflow: "hidden" }, style]}>
      <View style={{ width: `${pct}%`, height: "100%", backgroundColor: color ?? t.accent }} />
    </View>
  );
}

// Угловые скобки Neo на карточках
export function Corners({ t, size = 8, color }: { t: V2Theme; size?: number; color?: string }) {
  if (!t.decor) return null;
  const c = color ?? t.accent;
  const base: ViewStyle = { position: "absolute", width: size, height: size, borderColor: c };
  return (
    <>
      <View pointerEvents="none" style={[base, { top: -1, left: -1, borderTopWidth: 1, borderLeftWidth: 1 }]} />
      <View pointerEvents="none" style={[base, { top: -1, right: -1, borderTopWidth: 1, borderRightWidth: 1 }]} />
      <View pointerEvents="none" style={[base, { bottom: -1, left: -1, borderBottomWidth: 1, borderLeftWidth: 1 }]} />
      <View pointerEvents="none" style={[base, { bottom: -1, right: -1, borderBottomWidth: 1, borderRightWidth: 1 }]} />
    </>
  );
}

// Подпись раздела («// ГРУППЫ» в Neo)
export function SectionLabel({ t, children, right, style }: { t: V2Theme; children: string; right?: ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[{ flexDirection: "row", alignItems: "center", paddingHorizontal: 14, paddingTop: 12, paddingBottom: 6 }, style]}>
      <Text style={{ flex: 1, fontSize: 10, fontFamily: t.monoFont, fontWeight: "700", letterSpacing: 1, color: t.textMuted, textTransform: "uppercase" }}>
        {v2Label(t, children)}
      </Text>
      {right}
    </View>
  );
}

// Карточка (панель с рамкой и скобками Neo)
export function Card({ t, children, style }: { t: V2Theme; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[{ backgroundColor: t.bgCard, borderWidth: 1, borderColor: t.border, borderRadius: t.r.lg, position: "relative" }, style]}>
      <Corners t={t} />
      {children}
    </View>
  );
}
