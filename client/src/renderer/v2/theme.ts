import { useEffect, useState } from "react";
import { getNeoColors, getTheme, subscribeTheme, Theme } from "../services/theme";

// Токены нового интерфейса (макет v2/tokens.jsx из пакета дизайнера):
// одна структура, две шкурки. Отличаются ТОЛЬКО цвета, радиусы, шрифт
// интерфейсных подписей и декор (сканлайны, угловые скобки, свечение).
// Lagoon соответствует выбору темы «Discord», Neo — «Neo»; свои цвета
// Neo (фон/акцент из localStorage) уважаются.

export type V2Radii = {
  xs: number; sm: number; md: number; lg: number; xl: number; pill: number;
  bubble: number; avatar: number | string; avatarGroup: number;
};

export type V2Theme = {
  id: "lagoon" | "neo" | "classic";
  name: string;
  mono: boolean;   // интерфейсные подписи моноширинным
  decor: boolean;  // сканлайны, скобки, свечение
  bg: string; bgSidebar: string; bgHeader: string; bgPanel: string; bgRail: string;
  bgHover: string; bgActive: string; bgInput: string; bgCard: string; bgElevated: string;
  border: string; borderStrong: string;
  text: string; textDim: string; textMuted: string;
  accent: string; accentInk: string; accentSoft: string;
  danger: string; success: string; warning: string; info: string;
  gas: string; gold: string;
  mine: string; mineInk: string;
  ui: string; monoFont: string;
  r: V2Radii;
  shadow: string;
  glow: (c: string) => string;
};

export const V2_SANS = "var(--font-sans)";
export const V2_MONO = "var(--font-mono)";

const LAGOON: V2Theme = {
  id: "lagoon", name: "Midnight Lagoon", mono: false, decor: false,
  bg: "#0c1220", bgSidebar: "#0f172b", bgHeader: "#0a0f1b", bgPanel: "#121a2d",
  bgRail: "#080c16", bgHover: "rgba(255,255,255,0.045)", bgActive: "rgba(92,200,255,0.10)",
  bgInput: "#0a0f1b", bgCard: "#111a2e", bgElevated: "#162238",
  border: "rgba(255,255,255,0.07)", borderStrong: "rgba(255,255,255,0.13)",
  text: "#e6ecf5", textDim: "#8b99b3", textMuted: "#5f6f8d",
  accent: "#5cc8ff", accentInk: "#061428", accentSoft: "rgba(92,200,255,0.14)",
  danger: "#ff6b8a", success: "#3ddc84", warning: "#ffb84d", info: "#5cc8ff",
  gas: "#ffb84d", gold: "#ffd166",
  mine: "#2f6fe0", mineInk: "#ffffff",
  ui: V2_SANS, monoFont: V2_MONO,
  r: { xs: 4, sm: 6, md: 10, lg: 14, xl: 18, pill: 999, bubble: 16, avatar: "50%", avatarGroup: 10 },
  shadow: "0 12px 32px rgba(0,0,0,0.45)",
  glow: (c) => `0 0 0 1px ${c}33`,
};

// Classic (3.1.5, хозяин 18.12): раскладка и радиусы Lagoon, цвета старого
// Discord — те, в которых приложение выглядело до редизайна.
const CLASSIC: V2Theme = {
  id: "classic", name: "Discord Classic", mono: false, decor: false,
  bg: "#36393f", bgSidebar: "#2f3136", bgHeader: "#202225", bgPanel: "#2f3136",
  bgRail: "#202225", bgHover: "rgba(255,255,255,0.05)", bgActive: "rgba(79,84,92,0.48)",
  bgInput: "#40444b", bgCard: "#2f3136", bgElevated: "#3a3d44",
  border: "rgba(255,255,255,0.06)", borderStrong: "rgba(255,255,255,0.12)",
  text: "#dcddde", textDim: "#b9bbbe", textMuted: "#72767d",
  accent: "#5865f2", accentInk: "#ffffff", accentSoft: "rgba(88,101,242,0.18)",
  danger: "#ed4245", success: "#3ba55d", warning: "#faa61a", info: "#00b0f4",
  gas: "#faa61a", gold: "#ffd166",
  mine: "#5865f2", mineInk: "#ffffff",
  ui: V2_SANS, monoFont: V2_MONO,
  r: { xs: 4, sm: 6, md: 10, lg: 14, xl: 18, pill: 999, bubble: 16, avatar: "50%", avatarGroup: 10 },
  shadow: "0 12px 32px rgba(0,0,0,0.45)",
  glow: (c) => `0 0 0 1px ${c}33`,
};

function mixHex(a: string, b: string, ratio: number): string {
  const pa = parseInt(a.replace("#", ""), 16);
  const pb = parseInt(b.replace("#", ""), 16);
  const ra = (pa >> 16) & 255, ga = (pa >> 8) & 255, ba = pa & 255;
  const rb = (pb >> 16) & 255, gb = (pb >> 8) & 255, bb = pb & 255;
  const r = Math.round(ra + (rb - ra) * ratio);
  const g = Math.round(ga + (gb - ga) * ratio);
  const bl = Math.round(ba + (bb - ba) * ratio);
  return "#" + ((1 << 24) | (r << 16) | (g << 8) | bl).toString(16).slice(1);
}

// Neo: от своих bg/accent (как applyNeoVariables в services/theme.ts);
// с дефолтными #0a0a0a / #c6ff3d получаются цвета макета.
function neoTheme(bg: string, accent: string): V2Theme {
  const hex = /^#[0-9a-f]{6}$/i;
  const b = hex.test(bg) ? bg : "#0a0a0a";
  const a = hex.test(accent) ? accent : "#c6ff3d";
  return {
    id: "neo", name: "Neo Venezia", mono: true, decor: true,
    bg: b, bgSidebar: mixHex(b, "#ffffff", 0.012), bgHeader: mixHex(b, "#000000", 0.3), bgPanel: mixHex(b, "#ffffff", 0.036),
    bgRail: mixHex(b, "#000000", 0.5), bgHover: "rgba(255,255,255,0.04)", bgActive: mixHex(b, "#ffffff", 0.04),
    bgInput: mixHex(b, "#ffffff", 0.02), bgCard: mixHex(b, "#ffffff", 0.024), bgElevated: mixHex(b, "#ffffff", 0.052),
    border: "rgba(255,255,255,0.07)", borderStrong: "rgba(255,255,255,0.14)",
    text: "#e6e6e6", textDim: "#8c8c8c", textMuted: "#5e5e5e",
    accent: a, accentInk: b, accentSoft: a + "1a",
    danger: "#ff3d6b", success: a, warning: "#ffb84d", info: "#5cc8ff",
    gas: "#ffb84d", gold: "#ffd166",
    mine: a, mineInk: b,
    ui: V2_MONO, monoFont: V2_MONO,
    r: { xs: 0, sm: 0, md: 0, lg: 0, xl: 0, pill: 0, bubble: 12, avatar: 6, avatarGroup: 6 },
    shadow: "0 12px 32px rgba(0,0,0,0.7)",
    glow: (c) => `0 0 14px ${c}40`,
  };
}

export function v2Theme(theme: Theme): V2Theme {
  if (theme === "neo") {
    const c = getNeoColors();
    return neoTheme(c.bg, c.accent);
  }
  if (theme === "classic") return CLASSIC;
  return LAGOON;
}

// Подпись раздела: в Neo — «// ГРУППЫ», в Lagoon — «ГРУППЫ»
export function v2Label(t: V2Theme, text: string): string {
  return t.mono ? `// ${text}` : text;
}

// Тема пересчитывается при смене темы и своих цветов Neo (saveNeoColors
// дёргает слушателей темы — см. services/theme.ts).
export function useV2Theme(): V2Theme {
  const [t, setT] = useState<V2Theme>(() => v2Theme(getTheme()));
  // Пересчёт и при смене темы, и при смене своих цветов Neo (тот же id темы)
  useEffect(() => subscribeTheme(() => setT(v2Theme(getTheme()))), []);
  return t;
}
