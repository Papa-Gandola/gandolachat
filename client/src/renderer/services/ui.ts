import { useEffect, useState } from "react";

// Переключатель интерфейса: «classic» — прежний UI, «v2» — редизайн
// (ветка `renderer/v2/`, собирается экран за экраном; старые компоненты не
// трогаются). Решение хозяина 15.12: новый дизайн включается тумблером,
// выключен — показывается старый; когда всем понравится, старый уберём.
export type UiMode = "classic" | "v2";

const STORAGE_KEY = "gandola-ui";
const listeners = new Set<(u: UiMode) => void>();

export function getUi(): UiMode {
  try {
    return localStorage.getItem(STORAGE_KEY) === "v2" ? "v2" : "classic";
  } catch {
    return "classic";
  }
}

// Класс на body — для CSS-переменных v2 (styles/v2.css) и шрифтов.
function applyClass(u: UiMode) {
  document.body.classList.toggle("ui-v2", u === "v2");
}

export function applyUi(u: UiMode) {
  try { localStorage.setItem(STORAGE_KEY, u); } catch { /* приватный режим */ }
  applyClass(u);
  listeners.forEach((l) => l(u));
}

export function initUi() {
  applyClass(getUi());
}

export function useUi(): UiMode {
  const [ui, setUi] = useState<UiMode>(getUi());
  useEffect(() => {
    listeners.add(setUi);
    return () => { listeners.delete(setUi); };
  }, []);
  return ui;
}
