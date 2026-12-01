import React from "react";

import { Emoji } from "./Emoji";
import type { AdventStats } from "../services/api";

// «Рождество» в Гандолиуме (декабрь, /me.theme === "xmas"): адвент-календарь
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

// Снежинки: детерминированные позиции, чтобы не прыгали на каждый рендер
const FLAKES = Array.from({ length: 14 }, (_, i) => ({
  left: (i * 37 + 11) % 100,
  size: 11 + ((i * 7) % 9),
  delay: -((i * 1.7) % 9),
  dur: 9 + ((i * 3) % 6),
  opacity: 0.4 + ((i * 13) % 5) / 10,
}));

export default function XmasDecor({
  stats, isNeo, mono, panelStyle,
}: {
  stats: AdventStats;
  isNeo: boolean;
  mono: React.CSSProperties;
  panelStyle: React.CSSProperties;
}) {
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
    won.has(d) ? `${d} декабря — победа` : played.has(d) ? `${d} декабря — играл, без побед` : `${d} декабря`;
  const missed = cells.filter((d) => d < stats.today && !played.has(d)).length;
  return (
    <div style={{ ...panelStyle, display: "flex", gap: 22, alignItems: "center", flexWrap: "wrap", position: "relative", overflow: "hidden" }}>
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
          {isNeo ? "// РОЖДЕСТВО" : "РОЖДЕСТВО"} · АДВЕНТ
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
        title="Адвент-календарь: 🎁 — был в катке, ⭐ — была победа"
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
