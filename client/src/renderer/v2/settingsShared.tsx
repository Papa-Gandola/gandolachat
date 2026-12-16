import React from "react";
import Icon from "../components/Icon";
import { V2Theme, v2Label } from "./theme";

// Мелкие строительные блоки экрана «Настройки» (3.1.1). На уровне модуля —
// компоненты с полями ввода нельзя объявлять внутри других компонентов
// (грабля «свой титул по одной букве», 02.12).

export function H2({ t, children }: { t: V2Theme; children: React.ReactNode }) {
  return <h2 style={{ margin: "0 0 16px", fontSize: 18, fontWeight: 700, color: t.text, fontFamily: t.mono ? t.monoFont : t.ui }}>{t.mono ? `> ${String(children)}_` : children}</h2>;
}

export function Label({ t, children, style }: { t: V2Theme; children: React.ReactNode; style?: React.CSSProperties }) {
  return <div style={{ fontSize: 10.5, fontWeight: 700, color: t.textDim, fontFamily: t.ui, textTransform: "uppercase", letterSpacing: 0.8, marginBottom: 6, ...style }}>{typeof children === "string" ? v2Label(t, children) : children}</div>;
}

export function Hint({ t, children, style }: { t: V2Theme; children: React.ReactNode; style?: React.CSSProperties }) {
  return <div style={{ fontSize: 11.5, lineHeight: 1.45, color: t.textMuted, fontFamily: t.ui, ...style }}>{children}</div>;
}

export function Card({ t, children, color, style }: { t: V2Theme; children: React.ReactNode; color?: string; style?: React.CSSProperties }) {
  return (
    <div style={{ padding: 14, borderRadius: t.r.lg, background: t.bgCard, border: `1px solid ${color ? color + "44" : t.border}`, position: "relative", ...style }}>
      {children}
    </div>
  );
}

export const inputStyle = (t: V2Theme): React.CSSProperties => ({
  width: "100%", boxSizing: "border-box", height: 36, padding: "0 12px", borderRadius: t.r.md,
  background: t.bgInput, border: `1px solid ${t.borderStrong}`, color: t.text, fontSize: 13,
  fontFamily: t.mono ? t.monoFont : t.ui, outline: "none",
});

export const selectStyle = (t: V2Theme): React.CSSProperties => ({
  ...inputStyle(t), cursor: "pointer", appearance: "auto" as any,
});

// Тумблер (role=switch) — строка с подписью и подсказкой
export function Toggle({ t, on, label, sub, color, onChange, disabled }: {
  t: V2Theme; on: boolean; label: React.ReactNode; sub?: React.ReactNode; color?: string; onChange: (v: boolean) => void; disabled?: boolean;
}) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 0", borderBottom: `1px solid ${t.border}`, opacity: disabled ? 0.55 : 1 }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 13, color: t.text, fontFamily: t.ui, fontWeight: 500 }}>{label}</div>
        {sub && <Hint t={t}>{sub}</Hint>}
      </div>
      <Switch t={t} on={on} color={color} onChange={onChange} disabled={disabled} label={typeof label === "string" ? label : undefined} />
    </div>
  );
}

export function Switch({ t, on, color, onChange, disabled, label }: {
  t: V2Theme; on: boolean; color?: string; onChange: (v: boolean) => void; disabled?: boolean; label?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!on)}
      style={{ width: 36, height: 20, borderRadius: t.r.pill, background: on ? (color || t.accent) : t.bgPanel, border: `1px solid ${on ? "transparent" : t.borderStrong}`, position: "relative", cursor: disabled ? "default" : "pointer", flexShrink: 0, padding: 0 }}
    >
      <span style={{ position: "absolute", top: 2, left: on ? 17 : 2, width: 14, height: 14, borderRadius: t.mono ? 0 : "50%", background: on ? t.accentInk : t.textMuted, transition: "left .15s" }} />
    </button>
  );
}

// Поле «значение + карандаш», по клику — инлайн-редактор (Enter сохранить,
// Esc отменить). Для ника/статуса/о себе.
export function EditField({ t, label, value, placeholder, hint, editing, draft, setDraft, onEdit, onSave, onCancel, multiline, maxLength, error, readOnly }: {
  t: V2Theme; label: string; value: string; placeholder?: string; hint?: React.ReactNode;
  editing: boolean; draft: string; setDraft: (v: string) => void; onEdit: () => void; onSave: () => void; onCancel: () => void;
  multiline?: boolean; maxLength?: number; error?: string; readOnly?: boolean;
}) {
  return (
    <div style={{ marginBottom: 14 }}>
      <Label t={t}>{label}</Label>
      {editing ? (
        <div style={{ display: "flex", gap: 6, alignItems: multiline ? "flex-start" : "center" }}>
          {multiline ? (
            <textarea
              autoFocus value={draft} maxLength={maxLength} rows={3}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); onCancel(); } }}
              style={{ ...inputStyle(t), height: "auto", padding: "8px 12px", resize: "vertical", lineHeight: 1.4 }}
              aria-label={label}
            />
          ) : (
            <input
              autoFocus value={draft} maxLength={maxLength}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") onSave(); if (e.key === "Escape") { e.stopPropagation(); onCancel(); } }}
              style={inputStyle(t)}
              aria-label={label}
            />
          )}
          <button type="button" title="Сохранить" onClick={onSave} style={{ height: 36, padding: "0 12px", border: "none", borderRadius: t.r.md, background: t.accent, color: t.accentInk, cursor: "pointer", display: "flex", alignItems: "center" }}><Icon name="check" size={14} /></button>
          <button type="button" title="Отмена" onClick={onCancel} style={{ height: 36, padding: "0 12px", border: `1px solid ${t.border}`, borderRadius: t.r.md, background: "transparent", color: t.textDim, cursor: "pointer", display: "flex", alignItems: "center" }}><Icon name="x" size={14} /></button>
        </div>
      ) : (
        <div
          role={readOnly ? undefined : "button"}
          onClick={readOnly ? undefined : onEdit}
          title={readOnly ? undefined : "Изменить"}
          style={{ display: "flex", alignItems: multiline ? "flex-start" : "center", gap: 8, minHeight: 36, padding: multiline ? "9px 12px" : "0 12px", borderRadius: t.r.md, background: t.bgInput, border: `1px solid ${t.border}`, cursor: readOnly ? "default" : "pointer" }}
        >
          <span style={{ flex: 1, fontSize: 13, lineHeight: 1.4, whiteSpace: multiline ? "pre-wrap" : "nowrap", overflow: "hidden", textOverflow: "ellipsis", color: value ? t.text : t.textMuted, fontFamily: t.mono ? t.monoFont : t.ui, fontStyle: !value && !t.mono ? "italic" : "normal", userSelect: "text" }}>
            {value || (t.mono ? `// ${placeholder || "не заполнено"}` : placeholder || "Не заполнено")}
          </span>
          {!readOnly && <Icon name="edit" size={13} style={{ color: t.accent, flexShrink: 0 }} />}
        </div>
      )}
      {error && <div style={{ fontSize: 11.5, color: t.danger, marginTop: 4 }}>{error}</div>}
      {hint && <Hint t={t} style={{ marginTop: 4 }}>{hint}</Hint>}
    </div>
  );
}
