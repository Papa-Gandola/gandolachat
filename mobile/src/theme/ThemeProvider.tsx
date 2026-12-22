import * as SecureStore from "../services/secureStorage";
import { ReactNode, useEffect, useMemo, useState } from "react";

import { useUi } from "../services/ui";
import { lagoonClassicTheme } from "../v2/classicTheme";
import { defaultTheme, ThemeContext, THEMES } from "./index";
import { ThemeId } from "./types";

const STORAGE_KEY = "gandola.themeId";

interface Props {
  children: ReactNode;
}

export function ThemeProvider({ children }: Props) {
  const [themeId, setThemeIdState] = useState<ThemeId>(defaultTheme.id);
  // Новый интерфейс: «Discord» = палитра Lagoon и для классических экранов
  // (см. v2/classicTheme.ts), Neo — та же
  const ui = useUi();

  useEffect(() => {
    (async () => {
      try {
        const saved = await SecureStore.getItemAsync(STORAGE_KEY);
        if (saved === "neo" || saved === "discord") {
          setThemeIdState(saved);
        }
      } catch {
        // ignore — defaults stay
      }
    })();
  }, []);

  const value = useMemo(
    () => ({
      theme: ui === "v2" && themeId === "discord" ? lagoonClassicTheme : THEMES[themeId],
      themeId,
      setThemeId: (id: ThemeId) => {
        setThemeIdState(id);
        SecureStore.setItemAsync(STORAGE_KEY, id).catch(() => {});
      },
    }),
    [themeId, ui],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}
