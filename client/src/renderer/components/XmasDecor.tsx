import React from "react";

import { Emoji } from "./Emoji";
import type { AdventStats } from "../services/api";

// «Рождество» в Гандолиуме (декабрь, /me.theme === "xmas") и «Новый год»
// (январь, "newyear" — тот же декор, календарь зовётся «каникулы»): адвент-календарь
// месяца — день с хотя бы одной каткой «открыт» (подарок), день с победой —
// золотая звезда, плюс снег поверх панели. Считает сервер: /me.advent.
// Кладётся отдельной панелью над шапкой прогресса, как NonutDecor в ноябре;
// на телефоне — тот же блок (XmasDecor.tsx в mobile). Хозяин 01.12.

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
const RED = "#ff4d4d";
const BLUE = "#4da3ff";
const BULBS = [RED, GOLD, GREEN, BLUE];

// Гирлянда: провисающий провод на всю ширину (SVG растягивается) и лампочки
// на нём — отдельными div'ами в процентах ширины, чтобы не растягивались.
// Мигают по очереди; при prefers-reduced-motion горят ровно.
export function XmasGarland({ count = 16, top = 0, height = 30 }: { count?: number; top?: number; height?: number }) {
  // провис провода пропорционален высоте полосы: лампочка (11px) не должна
  // свисать ниже контейнера и ложиться на текст под ним
  const sag = Math.max(4, Math.min(12, height - 17));
  const bulbs = Array.from({ length: count }, (_, i) => ({
    left: ((i + 0.5) / count) * 100,
    y: 4 + sag * Math.sin((Math.PI * (i + 0.5)) / count),
    color: BULBS[i % BULBS.length],
    delay: (i * 0.37) % 2.2,
  }));
  return (
    <div aria-hidden style={{ position: "absolute", left: 0, right: 0, top, height, pointerEvents: "none", zIndex: 1 }}>
      <style>{`
        @keyframes gandola-bulb { 0%, 100% { opacity: 0.55; filter: brightness(0.9); } 50% { opacity: 1; filter: brightness(1.35); } }
        @media (prefers-reduced-motion: reduce) { .gandola-bulb { animation: none !important; opacity: 0.9 !important; } }
      `}</style>
      <svg width="100%" height={height} viewBox={`0 0 1000 ${height}`} preserveAspectRatio="none" style={{ position: "absolute", inset: 0 }}>
        <path d={`M 0 4 Q 500 ${4 + 2 * sag} 1000 4`} fill="none" stroke="var(--text-muted)" strokeWidth="1.5" opacity="0.7" />
      </svg>
      {bulbs.map((b, i) => (
        <span
          key={i}
          className="gandola-bulb"
          style={{
            position: "absolute", left: `${b.left}%`, top: b.y, width: 8, height: 11, marginLeft: -4,
            borderRadius: "50% 50% 55% 55%", background: b.color,
            boxShadow: `0 0 6px 2px ${b.color}66, 0 0 12px ${b.color}44`,
            animation: `gandola-bulb 2.2s ease-in-out ${b.delay}s infinite`,
          }}
        />
      ))}
    </div>
  );
}

// Снежная шапка по верхнему краю панели: белая неровная кромка с
// «сосульками»-наплывами. Панель должна быть position: relative.
export function SnowCap({ height = 13 }: { height?: number }) {
  return (
    <svg
      aria-hidden
      width="100%"
      height={height}
      viewBox="0 0 1000 12"
      preserveAspectRatio="none"
      style={{ position: "absolute", left: 0, right: 0, top: 0, pointerEvents: "none", zIndex: 1, display: "block" }}
    >
      <path d="M 0 0 L 1000 0 L 1000 4 C 960 10, 930 3, 890 7 C 850 12, 820 4, 780 6 C 740 9, 700 3, 660 8 C 620 12, 580 4, 540 6 C 500 9, 460 3, 420 7 C 380 12, 340 4, 300 6 C 260 9, 220 3, 180 8 C 140 12, 100 4, 60 6 C 30 8, 10 5, 0 4 Z" fill="#f3f7ff" opacity="0.9" />
    </svg>
  );
}

// Сугроб по нижнему краю панели: две волны, вторая чуть темнее.
export function Snowdrift({ height = 16 }: { height?: number }) {
  return (
    <svg
      aria-hidden
      width="100%"
      height={height}
      viewBox="0 0 1000 20"
      preserveAspectRatio="none"
      style={{ position: "absolute", left: 0, right: 0, bottom: 0, pointerEvents: "none", zIndex: 0, display: "block" }}
    >
      <path d="M 0 14 C 90 2, 170 18, 260 10 C 350 2, 430 20, 520 12 C 610 4, 700 18, 790 10 C 880 2, 950 14, 1000 8 L 1000 20 L 0 20 Z" fill="#f3f7ff" opacity="0.92" />
      <path d="M 0 17 C 120 9, 200 20, 320 15 C 440 9, 520 20, 640 16 C 760 10, 860 20, 1000 14 L 1000 20 L 0 20 Z" fill="#dbe6fb" opacity="0.9" />
    </svg>
  );
}

// Снежинки: детерминированные позиции, чтобы не прыгали на каждый рендер
const FLAKES = Array.from({ length: 14 }, (_, i) => ({
  left: (i * 37 + 11) % 100,
  size: 11 + ((i * 7) % 9),
  delay: -((i * 1.7) % 9),
  dur: 9 + ((i * 3) % 6),
  opacity: 0.4 + ((i * 13) % 5) / 10,
}));

export default function XmasDecor({
  stats, isNeo, mono, panelStyle, newYear,
}: {
  stats: AdventStats;
  isNeo: boolean;
  mono: React.CSSProperties;
  panelStyle: React.CSSProperties;
  newYear?: boolean;   // январь («newyear»): тот же календарь под именем «каникулы»
}) {
  const monthGen = newYear ? "января" : "декабря";
  const heading = newYear ? "НОВЫЙ ГОД · КАНИКУЛЫ" : "РОЖДЕСТВО · АДВЕНТ";
  const played = new Set(stats.played);
  const won = new Set(stats.won);
  const cells = Array.from({ length: stats.days_in_month }, (_, i) => i + 1);
  const cell = (d: number): React.CSSProperties => {
    const isWon = won.has(d);
    const isPlayed = played.has(d);
    const isToday = d === stats.today;
    const future = d > stats.today;
    const color = isWon ? GOLD : isPlayed ? GREEN : future ? "var(--text-muted)" : "var(--text-secondary)";
    return {
      width: 26, height: 26, display: "flex", alignItems: "center", justifyContent: "center",
      fontSize: isWon || isPlayed ? 13 : 11, fontWeight: isToday ? 800 : 500, boxSizing: "border-box",
      borderRadius: isNeo ? 0 : 5,
      border: `1px solid ${isWon ? GOLD : isPlayed ? GREEN : isToday ? "var(--accent)" : "var(--border)"}`,
      boxShadow: isToday ? "0 0 0 2px var(--accent) inset" : undefined,
      background: isWon ? "rgba(245,194,66,0.16)" : isPlayed ? "rgba(46,204,113,0.14)" : "transparent",
      color,
      opacity: future ? 0.5 : 1,
      position: "relative", zIndex: 1,
      ...mono,
    };
  };
  const label = (d: number) =>
    won.has(d) ? `${d} ${monthGen} — победа` : played.has(d) ? `${d} ${monthGen} — играл, без побед` : `${d} ${monthGen}`;
  const missed = cells.filter((d) => d < stats.today && !played.has(d)).length;
  return (
    <div style={{ ...panelStyle, display: "flex", gap: 22, alignItems: "center", flexWrap: "wrap", position: "relative", overflow: "hidden", paddingBottom: 30 }}>
      <Snowdrift height={18} />
      <style>{`
        @keyframes gandola-snow { 0% { transform: translateY(-20px) translateX(0); } 50% { transform: translateY(60px) translateX(8px); } 100% { transform: translateY(140px) translateX(-6px); } }
        @media (prefers-reduced-motion: reduce) { .gandola-flake { animation: none !important; } }
      `}</style>
      {FLAKES.map((f, i) => (
        <span
          key={i}
          className="gandola-flake"
          aria-hidden
          style={{
            position: "absolute", top: -10, left: `${f.left}%`, fontSize: f.size, lineHeight: 1,
            color: "#dfe9ff", opacity: f.opacity, pointerEvents: "none", zIndex: 0,
            animation: `gandola-snow ${f.dur}s linear ${f.delay}s infinite`,
          }}
        >
          ❄
        </span>
      ))}
      <div style={{ display: "flex", flexDirection: "column", gap: 3, minWidth: 180, position: "relative", zIndex: 1 }}>
        <span style={{ ...mono, fontSize: 11, color: "var(--text-muted)", letterSpacing: "0.08em" }}>
          {isNeo ? `// ${heading}` : heading}
        </span>
        <span style={{ ...mono, fontSize: 30, fontWeight: 800, color: GOLD, lineHeight: 1 }}>
          {stats.won.length}
          <span style={{ fontSize: 13, fontWeight: 600, marginLeft: 7, color: "var(--text-secondary)" }}>
            {plural(stats.won.length, "день с победой", "дня с победой", "дней с победой")}
          </span>
        </span>
        <span style={{ ...mono, fontSize: 11, color: "var(--text-muted)" }}>
          открыто {stats.played.length} из {stats.days_in_month}
          {missed ? ` · пропущено ${missed}` : stats.today > 1 ? " · ни дня не пропущено" : ""}
        </span>
      </div>
      <div
        title={`${newYear ? "Каникулы" : "Адвент-календарь"}: 🎁 — был в катке, ⭐ — была победа`}
        style={{ display: "grid", gridTemplateColumns: "repeat(11, 26px)", gap: 4, position: "relative", zIndex: 1 }}
      >
        {cells.map((d) => (
          <div key={d} style={cell(d)} title={label(d)}>
            {won.has(d) ? <Emoji e="⭐" /> : played.has(d) ? <Emoji e="🎁" /> : d}
          </div>
        ))}
      </div>
    </div>
  );
}
