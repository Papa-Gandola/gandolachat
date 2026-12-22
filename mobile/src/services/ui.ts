import { useEffect, useState } from "react";

import * as SecureStore from "./secureStorage";

// Переключатель интерфейса мобилки: «classic» — прежний UI, «v2» — редизайн
// по макету дизайнера «Gandola Android v2» (ветка `src/v2/`, собирается
// экран за экраном; старые экраны не трогаются). Как на десктопе (решение
// хозяина 15.12): новый дизайн включается тумблером, выключен — прежний.
// Зеркало десктопного services/ui.ts, хранилище — secureStorage
// (localStorage в PWA, SecureStore на нативе), читается асинхронно до
// первого рендера (App.tsx ждёт `useUiLoaded`).
export type UiMode = "classic" | "v2";

const STORAGE_KEY = "gandola.ui";
const listeners = new Set<(u: UiMode) => void>();
let current: UiMode = "classic";
let loaded: Promise<void> | null = null;

export function getUi(): UiMode {
  return current;
}

export function setUi(u: UiMode) {
  if (u === current) return;
  current = u;
  SecureStore.setItemAsync(STORAGE_KEY, u).catch(() => {});
  listeners.forEach((l) => l(u));
}

export function loadUi(): Promise<void> {
  if (!loaded) {
    loaded = SecureStore.getItemAsync(STORAGE_KEY)
      .then((v) => {
        if (v === "v2" || v === "classic") current = v;
      })
      .catch(() => {});
  }
  return loaded;
}

export function useUi(): UiMode {
  const [ui, set] = useState<UiMode>(current);
  useEffect(() => {
    listeners.add(set);
    set(current);
    return () => {
      listeners.delete(set);
    };
  }, []);
  return ui;
}

// true, когда сохранённый режим прочитан — до этого App ничего не рисует,
// чтобы не мигнуть классикой перед v2
export function useUiLoaded(): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let alive = true;
    loadUi().then(() => {
      if (alive) setReady(true);
    });
    return () => {
      alive = false;
    };
  }, []);
  return ready;
}
