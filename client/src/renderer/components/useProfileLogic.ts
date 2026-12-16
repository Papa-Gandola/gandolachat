import React, { useEffect, useState } from "react";
import { UserOut, userApi } from "../services/api";
import QRCode from "qrcode";
import { bugReportMeta, getLogText } from "../services/logbuffer";

// Логика профиля, общая для классического ProfilePage и экрана «Настройки»
// нового интерфейса (3.1.1). Вынесено из ProfilePage.tsx один в один —
// классика деструктурирует результат под прежними именами, JSX не менялся.

export const BASE_URL = import.meta.env.VITE_API_URL || "https://2-26-117-77.sslip.io";

// QR ведёт на НАШ сервер: /apk зеркалирует свежий APK из релиза
// mobile-latest (GitHub-CDN у местных провайдеров виснет на хвосте
// закачки). Ссылка вечная — содержимое подменяет сам сервер.
export const APK_URL = `${BASE_URL}/apk`;
export const PWA_URL = `${BASE_URL}/app/`;

// Редактирование своего профиля: ник / статус / о себе / аватар.
export function useProfileEditor(initialUser: UserOut, currentUser: UserOut, onUpdate: (u: UserOut) => void) {
  const [user, setUser] = useState<UserOut>(initialUser);
  const [editingName, setEditingName] = useState(false);
  const [editingStatus, setEditingStatus] = useState(false);
  const [editingAbout, setEditingAbout] = useState(false);
  const [nameVal, setNameVal] = useState(user.username);
  const [statusVal, setStatusVal] = useState(user.status || "");
  const [aboutVal, setAboutVal] = useState(user.about || "");
  const [error, setError] = useState("");

  const isOwn = user.id === currentUser.id;

  useEffect(() => {
    // Re-fetch user from server
    if (initialUser.id !== currentUser.id) {
      userApi.getUser(initialUser.id).then((res) => setUser(res.data)).catch(() => {});
    } else {
      userApi.me().then((res) => setUser(res.data.user)).catch(() => {});
    }
  }, [initialUser.id]);

  async function saveName() {
    if (!nameVal.trim() || nameVal === user.username) { setEditingName(false); return; }
    try {
      const res = await userApi.updateProfile({ username: nameVal.trim() });
      setUser(res.data);
      onUpdate(res.data);
      setEditingName(false);
      setError("");
    } catch (err: any) {
      setError(err.response?.data?.detail || "Ошибка");
    }
  }

  async function saveStatus() {
    try {
      const res = await userApi.updateProfile({ status: statusVal });
      setUser(res.data);
      onUpdate(res.data);
      setEditingStatus(false);
    } catch {}
  }

  async function saveAbout() {
    try {
      const res = await userApi.updateProfile({ about: aboutVal });
      setUser(res.data);
      onUpdate(res.data);
      setEditingAbout(false);
    } catch {}
  }

  async function uploadAvatar(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const res = await userApi.uploadAvatar(file);
    setUser(res.data);
    onUpdate(res.data);
  }

  return {
    user, setUser, isOwn,
    editingName, setEditingName, editingStatus, setEditingStatus, editingAbout, setEditingAbout,
    nameVal, setNameVal, statusVal, setStatusVal, aboutVal, setAboutVal,
    error, setError,
    saveName, saveStatus, saveAbout, uploadAvatar,
  };
}

// Цвет заглушки аватара по нику (как в ProfilePage)
export function avatarColor(username: string): string {
  const colors = ["#5865f2", "#57f287", "#fee75c", "#ed4245", "#eb459e", "#faa61a", "#00b0f4"];
  let hash = 0;
  for (let i = 0; i < username.length; i++) hash = username.charCodeAt(i) + ((hash << 5) - hash);
  return colors[Math.abs(hash) % colors.length];
}

export function formatLastSeen(iso: string): string {
  const d = new Date(iso);
  const diff = Math.floor((Date.now() - d.getTime()) / 1000);
  if (diff < 60) return "только что";
  if (diff < 3600) return `${Math.floor(diff / 60)} мин. назад`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} ч. назад`;
  return d.toLocaleDateString("ru-RU") + " " + d.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
}

// Привязка Steam / Dota 2: привязать, обновить звание, отвязать (с
// подтверждением), тумблер «показывать, что я в Доте».
export function useDotaLink(user: UserOut, onUser: (u: UserOut) => void) {
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [confirmUnlink, setConfirmUnlink] = useState(false);
  const linked = !!user.dota_account_id;

  async function link() {
    if (!input.trim() || busy) return;
    setBusy(true);
    setErr("");
    try {
      const res = await userApi.linkSteam(input.trim());
      onUser(res.data);
      setInput("");
    } catch (e: any) {
      setErr(e.response?.data?.detail || "Не получилось — попробуй ещё раз");
    } finally {
      setBusy(false);
    }
  }

  async function refresh() {
    if (busy) return;
    setBusy(true);
    setErr("");
    try {
      const res = await userApi.refreshSteam();
      onUser(res.data);
    } catch (e: any) {
      setErr(e.response?.data?.detail || "Не получилось обновить");
    } finally {
      setBusy(false);
    }
  }

  async function unlink() {
    if (busy) return;
    setBusy(true);
    setErr("");
    try {
      const res = await userApi.unlinkSteam();
      onUser(res.data);
      setConfirmUnlink(false);
    } catch (e: any) {
      setErr(e.response?.data?.detail || "Не получилось отвязать");
    } finally {
      setBusy(false);
    }
  }

  async function setPresenceVisible(visible: boolean) {
    try {
      const res = await userApi.updateProfile({ dota_presence_visible: visible });
      onUser(res.data);
    } catch { /* сеть мигнула — чекбокс вернётся со свежим /me */ }
  }

  return { input, setInput, busy, err, confirmUnlink, setConfirmUnlink, linked, link, refresh, unlink, setPresenceVisible };
}

// «Нашёл баг, отправить логи» (просьба хозяина 02.10): описание + хвост
// консоли (services/logbuffer.ts) уходят на сервер, тот кладёт файл в ЛС
// админу (хозяину). Ничего выкачивать не надо.
export function useBugReport() {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const send = async () => {
    if (busy) return;
    setBusy(true);
    setErr(null);
    try {
      const res = await userApi.sendBugReport({
        note: note.trim(),
        log: getLogText(),
        meta: bugReportMeta({ mode: localStorage.getItem("gandola-mode") || "chat" }),
      });
      setDone(res.data.file_name);
      setNote("");
    } catch (e: any) {
      setErr(e.response?.data?.detail || "Не отправилось — проверь связь");
    } finally {
      setBusy(false);
    }
  };

  return { note, setNote, busy, done, err, send, reset: () => { setDone(null); setErr(null); } };
}

// Подпись под QR на APK — со СВОЕГО сервера (/apk/info из meta.json зеркала),
// а не с api.github.com: GitHub у местных провайдеров душат (грабля №12), и
// строчка с версией у части людей молча не появлялась.
export function useApkInfo(): string | null {
  const [apkInfo, setApkInfo] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    fetch(`${BASE_URL}/apk/info`)
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then((info) => {
        if (!alive) return;
        const when = info?.updated_at;
        const date = when ? new Date(when).toLocaleDateString("ru-RU") : "";
        const mb = info?.size ? `${Math.round(info.size / 1048576)} МБ` : "";
        const line = [info?.release_name, date && `от ${date}`, mb].filter(Boolean).join(" · ");
        setApkInfo(info?.release_name ? line : `версия сборки неизвестна${mb ? ` · ${mb}` : ""}`);
      })
      .catch((code) => {
        if (!alive) return;
        setApkInfo(code === 404 ? "сборка ещё готовится — QR заработает чуть позже" : "версия сборки недоступна (сервер не отвечает)");
      });
    return () => { alive = false; };
  }, []);
  return apkInfo;
}

// QR остаётся чёрным на белом в любой теме — иначе камеры его не читают.
export function useQrDataUrl(text: string): string {
  const [src, setSrc] = useState("");
  useEffect(() => {
    let alive = true;
    QRCode.toDataURL(text, { width: 264, margin: 1, color: { dark: "#000000", light: "#ffffff" } })
      .then((url) => { if (alive) setSrc(url); })
      .catch(() => {});
    return () => { alive = false; };
  }, [text]);
  return src;
}
