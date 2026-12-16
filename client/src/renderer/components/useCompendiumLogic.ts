import { useEffect, useMemo, useRef, useState } from "react";
import { compendiumApi, CompendiumMe, CompendiumSeasonRow, CompendiumTrophy, SeasonArchive, BetsOverview, BetOut } from "../services/api";
import { wsService } from "../services/ws";

// Логика Гандолиума без разметки — вынесена из CompendiumPage.tsx ОДИН В
// ОДИН (15.12) ради нового интерфейса: классическая страница и
// v2/V2CompendiumPage показывают одно состояние по-разному. Заставка
// (отпечаток ролика, «отключить», громкость), /me, таблица сезона, архив,
// полки чужих трофеев, обратный отсчёт ротации, живое обновление по
// карточкам в чате и в полночь МСК.

export const BASE_URL = import.meta.env.VITE_API_URL || "https://2-26-117-77.sslip.io";
export const BLOOD = "#ff6a5e";
export const GOLD = "#ffd24a";
export const MONTHS_RU = ["январь", "февраль", "март", "апрель", "май", "июнь", "июль", "август", "сентябрь", "октябрь", "ноябрь", "декабрь"];
// "2026-09" → "сентябрь 2026"
export function seasonName(season: string): string {
  const [y, m] = season.split("-");
  return `${MONTHS_RU[Number(m) - 1] ?? m} ${y}`;
}
// Тизер: по умолчанию крутится при КАЖДОМ заходе в Гандолиум (по
// многочисленным просьбам трудящихся), по кругу — пока не нажали
// «Пропустить». Чек-бокс «отключить заставку» (на оверлее и в строке
// вкладок) убирает её насовсем — и так же возвращает. Файл раздаёт сервер;
// если его вдруг нет — оверлей молча закрывается.
export const INTRO_URL = `${BASE_URL}/uploads/compendium/intro.mp4`;
// Значение: JSON {"v": "<intro_version>"} — флаг «отключить» привязан к
// ролику: заменили видео → отпечаток с сервера (/me.intro_version) другой →
// флаг слетает, заставка крутится ещё раз (просьба хозяина 30.09). Старый
// формат "1" (до 2.3.16) — флаг от ПРЕЖНЕГО ролика: 2.3.16 привёз новый,
// поэтому «1» тоже снимается и заставка играет раз, как у всех (ревью
// 01.10: молчаливая привязка «1» к новому ролику лишала бы её именно тех,
// ради кого хозяин менял видео).
export const INTRO_OFF_KEY = "gandolium.introOff";
// Последний известный отпечаток ролика — им же бьём кэш: src ролика несёт
// ?v=<отпечаток>, новый файл на сервере = новый URL, старая копия из
// HTTP-кэша Electron не подсунется.
export const INTRO_VERSION_KEY = "gandolium.introVersion";
// Громкость заставки, 0..1; по умолчанию 50% — ролик на всю после запуска
// приложения бил по ушам (хозяин, 02.10)
export const INTRO_VOLUME_KEY = "gandolium.introVolume";
export const INTRO_VOLUME_DEFAULT = 0.5;

export function readIntroVersion(): string | null {
  try { return localStorage.getItem(INTRO_VERSION_KEY); } catch { return null; }
}

export function readIntroVolume(): number {
  try {
    const raw = localStorage.getItem(INTRO_VOLUME_KEY);
    if (raw === null) return INTRO_VOLUME_DEFAULT;
    const v = Number(raw);
    return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : INTRO_VOLUME_DEFAULT;
  } catch { return INTRO_VOLUME_DEFAULT; }
}

// Разовый показ заставки по просьбе из настроек («Посмотреть сейчас»)
export const INTRO_ONCE_KEY = "gandolium.introOnce";
export function consumeIntroOnce(): boolean {
  try {
    if (sessionStorage.getItem(INTRO_ONCE_KEY) !== "1") return false;
    sessionStorage.removeItem(INTRO_ONCE_KEY);
    return true;
  } catch { return false; }
}

export function readIntroOffRaw(): string | null {
  try { return localStorage.getItem(INTRO_OFF_KEY); } catch { return null; }
}

export function readIntroOff(): boolean {
  return !!readIntroOffRaw();
}

// До полуночи по МСК (UTC+3) — момент ротации ежедневок
export function msToDailyReset(): number {
  const now = new Date();
  const mskNow = new Date(now.getTime() + 3 * 3600_000);
  const next = new Date(Date.UTC(mskNow.getUTCFullYear(), mskNow.getUTCMonth(), mskNow.getUTCDate() + 1));
  return next.getTime() - mskNow.getTime();
}

export function fmtLeft(ms: number): string {
  const h = Math.floor(ms / 3600_000);
  const m = Math.floor((ms % 3600_000) / 60_000);
  return h > 0 ? `${h}ч ${m}м` : `${m}м`;
}


export function useCompendiumLogic() {
  const [data, setData] = useState<CompendiumMe | null>(null);
  const [betsTick, setBetsTick] = useState(0);
  // Панель приза перечитывается по финальной карточке и в полночь МСК
  // (подсказки открываются 8/15/22-го — на открытом экране иначе не появятся)
  const [prizeTick, setPrizeTick] = useState(0);
  const [seasonRows, setSeasonRows] = useState<CompendiumSeasonRow[] | null>(null);
  const [seasonError, setSeasonError] = useState(false);
  const [archive, setArchive] = useState<SeasonArchive[] | null>(null);
  const [archiveError, setArchiveError] = useState(false);
  const [expandedUsers, setExpandedUsers] = useState<Set<number>>(new Set());
  const [userTrophies, setUserTrophies] = useState<Record<number, CompendiumTrophy[]>>({});
  const [resetLeft, setResetLeft] = useState(msToDailyReset());
  const [error, setError] = useState("");
  const [introOff, setIntroOffState] = useState(readIntroOff);
  // «Посмотреть сейчас» из настроек v2 (3.1.1): флаг на один показ, не
  // трогая «отключить заставку»; если Гандолиум уже открыт — событие.
  const [showIntro, setShowIntro] = useState(() => !readIntroOff() || consumeIntroOnce());
  useEffect(() => {
    const onPlay = () => { consumeIntroOnce(); setShowIntro(true); };
    window.addEventListener("gandola-play-intro", onPlay);
    return () => window.removeEventListener("gandola-play-intro", onPlay);
  }, []);
  const [introVersion, setIntroVersion] = useState<string | null>(readIntroVersion);
  const introRef = useRef<HTMLVideoElement>(null);
  const introSrc = introVersion ? `${INTRO_URL}?v=${encodeURIComponent(introVersion)}` : INTRO_URL;
  const [introVolume, setIntroVolumeState] = useState(readIntroVolume);
  const introVolumeRef = useRef(introVolume);

  function setIntroVolume(v: number) {
    const vol = Math.min(1, Math.max(0, v));
    introVolumeRef.current = vol;
    setIntroVolumeState(vol);
    if (introRef.current) introRef.current.volume = vol;
    try { localStorage.setItem(INTRO_VOLUME_KEY, String(vol)); } catch { /* ок */ }
  }

  function introDone() {
    setShowIntro(false);
  }

  function setIntroOff(off: boolean) {
    setIntroOffState(off);
    try {
      if (off) localStorage.setItem(INTRO_OFF_KEY, introVersion ? JSON.stringify({ v: introVersion }) : "1");
      else localStorage.removeItem(INTRO_OFF_KEY);
    } catch { /* приватный режим — переживём */ }
  }

  // Сверить сохранённый флаг с отпечатком ролика: другой отпечаток (или
  // старый формат «1» без отпечатка — флаг от прежнего ролика) = видео
  // сменили, флаг снимаем и показываем заставку.
  function reconcileIntro(v: string | undefined) {
    if (!v) return;
    setIntroVersion(v);
    try { localStorage.setItem(INTRO_VERSION_KEY, v); } catch { /* ок */ }
    const raw = readIntroOffRaw();
    if (!raw) return;
    let stored: string | null = null;
    try { stored = raw === "1" ? null : (JSON.parse(raw)?.v ?? null); } catch { stored = null; }
    if (stored !== v) {
      try { localStorage.removeItem(INTRO_OFF_KEY); } catch { /* ок */ }
      setIntroOffState(false);
      setShowIntro(true);
    }
  }

  // Автоплей со звуком: клик по пункту меню даёт user activation, но если
  // браузер всё же запретит — повторяем без звука; совсем не вышло — закрываем.
  useEffect(() => {
    if (!showIntro) return;
    const v = introRef.current;
    if (!v) return;
    v.volume = introVolumeRef.current;
    v.play().catch(() => {
      v.muted = true;
      v.play().catch(() => setShowIntro(false));
    });
    // introSrc в зависимостях: смена ?v= на лету (отпечаток приехал с /me,
    // пока ролик уже крутился) перезагружает <video> в паузе — без повторного
    // play() висел бы первый кадр (ревью 01.10)
  }, [showIntro, introSrc]);

  async function load() {
    try {
      const res = await compendiumApi.me();
      setData(res.data);
      setError("");
      reconcileIntro(res.data.intro_version);
    } catch {
      setError("Не удалось загрузить компендиум");
    }
  }

  async function loadArchive() {
    try {
      const res = await compendiumApi.seasons();
      setArchive(res.data);
      setArchiveError(false);
    } catch {
      setArchiveError(true);
    }
  }

  async function loadSeason() {
    try {
      const res = await compendiumApi.season();
      setSeasonRows(res.data.rows);
      setSeasonError(false);
    } catch {
      // Старые строки не трогаем — покажем их с пометкой «не обновилось».
      // Раньше неудачная загрузка выглядела как «никто не привязал Steam»
      // и пугала народ пустой таблицей.
      setSeasonError(true);
    }
  }

  useEffect(() => {
    load();
    loadSeason();
    // Живое обновление: карточка задания в чате = что-то засчитали
    const onMsg = (m: any) => {
      if (typeof m?.content === "string" && m.content.startsWith("/quest_card")) {
        load();
        loadSeason();
        // Карточка финала = архив пополнился (раз в месяц — лишний фетч не жмёт),
        // а приз сезона раскрыт
        if (m.content.includes("season_final")) { loadArchive(); setPrizeTick((t) => t + 1); }
        // Ставки рассудились — открытая вкладка СТАВКИ обновится сама
        if (m.content.includes("bet_result")) setBetsTick((t) => t + 1);
        // Развёрнутые полки трофеев в таблице сезона могли устареть
        setUserTrophies({});
      }
    };
    wsService.on("message", onMsg);
    // Тик раз в 30с: обновляем обратный отсчёт, а в полночь МСК (сутки
    // сменились) перезагружаем и сами ежедневки — иначе на открытом экране
    // висел бы вчерашний список под новым таймером.
    let lastDay = new Date(Date.now() + 3 * 3600_000).getUTCDate();
    const t = setInterval(() => {
      setResetLeft(msToDailyReset());
      const day = new Date(Date.now() + 3 * 3600_000).getUTCDate();
      if (day !== lastDay) {
        lastDay = day;
        load();
        loadSeason();
        setPrizeTick((t) => t + 1);
      }
    }, 30_000);
    return () => {
      wsService.off("message", onMsg);
      clearInterval(t);
    };
  }, []);

  async function toggleUser(uid: number) {
    // Раскрытых полок может быть НЕСКОЛЬКО — удобно сравнивать людей.
    if (expandedUsers.has(uid)) {
      setExpandedUsers((prev) => { const n = new Set(prev); n.delete(uid); return n; });
      return;
    }
    setExpandedUsers((prev) => new Set(prev).add(uid));
    if (!userTrophies[uid]) {
      try {
        const res = await compendiumApi.user(uid);
        setUserTrophies((prev) => ({ ...prev, [uid]: res.data.trophies }));
      } catch { /* ignore */ }
    }
  }

  const seasonTitle = useMemo(() => (data?.season ? seasonName(data.season) : ""), [data?.season]);

  return {
    data,
    setData,
    betsTick,
    setBetsTick,
    prizeTick,
    setPrizeTick,
    seasonRows,
    setSeasonRows,
    seasonError,
    setSeasonError,
    archive,
    setArchive,
    archiveError,
    setArchiveError,
    expandedUsers,
    setExpandedUsers,
    userTrophies,
    setUserTrophies,
    resetLeft,
    setResetLeft,
    error,
    setError,
    introOff,
    setIntroOffState,
    showIntro,
    setShowIntro,
    introVersion,
    setIntroVersion,
    introRef,
    introSrc,
    introVolume,
    setIntroVolumeState,
    introVolumeRef,
    setIntroVolume,
    introDone,
    setIntroOff,
    reconcileIntro,
    load,
    loadArchive,
    loadSeason,
    toggleUser,
    seasonTitle,
  };
}

export const BET_MARKETS: Array<{ key: string; name: string; sides: Array<[string, string]> }> = [
  { key: "match", name: "ИСХОД КАТКИ", sides: [["win", "победа"], ["lose", "поражение"]] },
  { key: "kills", name: "УБИЙСТВА", sides: [["over", "больше"], ["under", "меньше"]] },
  { key: "kda", name: "KDA", sides: [["over", "больше"], ["under", "меньше"]] },
  { key: "roshan", name: "РОШАНЫ", sides: [["over", "возьмут"], ["under", "не возьмут"]] },
  { key: "streak", name: "ВИНСТРИК", sides: [["win", "подряд"]] },
];

// Состояние и расчёты формы ставки (BetsTab классики и v2). Производные
// (линия, потолок, множитель) считаются только при загруженном обзоре.
export function useBetsLogic(refreshTick: number) {
  const [ov, setOv] = useState<BetsOverview | null>(null);
  const [loadErr, setLoadErr] = useState(false);
  const [targetId, setTargetId] = useState<number | 0>(0);
  const [market, setMarket] = useState("match");
  const [side, setSide] = useState("win");
  const [streakLen, setStreakLen] = useState(2);
  const [stake, setStake] = useState("20");
  const [busy, setBusy] = useState(false);
  const [placeErr, setPlaceErr] = useState("");
  const [placedOk, setPlacedOk] = useState("");

  useEffect(() => {
    let alive = true;
    compendiumApi.bets()
      .then((res) => { if (alive) { setOv(res.data); setLoadErr(false); } })
      .catch(() => { if (alive) setLoadErr(true); });
    return () => { alive = false; };
  }, [refreshTick]);

  const target = ov?.targets.find((t) => t.user_id === targetId) || null;
  const onSelf = target?.is_me ?? false;
  const marketDef = BET_MARKETS.find((m) => m.key === market)!;
  // Анти-руин: на себя — только «за успех»
  const sides = onSelf ? marketDef.sides.filter(([k]) => k === "win" || k === "over") : marketDef.sides;
  const effSide = sides.some(([k]) => k === side) ? side : sides[0][0];
  const cap = !ov ? 0 : market === "streak" ? (ov.streak_stake_max[String(streakLen)] ?? 10) : ov.stake_max;
  const mult = market === "streak" ? 2 ** streakLen : 2;
  const lineText = !target ? "" :
    market === "kills" ? `линия: ${target.kills_line} (его средняя)` :
    market === "kda" ? `линия: ${(target.kda_line / 10).toFixed(1)} (его средняя)` :
    market === "roshan" ? `линия: ${target.roshan_line} рошана своей стороны (нужен парс 📼)` :
    market === "streak" ? "победы строго подряд, любая катка" : "следующая рейтинговая катка";
  // Ва-банк: весь газ сезона мимо потолка, на стрик нельзя (у него свой потолок и ×2^K)
  const canAllIn = !!ov && market !== "streak" && ov.my_gas >= ov.stake_min;

  const place = async (allIn: boolean) => {
    if (!ov || !target || busy) return;
    if (allIn) {
      const who = target.is_me ? "себя" : target.username;
      const ok = window.confirm(`Поставить ВЕСЬ газ сезона (${ov.my_gas}⛽) на ${who}? Отмены нет, а в чат уйдёт объявление.`);
      if (!ok) return;
    }
    setBusy(true);
    setPlaceErr("");
    setPlacedOk("");
    try {
      const res = await compendiumApi.placeBet({
        target_id: target.user_id, market, side: effSide,
        ...(market === "streak" ? { line: streakLen } : {}),
        stake: allIn ? ov.my_gas : Math.round(Number(stake) || 0),
        ...(allIn ? { all_in: true } : {}),
      });
      setOv((prev) => prev ? { ...prev, my_gas: res.data.my_gas, open: [res.data.bet, ...prev.open] } : prev);
      setPlacedOk(`${allIn ? "Ва-банк принят!" : "Принято!"} ${res.data.bet.label} · ${res.data.bet.stake}⛽ (выплата ×${mult})`);
    } catch (e: any) {
      setPlaceErr(e.response?.data?.detail || "Не получилось поставить");
    } finally {
      setBusy(false);
    }
  };

  return {
    ov, setOv, loadErr, targetId, setTargetId, market, setMarket, side, setSide, streakLen, setStreakLen,
    stake, setStake, busy, placeErr, placedOk, setPlacedOk, target, onSelf, marketDef, sides, effSide, cap, mult, lineText, canAllIn, place,
  };
}
