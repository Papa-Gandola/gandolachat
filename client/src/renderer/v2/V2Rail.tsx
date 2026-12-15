import React, { useState } from "react";
import Icon, { Gas } from "../components/Icon";
import { applyTheme, Theme } from "../services/theme";
import { applyUi } from "../services/ui";
import { V2Theme, v2Label } from "./theme";
import { Pill } from "./primitives";

export type RailMode = "chat" | "gandolium" | "notes";

// Rail режимов (вариант A из макета, выбор хозяина): колонка 56 px слева —
// Чаты / ⛽ Гандолиум / Заметки, внизу настройки. У Гандолиума кольцо
// прогресса до следующего уровня. Заменяет меню «GandolaChat ▾» тайтлбара.
export default function V2Rail({ t, mode, onMode, unreadTotal, gandolium, theme, onOpenProfile, onLogout, onCheckUpdates }: {
  t: V2Theme;
  mode: RailMode;
  onMode: (m: RailMode) => void;
  unreadTotal: number;
  gandolium: { level: number; progress: number; target: number; linked: boolean } | null;
  theme: Theme;
  onOpenProfile: () => void;
  onLogout: () => void;
  onCheckUpdates: () => void;
}) {
  const [menu, setMenu] = useState(false);
  const pct = gandolium && gandolium.target > 0 ? Math.max(0, Math.min(1, gandolium.progress / gandolium.target)) : 0;
  const items: Array<{ id: RailMode; icon?: "chat" | "note"; gas?: boolean; label: string; badge?: number; ring?: number }> = [
    { id: "chat", icon: "chat", label: "Чаты", badge: unreadTotal },
    { id: "gandolium", gas: true, label: "Гандолиум", ring: gandolium?.linked ? pct : undefined },
    { id: "notes", icon: "note", label: "Заметки" },
  ];
  const menuItem: React.CSSProperties = {
    display: "flex", alignItems: "center", gap: 9, width: "100%", textAlign: "left", background: "none", border: "none",
    color: t.text, padding: "8px 12px", fontSize: 12.5, fontFamily: t.ui, borderRadius: t.r.sm, cursor: "pointer",
  };
  const themeBtn = (id: Theme, label: string) => (
    <button
      type="button"
      onClick={() => applyTheme(id)}
      style={{
        border: "none", padding: "3px 8px", fontSize: 10, fontWeight: 700, cursor: "pointer", borderRadius: t.r.xs, letterSpacing: 0.5,
        background: theme === id ? t.accent : t.bgPanel, color: theme === id ? t.accentInk : t.textDim, fontFamily: t.monoFont,
      }}
    >{label}</button>
  );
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
              <svg aria-hidden="true" width="46" height="46" viewBox="0 0 46 46" style={{ position: "absolute", inset: -3, pointerEvents: "none" }}>
                <circle cx="23" cy="23" r="21" fill="none" stroke={t.border} strokeWidth="2" />
                <circle cx="23" cy="23" r="21" fill="none" stroke={t.gas} strokeWidth="2" strokeLinecap="round"
                        strokeDasharray={`${it.ring * 132} 132`} transform="rotate(-90 23 23)" />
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
      <button
        type="button"
        className="v2-rail-btn"
        title="Настройки"
        aria-label="Настройки"
        onClick={() => setMenu((v) => !v)}
        style={{ width: 40, height: 40, background: "transparent", border: "none", color: menu ? t.accent : t.textMuted, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}
      >
        <Icon name="gear" size={18} style={{ verticalAlign: 0 }} />
      </button>
      {menu && (
        <>
          <div style={{ position: "fixed", inset: 0, zIndex: 99 }} onClick={() => setMenu(false)} />
          <div role="menu" style={{
            position: "absolute", left: 52, bottom: 8, zIndex: 100, minWidth: 220, padding: 4,
            background: t.bgElevated, border: `1px solid ${t.borderStrong}`, borderRadius: t.r.md, boxShadow: t.shadow,
          }}>
            <div style={{ padding: "6px 12px 4px", fontSize: 10.5, color: t.textMuted, fontFamily: t.monoFont, letterSpacing: 0.5 }}>{v2Label(t, "НАСТРОЙКИ")}</div>
            <button type="button" style={menuItem} onClick={() => { setMenu(false); onOpenProfile(); }}>
              <Icon name="edit" size={14} style={{ verticalAlign: 0 }} />Профиль
            </button>
            <div style={{ ...menuItem, cursor: "default", justifyContent: "space-between" }}>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 9 }}><Icon name="palette" size={14} style={{ verticalAlign: 0 }} />Тема</span>
              <span style={{ display: "flex", gap: 4 }}>{themeBtn("discord", "Lagoon")}{themeBtn("neo", "Neo")}</span>
            </div>
            <div style={{ ...menuItem, cursor: "default", justifyContent: "space-between" }}>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 9 }}><Icon name="layout" size={14} style={{ verticalAlign: 0 }} />Новый интерфейс</span>
              <button
                type="button"
                title="Вернуть прежний интерфейс"
                onClick={() => { setMenu(false); applyUi("classic"); }}
                style={{ border: "none", padding: "3px 8px", fontSize: 10, fontWeight: 700, cursor: "pointer", borderRadius: t.r.xs, letterSpacing: 0.5, background: t.accent, color: t.accentInk, fontFamily: t.monoFont }}
              >ВКЛ</button>
            </div>
            <button type="button" style={menuItem} onClick={() => { setMenu(false); onCheckUpdates(); }}>
              <Icon name="flip" size={14} style={{ verticalAlign: 0 }} />Проверить обновления
            </button>
            <button type="button" style={{ ...menuItem, color: t.danger }} onClick={() => { setMenu(false); onLogout(); }}>
              <Icon name="logout" size={14} style={{ verticalAlign: 0 }} />Выйти
            </button>
          </div>
        </>
      )}
    </nav>
  );
}
