import React from "react";
import Icon, { Gas } from "../components/Icon";
import { V2Theme } from "./theme";
import { Pill } from "./primitives";
import { applyTheme, Theme } from "../services/theme";
import { applyUi } from "../services/ui";

export type RailMode = "chat" | "gandolium" | "notes";

// Rail режимов (вариант A из макета, выбор хозяина): колонка 56 px слева —
// Чаты / ⛽ Гандолиум / Заметки, внизу шестерёнка — открывает экран
// «Настройки» (V2Settings; до 3.1.1 здесь было всплывающее меню). У
// Гандолиума кольцо прогресса до следующего уровня. Заменяет меню
// «GandolaChat ▾» тайтлбара.
export default function V2Rail({ t, mode, onMode, unreadTotal, gandolium, theme, onOpenSettings, onCheckUpdates }: {
  t: V2Theme;
  mode: RailMode;
  onMode: (m: RailMode) => void;
  unreadTotal: number;
  gandolium: { level: number; progress: number; target: number; linked: boolean } | null;
  theme: Theme;
  onOpenSettings: () => void;
  onCheckUpdates: () => void;
}) {
  // Быстрые кнопки над шестерёнкой (хозяин 16.12): тема, прежний интерфейс,
  // обновления — без захода в настройки, экран не меняется
  const quickBtn: React.CSSProperties = { width: 40, height: 32, background: "transparent", border: "none", color: t.textMuted, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" };
  const pct = gandolium && gandolium.target > 0 ? Math.max(0, Math.min(1, gandolium.progress / gandolium.target)) : 0;
  const items: Array<{ id: RailMode; icon?: "chat" | "note"; gas?: boolean; label: string; badge?: number; ring?: number }> = [
    { id: "chat", icon: "chat", label: "Чаты", badge: unreadTotal },
    { id: "gandolium", gas: true, label: "Гандолиум", ring: gandolium?.linked ? pct : undefined },
    { id: "notes", icon: "note", label: "Заметки" },
  ];
  return (
    <nav aria-label="Режимы" data-v2-rail style={{
      width: 56, background: t.bgRail, borderRight: `1px solid ${t.border}`,
      display: "flex", flexDirection: "column", alignItems: "center", padding: "10px 0", gap: 6, flexShrink: 0, position: "relative",
    }}>
      {items.map((it) => {
        const active = it.id === mode;
        return (
          <button
            key={it.id}
            type="button"
            className="v2-rail-btn"
            title={it.label}
            aria-label={it.label}
            aria-current={active ? "page" : undefined}
            onClick={() => onMode(it.id)}
            style={{
              position: "relative", width: 40, height: 40, border: "none", cursor: "pointer",
              borderRadius: active ? t.r.md : (t.mono ? 0 : 20),
              background: active ? t.accentSoft : t.bgPanel,
              color: active ? t.accent : t.textDim,
              display: "flex", alignItems: "center", justifyContent: "center",
              outline: active ? `1.5px solid ${t.accent}` : "none",
              boxShadow: active && t.decor ? t.glow(t.accent) : "none",
            }}
          >
            {active && <span aria-hidden="true" style={{ position: "absolute", left: -8, top: 10, bottom: 10, width: 3, background: t.accent, borderRadius: 2 }} />}
            {it.gas ? <Gas size={18} /> : <Icon name={it.icon!} size={18} style={{ verticalAlign: 0 }} />}
            {it.ring != null && (
              // Кольцо повторяет форму кнопки: круг в покое, скруглённый квадрат
              // у активной (хозяин 16.12 — жёлтый круг «выбивался»)
              <svg aria-hidden="true" width="46" height="46" viewBox="0 0 46 46" style={{ position: "absolute", inset: -3, pointerEvents: "none" }}>
                {active ? (
                  <>
                    <rect x="2" y="2" width="42" height="42" rx={t.mono ? 0 : t.r.md + 3} fill="none" stroke={t.border} strokeWidth="2" />
                    <rect x="2" y="2" width="42" height="42" rx={t.mono ? 0 : t.r.md + 3} fill="none" stroke={t.gas} strokeWidth="2" strokeLinecap="round"
                          pathLength={100} strokeDasharray={`${it.ring * 100} 100`} />
                  </>
                ) : (
                  <>
                    <circle cx="23" cy="23" r="21" fill="none" stroke={t.border} strokeWidth="2" />
                    <circle cx="23" cy="23" r="21" fill="none" stroke={t.gas} strokeWidth="2" strokeLinecap="round"
                            strokeDasharray={`${it.ring * 132} 132`} transform="rotate(-90 23 23)" />
                  </>
                )}
              </svg>
            )}
            {it.badge != null && it.badge > 0 && (
              <span style={{ position: "absolute", top: -4, right: -4 }}>
                <Pill t={t} color={t.danger} ink="#fff" style={{ minWidth: 16, height: 16, fontSize: 9.5, border: `2px solid ${t.bgRail}` }}>{it.badge > 99 ? "99+" : it.badge}</Pill>
              </span>
            )}
          </button>
        );
      })}
      <div style={{ flex: 1 }} />
      <button type="button" className="v2-rail-btn" style={quickBtn}
              title={`Тема: ${theme === "neo" ? "Neo" : theme === "classic" ? "Discord Classic" : "Lagoon"} → следующая`} aria-label="Сменить тему"
              onClick={() => applyTheme(theme === "discord" ? "neo" : theme === "neo" ? "classic" : "discord")}>
        <Icon name="palette" size={16} style={{ verticalAlign: 0 }} />
      </button>
      <button type="button" className="v2-rail-btn" style={quickBtn} title="Вернуть прежний интерфейс" aria-label="Прежний интерфейс"
              onClick={() => applyUi("classic")}>
        <Icon name="layout" size={16} style={{ verticalAlign: 0 }} />
      </button>
      <button type="button" className="v2-rail-btn" style={quickBtn} title="Проверить обновления" aria-label="Проверить обновления"
              onClick={onCheckUpdates}>
        <Icon name="flip" size={16} style={{ verticalAlign: 0 }} />
      </button>
      <button
        type="button"
        className="v2-rail-btn"
        title="Настройки"
        aria-label="Настройки"
        onClick={onOpenSettings}
        style={{ width: 40, height: 40, background: "transparent", border: "none", color: t.textMuted, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}
      >
        <Icon name="gear" size={18} style={{ verticalAlign: 0 }} />
      </button>
    </nav>
  );
}
