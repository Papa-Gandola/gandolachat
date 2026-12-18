import { BottomTabBarProps } from "@react-navigation/bottom-tabs";
import { Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon, IconName } from "./Icon";
import { Pill } from "./primitives";
import { useGasWatch, useShell } from "./shellStore";
import { useV2Theme } from "./theme";

// Нижний таб-бар нового интерфейса (макет MTabBar): ЧАТЫ с бейджем
// непрочитанных / ⛽ ГАНДОЛИУМ с тонкой полосой газа до следующего уровня /
// Я. Активная вкладка — акцент на мягкой подложке.
interface TabSpec { routeName: string; label: string; icon?: IconName; emoji?: string }

const TABS: TabSpec[] = [
  { routeName: "Chats", label: "Чаты", icon: "chat" },
  { routeName: "Compendium", label: "Гандолиум", emoji: "⛽" },
  { routeName: "Profile", label: "Я", icon: "user" },
];

export function V2TabBar({ state, navigation }: BottomTabBarProps) {
  const t = useV2Theme();
  const insets = useSafeAreaInsets();
  const shell = useShell();
  useGasWatch(true);
  const activeRoute = state.routes[state.index].name;
  const gasPct = shell.gas && shell.gas.target > 0 ? Math.round((shell.gas.progress / shell.gas.target) * 100) : 0;
  return (
    <View
      accessibilityRole="tablist"
      style={{
        flexDirection: "row", borderTopWidth: 1, borderTopColor: t.border, backgroundColor: t.bgHeader,
        paddingBottom: Math.max(insets.bottom, 6), paddingTop: 6,
      }}
    >
      {TABS.map((tab) => {
        const active = activeRoute === tab.routeName;
        const tint = active ? t.accent : t.textMuted;
        const badge = tab.routeName === "Chats" ? shell.unread : 0;
        return (
          <Pressable
            key={tab.routeName}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            accessibilityLabel={tab.label}
            onPress={() => {
              if (!active) navigation.navigate(tab.routeName);
            }}
            style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 3, paddingVertical: 4, position: "relative" }}
          >
            <View
              style={{
                width: 44, height: 26, borderRadius: t.r.pill === 0 ? 0 : 13, alignItems: "center", justifyContent: "center",
                backgroundColor: active ? t.accentSoft : "transparent", position: "relative",
              }}
            >
              {tab.emoji ? (
                <Text style={{ fontSize: 16, lineHeight: 20, opacity: active ? 1 : 0.6 }}>{tab.emoji}</Text>
              ) : (
                <Icon name={tab.icon!} size={18} color={tint} />
              )}
              {badge > 0 ? (
                <View style={{ position: "absolute", top: -5, right: -4 }}>
                  <Pill t={t} color={t.danger} ink="#fff" style={{ minWidth: 16, height: 16 }} label={`Непрочитанных: ${badge}`}>
                    {badge > 99 ? "99+" : badge}
                  </Pill>
                </View>
              ) : null}
            </View>
            <Text style={{ fontSize: 10, fontFamily: t.uiBold, fontWeight: "600", color: tint, textTransform: t.mono ? "uppercase" : "none", letterSpacing: t.mono ? 0.5 : 0 }}>
              {tab.label}
            </Text>
            {tab.routeName === "Compendium" && shell.gas?.linked ? (
              <View
                accessibilityLabel={`Газ до следующего уровня: ${gasPct}%`}
                style={{ position: "absolute", bottom: 0, width: 36, height: 2, borderRadius: 1, backgroundColor: t.border, overflow: "hidden" }}
              >
                <View style={{ width: `${gasPct}%`, height: "100%", backgroundColor: t.gas }} />
              </View>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}
