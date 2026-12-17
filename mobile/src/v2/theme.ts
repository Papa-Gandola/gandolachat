import { useTheme } from "../theme";

// Токены нового интерфейса мобилки — порт десктопного `v2/theme.ts` (макет
// `v2/tokens.jsx` дизайнера) на значения react-native: цвета те же, радиусы
// числами, шрифты — именами загруженных семейств. Две шкурки: Lagoon
// соответствует теме «Discord», Neo — «Neo» (своих цветов Neo на мобилке
// нет — дефолтные #0a0a0a / #c6ff3d, как в макете).

export type V2Radii = {
  xs: number; sm: number; md: number; lg: number; xl: number; pill: number;
  bubble: number; avatar: number | null; avatarGroup: number;
};

export type V2Theme = {
  id: "lagoon" | "neo";
  name: string;
  mono: boolean;   // интерфейсные подписи моноширинным + «// ПОДПИСЬ»
  decor: boolean;  // сканлайны, угловые скобки, свечение
  bg: string; bgSidebar: string; bgHeader: string; bgPanel: string; bgRail: string;
  bgHover: string; bgActive: string; bgInput: string; bgCard: string; bgElevated: string;
  border: string; borderStrong: string;
  text: string; textDim: string; textMuted: string;
  accent: string; accentInk: string; accentSoft: string;
  danger: string; success: string; warning: string; info: string;
  gas: string; gold: string;
  mine: string; mineInk: string;
  ui: string; uiBold: string; monoFont: string;
  r: V2Radii;
};

// Шрифты, загруженные в App.tsx (expo-google-fonts). На нативе fontWeight
// отдельного файла не подменяет — жирный «Inter» = Inter_500Medium.
export const V2_SANS = "Inter_400Regular";
export const V2_SANS_BOLD = "Inter_500Medium";
export const V2_MONO = "JetBrainsMono_500Medium";

export const LAGOON: V2Theme = {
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
  ui: V2_SANS, uiBold: V2_SANS_BOLD, monoFont: V2_MONO,
  r: { xs: 4, sm: 6, md: 10, lg: 14, xl: 18, pill: 999, bubble: 16, avatar: null, avatarGroup: 10 },
};

export const NEO: V2Theme = {
  id: "neo", name: "Neo Venezia", mono: true, decor: true,
  bg: "#0a0a0a", bgSidebar: "#0d0d0d", bgHeader: "#070707", bgPanel: "#131313",
  bgRail: "#050505", bgHover: "rgba(255,255,255,0.04)", bgActive: "#141414",
  bgInput: "#0f0f0f", bgCard: "#101010", bgElevated: "#171717",
  border: "rgba(255,255,255,0.07)", borderStrong: "rgba(255,255,255,0.14)",
  text: "#e6e6e6", textDim: "#8c8c8c", textMuted: "#5e5e5e",
  accent: "#c6ff3d", accentInk: "#0a0a0a", accentSoft: "#c6ff3d1a",
  danger: "#ff3d6b", success: "#c6ff3d", warning: "#ffb84d", info: "#5cc8ff",
  gas: "#ffb84d", gold: "#ffd166",
  mine: "#c6ff3d", mineInk: "#0a0a0a",
  ui: V2_MONO, uiBold: V2_MONO, monoFont: V2_MONO,
  r: { xs: 0, sm: 0, md: 0, lg: 0, xl: 0, pill: 0, bubble: 12, avatar: 6, avatarGroup: 6 },
};

// Подпись раздела: в Neo — «// ГРУППЫ», в Lagoon — «ГРУППЫ»
export function v2Label(t: V2Theme, text: string): string {
  return t.mono ? `// ${text}` : text;
}

// Радиус аватара: null = круг
export function avatarRadius(t: V2Theme, size: number): number {
  return t.r.avatar == null ? size / 2 : t.r.avatar;
}

export function v2ThemeFor(themeId: string): V2Theme {
  return themeId === "neo" ? NEO : LAGOON;
}

export function useV2Theme(): V2Theme {
  return v2ThemeFor(useTheme().id);
}
