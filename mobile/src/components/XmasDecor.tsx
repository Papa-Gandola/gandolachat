import { Text, View, useWindowDimensions } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";

import { useTheme } from "../theme";
import type { AdventStats } from "../services/api";

const BULBS = ["#ff4d4d", "#f5c242", "#2ecc71", "#4da3ff"];

// Гирлянда: провисающий провод и лампочки по всей ширине экрана (без
// мигания — RN без лишних анимаций). Кладётся поверх шапки, как паутина.
export function XmasGarland({ height = 28, bottom = -6, top, width: widthProp }: { height?: number; bottom?: number; top?: number; width?: number }) {
  const theme = useTheme();
  const { width: screenW } = useWindowDimensions();
  const width = widthProp ?? screenW;
  const count = Math.max(6, Math.round(width / 34));
  const bulbs = Array.from({ length: count }, (_, i) => {
    const t = (i + 0.5) / count;
    return { x: t * width, y: 5 + 9 * Math.sin(Math.PI * t) + 5, color: BULBS[i % BULBS.length] };
  });
  return (
    <View pointerEvents="none" style={{ position: "absolute", left: 0, right: 0, ...(top !== undefined ? { top } : { bottom }), height, zIndex: 3 }}>
      <Svg width={width} height={height}>
        <Path d={`M 0 3 Q ${width / 2} ${3 + 20} ${width} 3`} stroke={theme.colors.inkMuted} strokeWidth={1.5} fill="none" opacity={0.7} />
        {bulbs.map((b, i) => (
          <Circle key={i} cx={b.x} cy={b.y} r={4} fill={b.color} opacity={0.95} />
        ))}
      </Svg>
    </View>
  );
}

// Снежная шапка по верхнему краю панели (панель — overflow: hidden)
export function SnowCap({ height = 13 }: { height?: number }) {
  const { width } = useWindowDimensions();
  return (
    <Svg width={width} height={height} viewBox="0 0 1000 12" preserveAspectRatio="none" pointerEvents="none" style={{ position: "absolute", left: 0, top: 0, zIndex: 2 }}>
      <Path d="M 0 0 L 1000 0 L 1000 4 C 960 10, 930 3, 890 7 C 850 12, 820 4, 780 6 C 740 9, 700 3, 660 8 C 620 12, 580 4, 540 6 C 500 9, 460 3, 420 7 C 380 12, 340 4, 300 6 C 260 9, 220 3, 180 8 C 140 12, 100 4, 60 6 C 30 8, 10 5, 0 4 Z" fill="#f3f7ff" opacity={0.9} />
    </Svg>
  );
}

// Сугроб по нижнему краю панели (две волны)
function Snowdrift({ width, height = 16 }: { width: number; height?: number }) {
  const w = width;
  return (
    <Svg width={w} height={height} viewBox="0 0 1000 20" preserveAspectRatio="none" style={{ position: "absolute", left: 0, bottom: 0 }}>
      <Path d="M 0 14 C 90 2, 170 18, 260 10 C 350 2, 430 20, 520 12 C 610 4, 700 18, 790 10 C 880 2, 950 14, 1000 8 L 1000 20 L 0 20 Z" fill="#f3f7ff" opacity={0.92} />
      <Path d="M 0 17 C 120 9, 200 20, 320 15 C 440 9, 520 20, 640 16 C 760 10, 860 20, 1000 14 L 1000 20 L 0 20 Z" fill="#dbe6fb" opacity={0.9} />
    </Svg>
  );
}

// «Рождество» (декабрь, /me.theme === "xmas") и «Новый год» (январь,
// "newyear": тот же декор, календарь — «каникулы»): адвент-календарь
// месяца — день с каткой «открыт» (🎁), день с победой — ⭐; считает сервер:
// /me.advent. Тот же блок, что на десктопе (components/XmasDecor.tsx), без
// анимации снега — несколько снежинок статикой. Едет по OTA.

function plural(n: number, one: string, few: string, many: string): string {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b > 1 && b < 5) return few;
  if (b === 1) return one;
  return many;
}

const GOLD = "#f5c242";
const GREEN = "#2ecc71";
const FLAKES = [
  { left: "6%", top: 6, size: 11 }, { left: "31%", top: 2, size: 8 }, { left: "58%", top: 9, size: 13 },
  { left: "80%", top: 4, size: 9 }, { left: "93%", top: 14, size: 7 }, { left: "45%", top: 18, size: 7 },
];

export function XmasDecor({ stats, newYear }: { stats: AdventStats; newYear?: boolean }) {
  const heading = newYear ? "НОВЫЙ ГОД · КАНИКУЛЫ" : "РОЖДЕСТВО · АДВЕНТ";
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const played = new Set(stats.played);
  const won = new Set(stats.won);
  const cells = Array.from({ length: stats.days_in_month }, (_, i) => i + 1);
  const missed = cells.filter((d) => d < stats.today && !played.has(d)).length;
  return (
    <View
      style={{
        marginHorizontal: 14, marginBottom: 14, padding: 14, paddingBottom: 26, gap: 10, overflow: "hidden",
        backgroundColor: theme.colors.bgElev, borderWidth: 1, borderColor: theme.colors.border, borderRadius: theme.radius.md,
      }}
    >
      <Snowdrift width={width - 28} />
      {FLAKES.map((f, i) => (
        <Text key={i} style={{ position: "absolute", left: f.left as any, top: f.top, fontSize: f.size, color: theme.colors.inkMuted, opacity: 0.5 }}>
          ❄
        </Text>
      ))}
      <View style={{ flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between" }}>
        <View style={{ gap: 2 }}>
          <Text style={{ fontFamily: theme.fonts.mono, fontSize: 9.5, color: theme.colors.inkMuted, letterSpacing: 1 }}>
            {theme.decorate ? `// ${heading}` : heading}
          </Text>
          <Text style={{ fontFamily: theme.fonts.mono, fontSize: 28, fontWeight: "800", color: GOLD, lineHeight: 32 }}>
            {stats.won.length}
            <Text style={{ fontSize: 12, fontWeight: "600", color: theme.colors.inkDim }}>
              {"  "}{plural(stats.won.length, "день с победой", "дня с победой", "дней с победой")}
            </Text>
          </Text>
        </View>
        <Text style={{ fontFamily: theme.fonts.mono, fontSize: 10, color: theme.colors.inkMuted, textAlign: "right", maxWidth: 150 }}>
          открыто {stats.played.length} из {stats.days_in_month}
          {"\n"}{missed ? `пропущено ${missed}` : stats.today > 1 ? "ни дня не пропущено" : "🎁 — катка, ⭐ — победа"}
        </Text>
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 4 }}>
        {cells.map((d) => {
          const isWon = won.has(d);
          const isPlayed = played.has(d);
          const isToday = d === stats.today;
          const future = d > stats.today;
          const border = isWon ? GOLD : isPlayed ? GREEN : isToday ? theme.colors.accent : theme.colors.border;
          const color = isWon ? GOLD : isPlayed ? GREEN : future ? theme.colors.inkMuted : theme.colors.inkDim;
          return (
            <View
              key={d}
              accessibilityLabel={isWon ? `${d} декабря — победа` : isPlayed ? `${d} декабря — играл` : `${d} декабря`}
              style={{
                width: 26, height: 26, alignItems: "center", justifyContent: "center",
                borderWidth: isToday ? 2 : 1, borderColor: border, borderRadius: theme.decorate ? 0 : 5,
                backgroundColor: isWon ? "rgba(245,194,66,0.16)" : isPlayed ? "rgba(46,204,113,0.14)" : "transparent",
                opacity: future ? 0.5 : 1,
              }}
            >
              <Text style={{ fontFamily: theme.fonts.mono, fontSize: isWon || isPlayed ? 12 : 11, fontWeight: isToday ? "800" : "500", color }}>
                {isWon ? "⭐" : isPlayed ? "🎁" : d}
              </Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}
