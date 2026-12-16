import React from "react";
import Icon from "../components/Icon";
import { IconName } from "../components/icons";
import { getFileUrl } from "../services/api";
import { CompBadge, CompStar, CosUser, glowStyle, nameColor, titleOf } from "../components/cosmetics";
import { V2Theme, v2Label } from "./theme";

// Мелкие кирпичи нового интерфейса — порт `v2/tokens.jsx` из пакета
// дизайнера. Все принимают тему `t` (useV2Theme), чтобы rail, сайдбар и
// экраны собирались из одних деталей в обеих шкурках.

const AVATAR_COLORS = ["#5865f2", "#57f287", "#fee75c", "#ed4245", "#eb459e", "#faa61a", "#00b0f4"];
export function stringToColor(str: string): string {
  let hash = 0;
  for (let i = 0; i < str.length; i++) hash = str.charCodeAt(i) + ((hash << 5) - hash);
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
}

// Аватар: картинка или инициал на цвете от имени; группа — # на синем,
// канал — рупор. online/inDota — точка в углу (в Neo — квадрат со свечением).
export function V2Avatar({ t, name, url, size = 32, kind = "user", online, inDota, ring, frame }: {
  t: V2Theme; name: string; url?: string | null; size?: number;
  kind?: "user" | "group" | "channel" | "notes";
  online?: boolean; inDota?: boolean; ring?: string; frame?: string | null;
}) {
  const radius = kind === "user" ? t.r.avatar : t.r.avatarGroup;
  const src = url ? (url.startsWith("http") ? url : getFileUrl(url)) : null;
  const bg = kind === "group" ? "#4a3fb8" : kind === "channel" ? "#3a4bb8" : kind === "notes" ? t.accentSoft : stringToColor(name || "?");
  const shadow = frame ? `0 0 0 2px ${t.bgSidebar}, 0 0 0 4px ${frame}` : ring ? `0 0 0 2px ${ring}` : "none";
  return (
    <div style={{ position: "relative", width: size, height: size, flexShrink: 0 }}>
      {src ? (
        <img src={src} alt={name} style={{ width: size, height: size, borderRadius: radius, objectFit: "cover", display: "block", boxShadow: shadow }} />
      ) : (
        <div style={{
          width: size, height: size, borderRadius: radius, background: bg, boxShadow: shadow,
          display: "flex", alignItems: "center", justifyContent: "center",
          color: kind === "notes" ? t.accent : "#fff", fontWeight: 700, fontSize: Math.round(size * 0.42), fontFamily: t.ui, userSelect: "none",
        }}>
          {kind === "group" ? <Icon name="hash" size={Math.round(size * 0.47)} />
            : kind === "channel" ? <Icon name="volume" size={Math.round(size * 0.47)} />
            : kind === "notes" ? <Icon name="note" size={Math.round(size * 0.5)} />
            : (name || "?").charAt(0).toUpperCase()}
        </div>
      )}
      {(online || inDota) && (
        <span
          title={inDota ? "в Доте" : "онлайн"}
          className="online-dot"
          style={{
            position: "absolute", right: -2, bottom: -2, width: Math.max(9, size * 0.3), height: Math.max(9, size * 0.3),
            borderRadius: t.mono ? 0 : "50%", background: inDota ? t.danger : t.success,
            boxShadow: `0 0 0 2px ${t.bgSidebar}${t.decor ? `, 0 0 8px ${inDota ? t.danger : t.success}` : ""}`,
          }}
        />
      )}
    </div>
  );
}

// Ник с косметикой Гандолиума: цвет, свечение, значок, звезда, уровень, титул
export function Nick({ t, name, user, size = 13, withLevel, withTitle, style }: {
  t: V2Theme; name: string; user?: CosUser | null; size?: number; withLevel?: boolean; withTitle?: boolean; style?: React.CSSProperties;
}) {
  const color = nameColor(user as any) || t.text;
  const title = withTitle ? titleOf(user) : null;
  return (
    <span style={{ display: "inline-flex", alignItems: "baseline", gap: 5, minWidth: 0, maxWidth: "100%", ...style }}>
      <span style={{ color, fontWeight: 600, fontSize: size, fontFamily: t.ui, ...glowStyle(user), overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0 }}>{name}</span>
      <CompBadge user={user} size={size - 1} />
      <CompStar user={user} size={size - 1} />
      {withLevel && user?.comp_max_level != null && user.comp_max_level > 0 && (
        <span style={{ fontSize: 9.5, fontFamily: t.monoFont, color: t.gas, fontWeight: 700, padding: "0 4px", border: `1px solid ${t.gas}55`, borderRadius: t.r.xs, lineHeight: "14px", flexShrink: 0, display: "inline-block", boxSizing: "border-box", height: 16 }}>{user.comp_max_level}</span>
      )}
      {title && (
        <span style={{ fontSize: size - 3, color: t.textMuted, fontFamily: t.monoFont, fontStyle: t.mono ? "normal" : "italic", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {t.mono ? `// ${title}` : title}
        </span>
      )}
    </span>
  );
}

export function Pill({ t, children, color, ink, size = "sm", style, title }: {
  t: V2Theme; children: React.ReactNode; color?: string; ink?: string; size?: "sm" | "md"; style?: React.CSSProperties; title?: string;
}) {
  return (
    <span title={title} style={{
      display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 4,
      minWidth: size === "sm" ? 18 : 22, height: size === "sm" ? 18 : 22, padding: "0 6px",
      background: color || t.accent, color: ink || t.accentInk, borderRadius: t.r.pill,
      fontSize: size === "sm" ? 10.5 : 12, fontWeight: 700, fontFamily: t.monoFont, lineHeight: 1, flexShrink: 0,
      ...style,
    }}>{children}</span>
  );
}

export function Kbd({ t, children }: { t: V2Theme; children: React.ReactNode }) {
  return (
    <span style={{
      fontFamily: t.monoFont, fontSize: 10, color: t.textMuted, lineHeight: 1,
      padding: "3px 5px", border: `1px solid ${t.borderStrong}`, borderRadius: t.r.xs,
      background: t.bgHeader, whiteSpace: "nowrap",
    }}>{children}</span>
  );
}

export function SectionLabel({ t, text, count, action, style }: {
  t: V2Theme; text: string; count?: number; action?: React.ReactNode; style?: React.CSSProperties;
}) {
  return (
    <div style={{
      display: "flex", alignItems: "center", gap: 6, padding: "14px 14px 6px",
      color: t.textMuted, fontSize: 10.5, fontWeight: 600, letterSpacing: t.mono ? 0.5 : 1.1,
      fontFamily: t.ui, textTransform: "uppercase", ...style,
    }}>
      <span>{v2Label(t, text)}</span>
      {count != null && <span style={{ fontFamily: t.monoFont, opacity: 0.75 }}>{t.mono ? `[${count}]` : count}</span>}
      {action && <span style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 4, color: t.textDim }}>{action}</span>}
    </div>
  );
}

export type BtnKind = "primary" | "danger" | "outline" | "ghost" | "soft" | "accentSoft";

export function Btn({ t, children, kind = "ghost", size = "md", icon, color, style, title, onClick, disabled, active }: {
  t: V2Theme; children?: React.ReactNode; kind?: BtnKind; size?: "sm" | "md" | "lg"; icon?: IconName;
  color?: string; style?: React.CSSProperties; title?: string; onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  disabled?: boolean; active?: boolean;
}) {
  const h = size === "sm" ? 26 : size === "lg" ? 40 : 32;
  const k = active ? "accentSoft" : kind;
  const kinds: Record<BtnKind, React.CSSProperties> = {
    primary: { background: t.accent, color: t.accentInk, border: "1px solid transparent", boxShadow: t.decor ? t.glow(t.accent) : "none" },
    danger: { background: t.danger, color: "#fff", border: "1px solid transparent", boxShadow: t.decor ? t.glow(t.danger) : "none" },
    outline: { background: "transparent", color: color || t.text, border: `1px solid ${t.borderStrong}` },
    ghost: { background: "transparent", color: color || t.textDim, border: "1px solid transparent" },
    soft: { background: t.bgPanel, color: color || t.text, border: `1px solid ${t.border}` },
    accentSoft: { background: t.accentSoft, color: t.accent, border: `1px solid ${t.accent}44` },
  };
  const iconOnly = !!icon && !children;
  return (
    <button type="button" className="v2-btn" title={title} aria-label={title} onClick={onClick} disabled={disabled} style={{
      display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 7,
      height: h, padding: iconOnly ? 0 : `0 ${size === "sm" ? 10 : 14}px`, width: iconOnly ? h : undefined,
      borderRadius: t.r.md, cursor: disabled ? "default" : "pointer", fontFamily: t.ui, fontWeight: 600,
      fontSize: size === "sm" ? 11.5 : 12.5, letterSpacing: t.mono && k === "primary" ? 1 : 0,
      textTransform: t.mono && k === "primary" ? "uppercase" : "none",
      whiteSpace: "nowrap", opacity: disabled ? 0.4 : 1, flexShrink: 0, ...kinds[k], ...style,
    }}>
      {icon && <Icon name={icon} size={size === "sm" ? 13 : 15} style={{ verticalAlign: 0 }} />}
      {children}
    </button>
  );
}

export function Chip({ t, children, active, count, icon, style, onClick }: {
  t: V2Theme; children: React.ReactNode; active?: boolean; count?: number; icon?: IconName; style?: React.CSSProperties; onClick?: () => void;
}) {
  return (
    <button type="button" className="v2-chip" onClick={onClick} aria-pressed={active} style={{
      display: "inline-flex", alignItems: "center", gap: 5, height: 24, padding: "0 9px",
      borderRadius: t.r.pill, fontSize: 11.5, fontFamily: t.ui, cursor: "pointer", whiteSpace: "nowrap",
      background: active ? t.accentSoft : "transparent",
      color: active ? t.accent : t.textDim,
      border: `1px solid ${active ? t.accent + "66" : t.border}`,
      fontWeight: active ? 600 : 500, flexShrink: 0, ...style,
    }}>
      {icon && <Icon name={icon} size={12} style={{ verticalAlign: 0 }} />}
      {children}
      {count != null && count > 0 && <span style={{ fontFamily: t.monoFont, fontSize: 10, opacity: 0.8 }}>{count}</span>}
    </button>
  );
}

// Прогресс-бар (газ / уровень / задание)
export function Bar({ t, value, max = 100, color, height = 6, style }: {
  t: V2Theme; value: number; max?: number; color?: string; height?: number; style?: React.CSSProperties;
}) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return (
    <div style={{ height, background: t.bgHeader, borderRadius: t.r.pill, overflow: "hidden", border: `1px solid ${t.border}`, ...style }}>
      <div style={{ width: `${pct}%`, height: "100%", background: color || t.accent, borderRadius: t.r.pill, boxShadow: t.decor ? `0 0 8px ${color || t.accent}` : "none", transition: "width .3s" }} />
    </div>
  );
}

// CRT-сканлайны — только Neo
export function Scanlines({ t, opacity = 0.04 }: { t: V2Theme; opacity?: number }) {
  if (!t.decor) return null;
  return <div aria-hidden="true" style={{
    position: "absolute", inset: 0, pointerEvents: "none", opacity, zIndex: 1,
    backgroundImage: "repeating-linear-gradient(0deg, transparent, transparent 2px, #fff 2px, #fff 3px)",
  }} />;
}

// Угловые скобки — Neo-акцент на выделенных карточках
export function Corners({ t, color, size = 10 }: { t: V2Theme; color?: string; size?: number }) {
  if (!t.decor) return null;
  const c = color || t.accent;
  const base: React.CSSProperties = { position: "absolute", width: size, height: size, borderColor: c, borderStyle: "solid", borderWidth: 0, pointerEvents: "none" };
  return <>
    <span aria-hidden="true" style={{ ...base, top: -1, left: -1, borderTopWidth: 2, borderLeftWidth: 2 }} />
    <span aria-hidden="true" style={{ ...base, top: -1, right: -1, borderTopWidth: 2, borderRightWidth: 2 }} />
    <span aria-hidden="true" style={{ ...base, bottom: -1, left: -1, borderBottomWidth: 2, borderLeftWidth: 2 }} />
    <span aria-hidden="true" style={{ ...base, bottom: -1, right: -1, borderBottomWidth: 2, borderRightWidth: 2 }} />
  </>;
}

// Живая точка (онлайн / LIVE)
export function Dot({ t, color, blink, size = 7 }: { t: V2Theme; color?: string; blink?: boolean; size?: number }) {
  const c = color || t.success;
  return <span className={blink ? "v2-blink" : undefined} style={{
    display: "inline-block", width: size, height: size, borderRadius: t.mono ? 0 : "50%", background: c,
    boxShadow: t.decor ? `0 0 8px ${c}` : "none", flexShrink: 0,
  }} />;
}
