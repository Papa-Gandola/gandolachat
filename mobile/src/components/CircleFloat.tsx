import { Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { isCircleFloating, stopCircle, toggleCircle, useCircleState } from "../services/circlePlayback";
import { useTheme } from "../theme";
import { CircleRing, CircleVideo } from "./CircleMessage";

// Плавающий кружок (как в Telegram): играющий кружок ушёл с экрана —
// прокрутили ленту или перешли в другую вкладку — и продолжает играть
// маленьким кругом в правом верхнем углу над навигатором (App.tsx).
// Тап — пауза/продолжить, × — остановить.

const SIZE = 104;

export function CircleFloat() {
  const st = useCircleState();
  const insets = useSafeAreaInsets();
  const theme = useTheme();
  if (!isCircleFloating(st) || !st.player) return null;
  return (
    <View
      pointerEvents="box-none"
      style={{ position: "absolute", top: insets.top + 60, right: 12, width: SIZE + 12, height: SIZE + 12, zIndex: 50, elevation: 50 }}
    >
      <Pressable
        onPress={toggleCircle}
        accessibilityRole="button"
        accessibilityLabel={st.paused ? "Продолжить кружок" : "Остановить кружок"}
        style={{
          position: "absolute",
          left: 0,
          bottom: 0,
          width: SIZE,
          height: SIZE,
          borderRadius: SIZE / 2,
          overflow: "hidden",
          backgroundColor: "#000",
          alignItems: "center",
          justifyContent: "center",
          shadowColor: "#000",
          shadowOpacity: 0.5,
          shadowRadius: 10,
          shadowOffset: { width: 0, height: 4 },
        }}
      >
        <CircleVideo player={st.player} size={SIZE} paused={st.paused} resumeAt={st.time} />
        {st.paused ? (
          <View style={{ position: "absolute", width: 40, height: 40, borderRadius: 20, backgroundColor: "rgba(0,0,0,0.45)", alignItems: "center", justifyContent: "center" }}>
            <Text style={{ color: "#fff", fontSize: 18, marginLeft: 3 }}>▶</Text>
          </View>
        ) : null}
        <CircleRing size={SIZE} progress={st.progress} accent={theme.colors.accent} ring={3} />
      </Pressable>
      <Pressable
        onPress={stopCircle}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel="Закрыть кружок"
        style={{
          position: "absolute",
          top: 0,
          right: 0,
          width: 26,
          height: 26,
          borderRadius: 13,
          backgroundColor: theme.colors.bgElevH,
          borderWidth: 1,
          borderColor: theme.colors.border,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Text style={{ color: theme.colors.ink, fontSize: 15, lineHeight: 17, fontWeight: "700" }}>×</Text>
      </Pressable>
    </View>
  );
}
