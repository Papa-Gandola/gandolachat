import { useEffect, useState } from "react";

import { compendiumApi, CompendiumMe } from "../services/api";
import { wsService } from "../services/ws";

// Общее состояние «оболочки» нового интерфейса — то, что рисует таб-бар
// вне экранов: суммы непрочитанных/упоминаний (публикует useChats, который
// и так всё считает) и полоса газа под «Гандолиумом» (из /compendium/me;
// публикует CompendiumScreen после своей загрузки, а таб-бар дотягивает
// сам при старте, по карточке Гандолиума в чате и по реконнекту).

export interface GasState { gas: number; level: number; progress: number; target: number; linked: boolean }

type Shell = { unread: number; mentions: number; gas: GasState | null };
let state: Shell = { unread: 0, mentions: 0, gas: null };
const listeners = new Set<(s: Shell) => void>();

function emit() {
  listeners.forEach((l) => l(state));
}

export function publishCounts(unread: number, mentions: number) {
  if (state.unread === unread && state.mentions === mentions) return;
  state = { ...state, unread, mentions };
  emit();
}

export function publishGas(me: CompendiumMe) {
  const gas: GasState = {
    gas: me.gas ?? 0,
    level: me.level ?? 1,
    progress: me.level_progress ?? 0,
    target: me.level_target ?? 1,
    linked: !!me.linked,
  };
  state = { ...state, gas };
  emit();
}

let fetching: Promise<void> | null = null;
export function refreshGas(): Promise<void> {
  if (!fetching) {
    fetching = compendiumApi
      .me()
      .then((r) => publishGas(r.data))
      .catch(() => {})
      .finally(() => {
        fetching = null;
      });
  }
  return fetching;
}

export function useShell(): Shell {
  const [s, set] = useState(state);
  useEffect(() => {
    listeners.add(set);
    set(state);
    return () => {
      listeners.delete(set);
    };
  }, []);
  return s;
}

// Газ таб-бара: тянем при монтировании, по реконнекту и по карточкам
// Гандолиума (/quest_card — задание закрыто, уровень мог вырасти)
export function useGasWatch(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    void refreshGas();
    const onOpen = () => void refreshGas();
    const onMessage = (d: Record<string, unknown>) => {
      const c = d.content;
      if (typeof c === "string" && c.startsWith("/quest_card ")) void refreshGas();
    };
    wsService.on("_ws_open", onOpen);
    wsService.on("message", onMessage);
    return () => {
      wsService.off("_ws_open", onOpen);
      wsService.off("message", onMessage);
    };
  }, [enabled]);
}
