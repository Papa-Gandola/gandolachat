import { Theme } from "../theme/types";
import { discordTheme } from "../theme/discord";
import { LAGOON } from "./theme";

// Классическая тема «Discord» в палитре Lagoon: при включённом новом
// интерфейсе ThemeProvider отдаёт её вместо discordTheme, и все ещё не
// переехавшие экраны (переписка, Гандолиум, покер, настройки) сидят в той
// же палитре, что таб-бар и список чатов v2 — как на десктопе, где
// styles/v2.css переопределяет классические CSS-переменные. Neo в обеих
// версиях одна и та же — ей подмена не нужна.
export const lagoonClassicTheme: Theme = {
  ...discordTheme,
  colors: {
    bg: LAGOON.bg,
    bgElev: LAGOON.bgPanel,
    bgElevH: LAGOON.bgElevated,
    bgInput: LAGOON.bgInput,
    border: LAGOON.border,
    borderStrong: LAGOON.borderStrong,
    ink: LAGOON.text,
    inkDim: LAGOON.textDim,
    inkMuted: LAGOON.textMuted,
    accent: LAGOON.accent,
    accentText: LAGOON.accentInk,
    amber: LAGOON.warning,
    danger: LAGOON.danger,
    online: LAGOON.success,
    bubbleMine: LAGOON.mine,
    bubbleMineText: LAGOON.mineInk,
    bubbleOther: LAGOON.bgPanel,
    bubbleOtherText: LAGOON.text,
  },
  radius: { sm: 6, md: 10, lg: 14, bubble: 16 },
};
