import React, { useState } from "react";
import { authApi } from "../services/api";

// Логика экрана входа, общая для классического Auth и V2Auth (3.1.1):
// вход / заявка на регистрацию / «заявка ждёт одобрения». Вынесено из
// Auth.tsx один в один, классика деструктурирует под прежними именами.

// Человеческий текст ошибки входа. Раньше всё, что без `detail` от сервера,
// показывалось как «Ошибка. Попробуй снова» — и человек с правильным
// паролем, у которого просто нет связи с сервером (DNS, провайдер, VPN,
// антивирус), думал, что ошибся в пароле (02.10: у одного друга «иногда
// не пускает с правильным паролем», у него же не доходят звонки — одна
// и та же сеть). Код ошибки (ERR_NETWORK, ECONNABORTED) — для баг-репорта.
export function describeAuthError(err: any): string {
  const res = err?.response;
  if (!res) {
    const code = err?.code ? ` (${err.code})` : "";
    return `Нет связи с сервером${code}. Пароль тут ни при чём — проверь интернет, VPN или антивирус и попробуй ещё раз`;
  }
  const detail = typeof res.data?.detail === "string" ? res.data.detail : "";
  const st: number = res.status ?? 0;
  if (st === 401) return detail || "Неверное имя или пароль";
  if (st === 403) return detail || "Аккаунт ещё не одобрен админом";
  if (st === 429) return detail || "Слишком много попыток — подожди минуту";
  if (st >= 500) return `Сервер ответил ошибкой ${st} — он перезапускается или перегружен, попробуй через минуту`;
  return detail || `Ошибка ${st || ""}. Попробуй снова`.replace("  ", " ");
}

// Поданная заявка переживает перезапуск: новый интерфейс показывает экран
// «Заявка ждёт одобрения» с ником и временем подачи, пока человек не вошёл
// или не нажал «войти другим аккаунтом». Классика на запись не смотрит.
export type PendingInfo = { username: string; at: string };
const PENDING_KEY = "gandola-pending";

export function readPending(): PendingInfo | null {
  try {
    const raw = localStorage.getItem(PENDING_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw);
    return p && typeof p.username === "string" && typeof p.at === "string" ? p : null;
  } catch {
    return null;
  }
}

function writePending(p: PendingInfo | null) {
  try {
    if (p) localStorage.setItem(PENDING_KEY, JSON.stringify(p));
    else localStorage.removeItem(PENDING_KEY);
  } catch { /* приватный режим */ }
}

export function useAuthLogic(onLogin: (token: string, user: any) => void) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [pendingMessage, setPendingMessage] = useState("");
  const [pending, setPending] = useState<PendingInfo | null>(readPending);
  // Результат «Проверить статус» на экране заявки
  const [checkNote, setCheckNote] = useState("");

  function finishLogin(access_token: string, user: any) {
    if (rememberMe) {
      localStorage.setItem("token", access_token);
    } else {
      sessionStorage.setItem("token", access_token);
    }
    writePending(null);
    setPending(null);
    onLogin(access_token, user);
  }

  async function handleSubmit(e?: React.FormEvent) {
    e?.preventDefault();
    setError("");
    setLoading(true);
    try {
      let res;
      if (mode === "register") {
        res = await authApi.register(username, password);
        if (res.data.status === "pending") {
          setError("");
          setPendingMessage(res.data.message);
          const p = { username, at: new Date().toISOString() };
          writePending(p);
          setPending(p);
          return;
        }
      } else {
        res = await authApi.login(username, password);
      }
      const { access_token, user } = res.data;
      finishLogin(access_token, user);
    } catch (err: any) {
      setError(describeAuthError(err));
    } finally {
      setLoading(false);
    }
  }

  // «Проверить статус» заявки: пробуем войти тем же паролем. 403 = всё ещё
  // ждёт, успех = одобрили (и мы уже внутри), прочее — текст ошибки.
  async function checkStatus() {
    if (!pending) return;
    if (!password) { setCheckNote("Введи пароль от заявки — им и проверим"); return; }
    setLoading(true);
    setCheckNote("");
    try {
      const res = await authApi.login(pending.username, password);
      const { access_token, user } = res.data;
      finishLogin(access_token, user);
    } catch (err: any) {
      const st = err?.response?.status;
      if (st === 403) setCheckNote(`Всё ещё ждёт одобрения · проверено ${new Date().toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })}`);
      else if (st === 401) setCheckNote("Пароль не подошёл — проверь и попробуй ещё раз");
      else setCheckNote(describeAuthError(err));
    } finally {
      setLoading(false);
    }
  }

  // Назад к форме входа с экрана заявки (другой аккаунт)
  function leavePending() {
    writePending(null);
    setPending(null);
    setPendingMessage("");
    setCheckNote("");
    setMode("login");
    setError("");
  }

  return {
    mode, setMode, username, setUsername, password, setPassword, showPassword, setShowPassword,
    rememberMe, setRememberMe, error, setError, loading, pendingMessage, setPendingMessage,
    pending, checkNote, handleSubmit, checkStatus, leavePending,
  };
}
