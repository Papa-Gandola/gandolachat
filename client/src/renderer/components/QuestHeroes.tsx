import React, { useState } from "react";
import { QuestHeroes as QuestHeroesT } from "../services/api";

// «На каких героях уже сыграл» у заданий про героев (хозяин 18.12): чип
// под описанием, по клику раскрывается список. Для заданий с пулом (зимние
// герои, Winter Wyvern) — весь пул, сыгранные подсвечены; для «разных
// героев» — только сыгранные с числом побед. Данные — `heroes` из /me.
export function heroesSummary(h: QuestHeroesT, winsOnly: boolean): string {
  const played = winsOnly ? h.played.filter((p) => p.wins > 0) : h.played;
  if (h.pool) return `герои: ${played.length} из ${h.pool.length}`;
  return `героев: ${played.length}`;
}

export function QuestHeroesChip({ heroes, winsOnly, isNeo, accent = "var(--accent)", muted = "var(--text-muted)", border = "var(--border)", bg = "var(--bg-tertiary)", text = "var(--text-primary)", font }: {
  heroes: QuestHeroesT; winsOnly: boolean; isNeo?: boolean;
  accent?: string; muted?: string; border?: string; bg?: string; text?: string; font?: string;
}) {
  const [open, setOpen] = useState(false);
  const played = winsOnly ? heroes.played.filter((p) => p.wins > 0) : heroes.played;
  const byId = new Map(heroes.played.map((p) => [p.id, p]));
  const radius = isNeo ? 0 : 999;
  const chip = (label: string, lit: boolean, sub?: string, key?: React.Key) => (
    <span key={key} title={sub} style={{ display: "inline-flex", alignItems: "center", gap: 4, padding: "2px 8px", borderRadius: radius, fontSize: 11, fontFamily: font, border: `1px solid ${lit ? accent + "88" : border}`, background: lit ? accent + "1f" : "transparent", color: lit ? text : muted, opacity: lit ? 1 : 0.7 }}>
      {lit ? <span style={{ color: accent, fontWeight: 700 }}>✓</span> : null}{label}{sub ? <span style={{ color: muted, fontSize: 10 }}>{sub}</span> : null}
    </span>
  );
  return (
    <div style={{ marginTop: 5 }} onClick={(e) => e.stopPropagation()}>
      <button type="button" aria-expanded={open} aria-label={`${heroesSummary(heroes, winsOnly)} — показать`} onClick={() => setOpen((v) => !v)}
              style={{ background: "none", border: `1px solid ${border}`, borderRadius: radius, color: accent, fontSize: 10.5, fontFamily: font, fontWeight: 700, cursor: "pointer", padding: "1px 8px", letterSpacing: isNeo ? "0.04em" : 0 }}>
        🧙 {heroesSummary(heroes, winsOnly)} {open ? "▴" : "▾"}
      </button>
      {open && (
        <div data-quest-heroes style={{ marginTop: 6, padding: 8, borderRadius: isNeo ? 0 : 8, background: bg, border: `1px solid ${border}`, display: "flex", flexWrap: "wrap", gap: 5 }}>
          {heroes.pool ? (
            heroes.pool.map((h) => { const p = byId.get(h.id); const lit = !!p && (!winsOnly || p.wins > 0); return chip(h.name, lit, p ? ` ${p.wins}/${p.games}` : undefined, h.id); })
          ) : played.length === 0 ? (
            <span style={{ fontSize: 11, color: muted, fontFamily: font }}>пока ни одного — иди катай</span>
          ) : (
            played.map((p) => chip(p.name, true, winsOnly ? ` ×${p.wins}` : ` ${p.wins}/${p.games}`, p.id))
          )}
          {heroes.pool && <span style={{ width: "100%", fontSize: 10, color: muted, fontFamily: font, marginTop: 2 }}>число — побед / каток в периоде задания</span>}
        </div>
      )}
    </div>
  );
}

// Задание считает только победы (описание про «победы»)? Для «каток на
// герое» показываем и поражения.
export function questWinsOnly(desc: string): boolean {
  return /побед/i.test(desc);
}
