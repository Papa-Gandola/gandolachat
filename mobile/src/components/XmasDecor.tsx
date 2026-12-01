import { Text, View } from "react-native";

import { useTheme } from "../theme";
import type { AdventStats } from "../services/api";

// «Рождество» в Гандолиуме (декабрь, /me.theme === "xmas"): адвент-календарь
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

export function XmasDecor({ stats }: { stats: AdventStats }) {
  const theme = useTheme();
  const played = new Set(stats.played);
  const won = new Set(stats.won);
  const cells = Array.from({ length: stats.days_in_month }, (_, i) => i + 1);
  const missed = cells.filter((d) => d < stats.today && !played.has(d)).length;
  return (
    <View
      style={{
        marginHorizontal: 14, marginBottom: 14, padding: 14, gap: 10, overflow: "hidden",
        backgroundColor: theme.colors.bgElev, borderWidth: 1, borderColor: theme.colors.border, borderRadius: theme.radius.md,
      }}
    >
      {FLAKES.map((f, i) => (
        <Text key={i} style={{ position: "absolute", left: f.left as any, top: f.top, fontSize: f.size, color: theme.colors.inkMuted, opacity: 0.5 }}>
          ❄
        </Text>
      ))}
      <View style={{ flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between" }}>
        <View style={{ gap: 2 }}>
          <Text style={{ fontFamily: theme.fonts.mono, fontSize: 9.5, color: theme.colors.inkMuted, letterSpacing: 1 }}>
            {theme.decorate ? "// РОЖДЕСТВО" : "РОЖДЕСТВО"} · АДВЕНТ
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
