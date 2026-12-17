import React from "react";
import { UserOut } from "../services/api";

// Подсказка «@ник» над полем ввода (упоминания, 3.1.3): список участников
// по набранному после «@» префиксу + «все». Управление — стрелки, Enter/Tab,
// Esc — в useChatLogic.handleMentionKey, здесь только разметка. Общая для
// классики и нового интерфейса: цвета через CSS-переменные (v2 их
// переопределяет под свою палитру).
export type MentionItem = { id: number | "all"; name: string; user?: UserOut };

export default function MentionPopup({ items, index, onPick, onHover, isNeo }: {
  items: MentionItem[]; index: number; onPick: (it: MentionItem) => void; onHover: (i: number) => void; isNeo: boolean;
}) {
  if (items.length === 0) return null;
  const mono = isNeo ? { fontFamily: "var(--font-mono)" } : {};
  return (
    <div role="listbox" aria-label="Упомянуть" data-mention-popup style={{
      position: "absolute", left: 8, bottom: "100%", marginBottom: 6, zIndex: 30, minWidth: 220, maxWidth: 320,
      background: "var(--bg-tertiary)", border: `1px solid ${isNeo ? "var(--accent)" : "var(--border)"}`,
      borderRadius: isNeo ? 0 : 8, boxShadow: "var(--shadow)", padding: 4, ...mono,
    }}>
      {items.map((it, i) => (
        <div
          key={String(it.id)}
          role="option"
          aria-selected={i === index}
          onMouseDown={(e) => { e.preventDefault(); onPick(it); }}
          onMouseEnter={() => onHover(i)}
          style={{
            display: "flex", alignItems: "center", gap: 8, padding: "6px 10px", borderRadius: isNeo ? 0 : 6, cursor: "pointer",
            background: i === index ? "var(--bg-active)" : "transparent", color: "var(--text-primary)", fontSize: 13,
          }}
        >
          <span style={{ color: "var(--accent)", fontWeight: 700 }}>@</span>
          <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{it.name}</span>
          {it.id === "all" && <span style={{ fontSize: 10.5, color: "var(--text-muted)" }}>всем в чате</span>}
        </div>
      ))}
    </div>
  );
}
