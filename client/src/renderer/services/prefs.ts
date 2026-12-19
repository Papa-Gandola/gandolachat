import { useEffect, useState } from "react";

// Локальные настройки десктопа (экран «Настройки» нового интерфейса, 3.1.1):
// уведомления и предпочтительные устройства звонка. Хранятся в localStorage,
// по умолчанию = прежнее поведение, поэтому классический интерфейс без
// изменений, пока человек ничего не трогал.

export type NotifyPrefs = {
  system: boolean; // системные уведомления о новых сообщениях
  sound: boolean;  // звук нового сообщения
};

export type DevicePrefs = {
  mic: string;     // deviceId микрофона, "" = системный по умолчанию
  cam: string;     // deviceId камеры, "" = любая
  speaker: string; // deviceId вывода (setSinkId), "" = по умолчанию
};

// Шрифт интерфейса (3.1.5, хозяин 18.12): «inter» — Inter + JetBrains Mono
// из сборки (как в новом интерфейсе; так же выглядела старая версия у
// тех, у кого Inter стоял в системе), «system» — системный Segoe UI /
// Consolas. Класс `font-system` на body переопределяет --font-sans/--font-mono.
export type FontPref = "inter" | "system";
const FONT_KEY = "gandola-font";

export function getFontPref(): FontPref {
  try { return localStorage.getItem(FONT_KEY) === "system" ? "system" : "inter"; } catch { return "inter"; }
}

export function applyFont(pref: FontPref = getFontPref()) {
  document.body.classList.toggle("font-system", pref === "system");
}

export function saveFontPref(pref: FontPref) {
  try { localStorage.setItem(FONT_KEY, pref); } catch { /* приватный режим */ }
  applyFont(pref);
  listeners.forEach((l) => l());
}

const NOTIFY_KEY = "gandola-notify";
const DEVICES_KEY = "gandola-devices";
const DEFAULT_NOTIFY: NotifyPrefs = { system: true, sound: true };
const DEFAULT_DEVICES: DevicePrefs = { mic: "", cam: "", speaker: "" };
const listeners = new Set<() => void>();

function read<T extends object>(key: string, def: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return def;
    const parsed = JSON.parse(raw);
    return { ...def, ...(parsed && typeof parsed === "object" ? parsed : {}) };
  } catch {
    return def;
  }
}

export function getNotifyPrefs(): NotifyPrefs {
  return read(NOTIFY_KEY, DEFAULT_NOTIFY);
}

export function saveNotifyPrefs(patch: Partial<NotifyPrefs>) {
  const next = { ...getNotifyPrefs(), ...patch };
  try { localStorage.setItem(NOTIFY_KEY, JSON.stringify(next)); } catch { /* приватный режим */ }
  listeners.forEach((l) => l());
}

export function getDevicePrefs(): DevicePrefs {
  return read(DEVICES_KEY, DEFAULT_DEVICES);
}

export function saveDevicePrefs(patch: Partial<DevicePrefs>) {
  const next = { ...getDevicePrefs(), ...patch };
  try { localStorage.setItem(DEVICES_KEY, JSON.stringify(next)); } catch { /* приватный режим */ }
  listeners.forEach((l) => l());
}

// Хук на любые изменения настроек (перерисовать экран настроек/сайдбар)
export function usePrefsVersion(): number {
  const [v, setV] = useState(0);
  useEffect(() => {
    const l = () => setV((n) => n + 1);
    listeners.add(l);
    return () => { listeners.delete(l); };
  }, []);
  return v;
}
