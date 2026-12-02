import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  UserOut, compendiumApi, CompendiumMe, CompendiumCosmetics, CompendiumQuest, CompendiumSeasonRow, CompendiumTrophy,
  SeasonArchive, BetsOverview, BetOut, SeasonPrizeTeaser, SeasonPrize, SeasonPrizeIn,
} from "../services/api";
import { wsService } from "../services/ws";
import { useTheme } from "../services/theme";
import DotaRankBadge from "./DotaRankBadge";
import { frameClass, frameStyle, CompBadge, CompStar, glowStyle, titleOf } from "./cosmetics";
import HalloweenDecor from "./HalloweenDecor";
import NonutDecor from "./NonutDecor";
import XmasDecor, { XmasGarland, SnowCap } from "./XmasDecor";
import XmasTreeTab from "./XmasTree";
import { Emoji } from "./Emoji";
import { useDotaPlaying } from "../services/presence";
import Icon, { Gas } from "./Icon";
import type { IconName } from "./icons";
import { BingoTab } from "./BingoTab";
import { CARD_BACKS, CardBackFace } from "./CardBack";

const BASE_URL = import.meta.env.VITE_API_URL || "http://localhost:8000";
const BLOOD = "#ff6a5e";
const GOLD = "#ffd24a";
const MONTHS_RU = ["январь", "февраль", "март", "апрель", "май", "июнь", "июль", "август", "сентябрь", "октябрь", "ноябрь", "декабрь"];
// "2026-09" → "сентябрь 2026"
function seasonName(season: string): string {
  const [y, m] = season.split("-");
  return `${MONTHS_RU[Number(m) - 1] ?? m} ${y}`;
}
// Тизер: по умолчанию крутится при КАЖДОМ заходе в Гандолиум (по
// многочисленным просьбам трудящихся), по кругу — пока не нажали
// «Пропустить». Чек-бокс «отключить заставку» (на оверлее и в строке
// вкладок) убирает её насовсем — и так же возвращает. Файл раздаёт сервер;
// если его вдруг нет — оверлей молча закрывается.
const INTRO_URL = `${BASE_URL}/uploads/compendium/intro.mp4`;
// Значение: JSON {"v": "<intro_version>"} — флаг «отключить» привязан к
// ролику: заменили видео → отпечаток с сервера (/me.intro_version) другой →
// флаг слетает, заставка крутится ещё раз (просьба хозяина 30.09). Старый
// формат "1" (до 2.3.16) — флаг от ПРЕЖНЕГО ролика: 2.3.16 привёз новый,
// поэтому «1» тоже снимается и заставка играет раз, как у всех (ревью
// 01.10: молчаливая привязка «1» к новому ролику лишала бы её именно тех,
// ради кого хозяин менял видео).
const INTRO_OFF_KEY = "gandolium.introOff";
// Последний известный отпечаток ролика — им же бьём кэш: src ролика несёт
// ?v=<отпечаток>, новый файл на сервере = новый URL, старая копия из
// HTTP-кэша Electron не подсунется.
const INTRO_VERSION_KEY = "gandolium.introVersion";
// Громкость заставки, 0..1; по умолчанию 50% — ролик на всю после запуска
// приложения бил по ушам (хозяин, 02.10)
const INTRO_VOLUME_KEY = "gandolium.introVolume";
const INTRO_VOLUME_DEFAULT = 0.5;

function readIntroVersion(): string | null {
  try { return localStorage.getItem(INTRO_VERSION_KEY); } catch { return null; }
}

function readIntroVolume(): number {
  try {
    const raw = localStorage.getItem(INTRO_VOLUME_KEY);
    if (raw === null) return INTRO_VOLUME_DEFAULT;
    const v = Number(raw);
    return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : INTRO_VOLUME_DEFAULT;
  } catch { return INTRO_VOLUME_DEFAULT; }
}

function readIntroOffRaw(): string | null {
  try { return localStorage.getItem(INTRO_OFF_KEY); } catch { return null; }
}

function readIntroOff(): boolean {
  return !!readIntroOffRaw();
}

// До полуночи по МСК (UTC+3) — момент ротации ежедневок
function msToDailyReset(): number {
  const now = new Date();
  const mskNow = new Date(now.getTime() + 3 * 3600_000);
  const next = new Date(Date.UTC(mskNow.getUTCFullYear(), mskNow.getUTCMonth(), mskNow.getUTCDate() + 1));
  return next.getTime() - mskNow.getTime();
}

function fmtLeft(ms: number): string {
  const h = Math.floor(ms / 3600_000);
  const m = Math.floor((ms % 3600_000) / 60_000);
  return h > 0 ? `${h}ч ${m}м` : `${m}м`;
}

export default function CompendiumPage({ currentUser, onClose, onOpenProfile }: {
  currentUser: UserOut;
  onClose: () => void;
  onOpenProfile: () => void;
}) {
  const theme = useTheme();
  const isNeo = theme === "neo";
  const mono = { fontFamily: "var(--font-mono)" };
  const [data, setData] = useState<CompendiumMe | null>(null);
  const xmas = data?.theme === "xmas"; // декабрь: снежные шапки и гирлянды на секциях
  const [tab, setTab] = useState<"quests" | "season" | "bets" | "archive" | "trophies" | "bingo" | "cosmetics" | "tree">("quests");
  const [betsTick, setBetsTick] = useState(0);
  // Панель приза перечитывается по финальной карточке и в полночь МСК
  // (подсказки открываются 8/15/22-го — на открытом экране иначе не появятся)
  const [prizeTick, setPrizeTick] = useState(0);
  const dotaPlaying = useDotaPlaying();
  const [seasonRows, setSeasonRows] = useState<CompendiumSeasonRow[] | null>(null);
  const [seasonError, setSeasonError] = useState(false);
  const [archive, setArchive] = useState<SeasonArchive[] | null>(null);
  const [archiveError, setArchiveError] = useState(false);
  const [expandedUsers, setExpandedUsers] = useState<Set<number>>(new Set());
  const [userTrophies, setUserTrophies] = useState<Record<number, CompendiumTrophy[]>>({});
  const [resetLeft, setResetLeft] = useState(msToDailyReset());
  const [error, setError] = useState("");
  const [introOff, setIntroOffState] = useState(readIntroOff);
  const [showIntro, setShowIntro] = useState(() => !readIntroOff());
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

  const accentText = isNeo ? "var(--accent)" : "var(--text-header)";
  const seasonTitle = useMemo(() => (data?.season ? seasonName(data.season) : ""), [data?.season]);

  return (
    <div style={s.root}>
      {showIntro && (
        <div style={{ position: "fixed", inset: 0, background: "#000", zIndex: 400, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 16 }}>
          {/* Крутится по кругу — выход только по кнопке (по просьбе Гандолы) */}
          <video
            ref={introRef}
            src={introSrc}
            playsInline
            loop
            onError={() => setShowIntro(false)}
            style={{ maxWidth: "100%", maxHeight: "82vh", outline: "none" }}
          />
          <div style={{ display: "flex", alignItems: "center", gap: 18, flexWrap: "wrap", justifyContent: "center" }}>
            <button
              onClick={introDone}
              style={{ ...mono, background: "transparent", color: "var(--accent)", border: "1px solid var(--accent)", borderRadius: isNeo ? 0 : 6, padding: "8px 18px", fontSize: 13, fontWeight: 700, letterSpacing: "0.06em", cursor: "pointer" }}
            >
              ПРОПУСТИТЬ →
            </button>
            <label style={{ ...mono, display: "flex", alignItems: "center", gap: 7, color: "rgba(255,255,255,0.75)", fontSize: 12, cursor: "pointer", userSelect: "none" }}>
              <input
                type="checkbox"
                checked={introOff}
                onChange={(e) => setIntroOff(e.target.checked)}
                style={{ accentColor: "var(--accent)", width: 14, height: 14, cursor: "pointer" }}
              />
              больше не показывать
            </label>
            <label title="Громкость заставки" style={{ ...mono, display: "flex", alignItems: "center", gap: 7, color: "rgba(255,255,255,0.75)", fontSize: 12, userSelect: "none" }}>
              <Icon name="volume" size={14} />
              <input
                type="range" min={0} max={100} value={Math.round(introVolume * 100)}
                onChange={(e) => setIntroVolume(Number(e.target.value) / 100)}
                style={{ width: 110, accentColor: "var(--accent)", cursor: "pointer" }}
              />
              <span style={{ minWidth: 34 }}>{Math.round(introVolume * 100)}%</span>
            </label>
          </div>
        </div>
      )}
      <div style={{ ...s.header, position: "relative", ...(isNeo ? { borderBottomColor: "var(--accent)" } : {}) }}>
        {/* Октябрь: паутина по углам и паучок — тема приходит с сервера.
            Ноябрь («nonut»): счётчик воздержания — отдельной панелью ниже */}
        {data?.theme === "halloween" && <HalloweenDecor />}
        {/* Декабрь: гирлянда с лампочками по верхнему краю шапки */}
        {data?.theme === "xmas" && <XmasGarland />}
        <div style={{ display: "flex", alignItems: "baseline", gap: 10, position: "relative", zIndex: 2 }}>
          <span style={{ ...s.title, ...mono, color: "var(--accent)", letterSpacing: "0.1em" }}>
            {isNeo ? "// ГАНДОЛИУМ" : <><Gas size={16} style={{ marginRight: 6 }} />ГАНДОЛИУМ</>}
          </span>
          <span style={{ ...mono, color: "var(--text-muted)", fontSize: 12 }}>
            сезон · {seasonTitle}
            {data?.theme === "halloween" && <> · <Emoji e="🎃" /></>}
            {data?.theme === "nonut" && <> · недрочабрь <Emoji e="🍆" /></>}
            {data?.theme === "xmas" && <> · рождество <Emoji e="🎄" /></>}
          </span>
        </div>
        <button style={{ ...s.closeBtn, ...mono, position: "relative", zIndex: 2, ...(isNeo ? { color: "var(--accent)" } : {}) }} onClick={onClose}>✕</button>
      </div>

      <div style={s.content}>
        {error && <p style={{ ...mono, color: BLOOD }}>{error}</p>}

        {data && !data.linked && (
          <div style={{ ...s.panel(isNeo), textAlign: "center", padding: 32 }}>
            <div style={{ marginBottom: 8 }}><Gas size={40} /></div>
            <h3 style={{ ...mono, color: accentText, margin: "0 0 8px", letterSpacing: "0.05em" }}>
              Steam ещё не привязан
            </h3>
            <p style={{ color: "var(--text-secondary)", fontSize: 13.5, margin: "0 0 16px", lineHeight: 1.5 }}>
              Привяжи Steam в профиле — рейтинговые катки начнут засчитываться,<br />
              газ закапает, а чат увидит твои подвиги (и позор).
            </p>
            <button
              style={{ background: "var(--accent)", color: "var(--accent-text)", border: "none", borderRadius: isNeo ? 0 : 6, padding: "10px 20px", fontSize: 14, fontWeight: 700, cursor: "pointer", ...mono }}
              onClick={onOpenProfile}
            >
              {isNeo ? "[ОТКРЫТЬ ПРОФИЛЬ]" : "Открыть профиль"}
            </button>
          </div>
        )}

        {data && data.linked && (
          <>
            {/* Ноябрь: «Держишься N дней» + календарь срывов (вместо паутины октября) */}
            {data.theme === "nonut" && data.abstinence && (
              <NonutDecor stats={data.abstinence} isNeo={isNeo} mono={mono} panelStyle={s.panel(isNeo)} />
            )}
            {/* Декабрь: адвент-календарь со снегом (🎁 — катка, ⭐ — победа) */}
            {data.theme === "xmas" && data.advent && (
              <XmasDecor stats={data.advent} isNeo={isNeo} mono={mono} panelStyle={s.panel(isNeo)} />
            )}
            {/* --- шапка прогресса --- */}
            <div style={{ ...s.panel(isNeo), display: "flex", gap: 20, alignItems: "center", flexWrap: "wrap", position: "relative", overflow: "hidden" }}>
              {xmas && <SnowCap />}
              <div style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 90 }}>
                <span style={{ ...mono, fontSize: 11, color: "var(--text-muted)", letterSpacing: "0.08em" }}>УРОВЕНЬ</span>
                <span style={{ ...mono, fontSize: 30, fontWeight: 800, color: "var(--accent)", lineHeight: 1 }}>{data.level}</span>
              </div>
              <div style={{ flex: 1, minWidth: 200 }}>
                <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 5 }}>
                  <span style={{ ...mono, fontSize: 12, color: "var(--text-secondary)" }}><Gas /> {data.gas} газа</span>
                  <span style={{ ...mono, fontSize: 11, color: "var(--text-muted)" }}>
                    {data.level_cap && (data.level || 0) >= data.level_cap
                      ? `МАКС · ${data.level_cap}-й уровень`
                      : `${data.level_progress}/${data.level_target} до уровня ${(data.level || 0) + 1}`}
                  </span>
                </div>
                <div style={{ height: 8, background: "var(--bg-tertiary)", borderRadius: isNeo ? 0 : 4, overflow: "hidden", border: isNeo ? "1px solid var(--border)" : "none" }}>
                  <div style={{ height: "100%", width: `${Math.min(100, ((data.level_progress || 0) / (data.level_target || 100)) * 100)}%`, background: "var(--accent)" }} />
                </div>
              </div>
              <div style={{ display: "flex", gap: 16, alignItems: "center", flexWrap: "wrap" }}>
                <Stat mono={mono} label="КАТОК" value={String(data.matches ?? 0)} />
                <Stat mono={mono} label="ПОБЕД" value={String(data.wins ?? 0)} />
                <DotaRankBadge rankTier={data.rank_tier} leaderboardRank={data.leaderboard_rank} isNeo={isNeo} />
              </div>
            </div>

            {/* --- приз сезона: секретное --- */}
            <PrizePanel isNeo={isNeo} isAdmin={!!currentUser.is_admin} refreshTick={prizeTick} />

            {/* --- вкладки --- */}
            <div style={{ display: "flex", gap: 6, margin: "18px 0 14px", flexWrap: "wrap" }}>
              {/* «ЁЛКА» — в декабре (тема xmas) и в январе (сгоревшая + архив) */}
              {([["quests", "ЗАДАНИЯ"], ["season", "СЕЗОН"], ["bets", "СТАВКИ"], ["trophies", "ТРОФЕИ"], ["bingo", "БИНГО"], ["cosmetics", "КОСМЕТИКА"], ["archive", "АРХИВ"],
                ...((xmas || new Date().getMonth() === 0) ? [["tree", "ЁЛКА 🎄"]] : [])] as [typeof tab, string][]).map(([key, label]) => (
                <button
                  key={key}
                  onClick={() => {
                    setTab(key);
                    // Клик по вкладке заодно освежает данные — дешёвый способ
                    // восстановиться после неудачной загрузки
                    if (key === "season") loadSeason();
                    else if (key === "archive") loadArchive();
                    else if (key === "bets") setBetsTick((t) => t + 1);
                    else load();
                  }}
                  style={{
                    ...mono,
                    background: tab === key ? "var(--accent)" : "var(--bg-secondary)",
                    color: tab === key ? "var(--accent-text)" : "var(--text-secondary)",
                    border: isNeo ? `1px solid ${tab === key ? "var(--accent)" : "var(--border)"}` : "none",
                    borderRadius: isNeo ? 0 : 6,
                    padding: "8px 16px", fontSize: 12.5, fontWeight: 700, letterSpacing: "0.06em", cursor: "pointer",
                  }}
                >
                  {label}
                </button>
              ))}
              <label
                title="Заставка при входе в Гандолиум"
                style={{ ...mono, display: "flex", alignItems: "center", gap: 6, marginLeft: "auto", color: "var(--text-muted)", fontSize: 11.5, cursor: "pointer", userSelect: "none" }}
              >
                <input
                  type="checkbox"
                  checked={introOff}
                  onChange={(e) => setIntroOff(e.target.checked)}
                  style={{ accentColor: "var(--accent)", width: 13, height: 13, cursor: "pointer" }}
                />
                <Icon name="film" size={12} />отключить заставку
              </label>
            </div>

            {tab === "quests" && (
              <>
                <QuestGroup isNeo={isNeo} xmas={xmas} title="ЕЖЕДНЕВКИ" meta={`ротация через ${fmtLeft(resetLeft)}`} quests={data.daily || []} pool={data.daily_pool} />
                <QuestGroup isNeo={isNeo} xmas={xmas} title="ЕЖЕНЕДЕЛЬКИ" meta="сброс в понедельник" quests={data.weekly || []} pool={data.weekly_pool} />
                <QuestGroup isNeo={isNeo} xmas={xmas} title="МАРАФОНЫ СЕЗОНА" meta="висят весь месяц" quests={data.season_quests || []} />
                <QuestGroup isNeo={isNeo} xmas={xmas} title="КОМАНДНЫЕ" meta="катки с людьми из чата — газ всем" quests={data.team || []} accent />
                <QuestGroup isNeo={isNeo} xmas={xmas} title="АНТИ-АЧИВКИ" meta="выдаются сами, отказаться нельзя" quests={data.anti || []} blood />
                <p style={{ ...mono, color: "var(--text-muted)", fontSize: 11.5, marginTop: 16 }}>
                  📼 — нужен парс реплея (доезжает через пару минут после катки) ·
                  ещё есть 20 скрытых пасхалок — узнаешь, когда триггернёшь; открытые собираются во вкладке БИНГО 🔒
                </p>
              </>
            )}

            {tab === "season" && (
              <div style={s.panel(isNeo)}>
                {seasonError && (
                  <p style={{ ...mono, color: BLOOD, fontSize: 12, margin: "0 0 10px" }}>
                    <Icon name="warning" size={12} style={{ marginRight: 4 }} />Не удалось обновить таблицу — показываю что есть, тыкни вкладку ещё раз
                  </p>
                )}
                {!seasonRows && !seasonError && (
                  <p style={{ ...mono, color: "var(--text-muted)", fontSize: 13, margin: 0 }}>
                    Загружаю таблицу…
                  </p>
                )}
                {seasonRows && !seasonRows.length && (
                  <p style={{ ...mono, color: "var(--text-muted)", fontSize: 13, margin: 0 }}>
                    Пока никто не привязал Steam — таблица пустая
                  </p>
                )}
                {seasonRows?.map((r, i) => (
                  <React.Fragment key={r.user_id}>
                    <div
                      onClick={() => toggleUser(r.user_id)}
                      style={{
                        display: "flex", alignItems: "center", gap: 12, padding: "10px 12px", cursor: "pointer",
                        background: r.user_id === currentUser.id ? (isNeo ? "rgba(198,255,61,0.07)" : "var(--bg-active)") : "transparent",
                        borderRadius: isNeo ? 0 : 6,
                        borderBottom: "1px solid var(--border)",
                      }}
                    >
                      <span style={{ ...mono, width: 28, color: i === 0 ? GOLD : i <= 2 ? "var(--accent)" : "var(--text-muted)", fontWeight: 800, fontSize: 14 }}>
                        {i === 0 ? "🥇" : i === 1 ? "🥈" : i === 2 ? "🥉" : `${i + 1}`}
                      </span>
                      {r.avatar_url ? (
                        <img src={r.avatar_url.startsWith("http") ? r.avatar_url : `${BASE_URL}${r.avatar_url}`} className={frameClass({ comp_frame: r.comp_frame })} style={{ width: 28, height: 28, borderRadius: isNeo ? 0 : "50%", objectFit: "cover", ...frameStyle({ comp_frame: r.comp_frame }) }} alt="" />
                      ) : (
                        <div className={frameClass({ comp_frame: r.comp_frame })} style={{ width: 28, height: 28, borderRadius: isNeo ? 0 : "50%", background: "var(--bg-tertiary)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 13, color: "var(--text-muted)", ...frameStyle({ comp_frame: r.comp_frame }) }}>
                          {r.username[0]?.toUpperCase()}
                        </div>
                      )}
                      <span style={{ ...mono, flex: 1, fontWeight: 700, fontSize: 13.5, color: r.comp_color || "var(--text-primary)", ...glowStyle(r), overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {r.username}<CompBadge user={r} size={11} /><CompStar user={r} />{r.user_id === currentUser.id ? " (ты)" : ""}
                        {dotaPlaying.has(r.user_id) && <span title="Сейчас в Доте" style={{ marginLeft: 5, color: "var(--accent)" }}><Icon name="pad" size={12} /></span>}
                        {titleOf(r) && <span style={{ color: GOLD, fontWeight: 500, fontSize: 11, marginLeft: 6 }}>«{titleOf(r)}»</span>}
                      </span>
                      <DotaRankBadge rankTier={r.rank_tier} leaderboardRank={r.leaderboard_rank} isNeo={isNeo} size="sm" />
                      <span title="Заданий закрыто" style={{ ...mono, fontSize: 11.5, color: "var(--text-muted)" }}>✓{r.quests_done}</span>
                      {r.anti_count > 0 && (
                        <span title="Анти-ачивки" style={{ ...mono, fontSize: 11.5, color: BLOOD }}>💀{r.anti_count}</span>
                      )}
                      <span style={{ ...mono, fontSize: 11.5, color: "var(--text-muted)" }}>ур. {r.level}</span>
                      <span style={{ ...mono, fontWeight: 800, fontSize: 13.5, color: "var(--accent)", minWidth: 70, textAlign: "right" }}>
                        {r.gas} <Gas />
                      </span>
                    </div>
                    {expandedUsers.has(r.user_id) && (
                      <div style={{ padding: "8px 12px 14px 52px", borderBottom: "1px solid var(--border)" }}>
                        {!userTrophies[r.user_id]?.length ? (
                          <span style={{ ...mono, fontSize: 12, color: "var(--text-muted)" }}>Полка пока пустая</span>
                        ) : (
                          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                            {userTrophies[r.user_id].map((t, j) => (
                              <TrophyChip key={j} t={t} isNeo={isNeo} />
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </React.Fragment>
                ))}
                <p style={{ ...mono, color: "var(--text-muted)", fontSize: 11.5, margin: "12px 12px 4px" }}>
                  Финал — в ночь на 1-е число: карточка-подиум в чат, топ-3 получают рамки
                  🥇🥈🥉 навсегда, чемпион — титул месяца (+чат покупает шаурму 😉)
                </p>
              </div>
            )}

            {tab === "bets" && (
              <BetsTab isNeo={isNeo} refreshTick={betsTick} currentUserId={currentUser.id} />
            )}

            {tab === "archive" && (
              <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                {archiveError && (
                  <p style={{ ...mono, color: BLOOD, fontSize: 12, margin: 0 }}>
                    <Icon name="warning" size={12} style={{ marginRight: 4 }} />Не удалось загрузить архив — тыкни вкладку ещё раз
                  </p>
                )}
                {!archive && !archiveError && (
                  <p style={{ ...mono, color: "var(--text-muted)", fontSize: 13, margin: 0 }}>Загружаю архив…</p>
                )}
                {archive && !archive.length && !archiveError && (
                  <p style={{ ...mono, color: "var(--text-muted)", fontSize: 13, margin: 0 }}>
                    Архив пуст — первый сезон ещё не закрыт. Финал случается сам в ночь на 1-е число 🏁
                  </p>
                )}
                {archive?.map((arc) => (
                  <div key={arc.season} style={s.panel(isNeo)}>
                    <div style={{ ...mono, fontWeight: 800, fontSize: 12.5, letterSpacing: "0.08em", color: "var(--accent)", padding: "10px 12px", borderBottom: "1px solid var(--border)" }}>
                      // СЕЗОН {arc.season_name.toUpperCase()} · {arc.season.slice(0, 4)}
                    </div>
                    {arc.rows.map((r) => (
                      <div
                        key={r.user_id}
                        style={{
                          display: "flex", alignItems: "center", gap: 12, padding: "8px 12px",
                          background: r.user_id === currentUser.id ? (isNeo ? "rgba(198,255,61,0.07)" : "var(--bg-active)") : "transparent",
                          borderBottom: "1px solid var(--border)",
                        }}
                      >
                        <span style={{ ...mono, width: 28, color: r.place === 1 ? GOLD : r.place === 2 ? "#c0c6cf" : r.place === 3 ? "#cd7f32" : "var(--text-muted)", fontWeight: 800, fontSize: 14 }}>
                          {r.place === 1 ? "🥇" : r.place === 2 ? "🥈" : r.place === 3 ? "🥉" : `${r.place}`}
                        </span>
                        <span style={{ ...mono, flex: 1, fontWeight: 700, fontSize: 13, color: "var(--text-primary)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {r.username}{r.user_id === currentUser.id ? " (ты)" : ""}
                          {r.place === 1 && (
                            <span style={{ color: GOLD, fontWeight: 500, fontSize: 11, marginLeft: 6 }}>«Чемпион {arc.season_name}»</span>
                          )}
                        </span>
                        <span title="Заданий закрыто" style={{ ...mono, fontSize: 11.5, color: "var(--text-muted)" }}>✓{r.quests_done}</span>
                        {r.anti_count > 0 && (
                          <span title="Анти-ачивки" style={{ ...mono, fontSize: 11.5, color: BLOOD }}>💀{r.anti_count}</span>
                        )}
                        <span style={{ ...mono, fontSize: 11.5, color: "var(--text-muted)" }}>ур. {r.level}</span>
                        <span style={{ ...mono, fontWeight: 800, fontSize: 13, color: "var(--accent)", minWidth: 64, textAlign: "right" }}>
                          {r.gas} <Gas />
                        </span>
                      </div>
                    ))}
                  </div>
                ))}
                {archive && archive.length > 0 && (
                  <p style={{ ...mono, color: "var(--text-muted)", fontSize: 11.5, margin: 0 }}>
                    Ники — на момент закрытия сезона. Рамки подиума — во вкладке КОСМЕТИКА.
                  </p>
                )}
              </div>
            )}

            {tab === "cosmetics" && data.cosmetics && (
              <CosmeticsTab
                isNeo={isNeo}
                cos={data.cosmetics}
                onSaved={(c) => setData((prev) => (prev ? { ...prev, cosmetics: c } : prev))}
              />
            )}

            {tab === "bingo" && <BingoTab isNeo={isNeo} cells={data.bingo} />}
            {tab === "tree" && <XmasTreeTab isNeo={isNeo} mono={mono} panelStyle={s.panel(isNeo)} myId={currentUser.id} />}

            {tab === "trophies" && (
              <div style={s.panel(isNeo)}>
                {!data.trophies?.length ? (
                  <p style={{ ...mono, color: "var(--text-muted)", fontSize: 13, margin: 0 }}>
                    Пока пусто. Иди катай — газ сам себя не заработает <Gas />
                  </p>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    {data.trophies.map((t, i) => {
                      // Тайные — золотые целиком (фон, рамка, текст), а не
                      // только полоска слева: хозяин хотел, чтобы они
                      // бросались в глаза среди обычных.
                      const secret = t.cat === "secret";
                      const bad = t.cat === "anti";
                      const hue = bad ? BLOOD : secret ? GOLD : "var(--accent)";
                      return (
                      <div key={i} style={{
                        display: "flex", alignItems: "center", gap: 10, padding: "8px 10px",
                        background: secret ? "rgba(255,210,74,0.10)" : "var(--bg-tertiary)",
                        borderRadius: isNeo ? 0 : 6,
                        border: secret ? `1px solid ${GOLD}` : "1px solid transparent",
                        borderLeft: `3px solid ${hue}`,
                        boxShadow: secret ? "0 0 12px rgba(255,210,74,0.18)" : undefined,
                      }}>
                        <span style={{ fontSize: 16, display: "inline-flex", color: secret ? GOLD : "var(--accent)" }}>
                          {bad ? "💀" : secret ? <Icon name="unlock" size={17} /> : t.cat === "team" ? "🤝" : <Gas size={16} />}
                        </span>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ ...mono, fontWeight: 700, fontSize: 13, color: bad ? BLOOD : secret ? GOLD : "var(--text-primary)" }}>
                            {t.name}
                            {secret && <span style={{ color: GOLD, marginLeft: 8, fontSize: 10, letterSpacing: "0.1em", opacity: 0.85 }}>ТАЙНОЕ</span>}
                            {t.title && <span style={{ color: GOLD, marginLeft: 8, fontSize: 11.5 }}>титул «{t.title}»</span>}
                          </div>
                          <div style={{ ...mono, fontSize: 11, color: "var(--text-muted)" }}>
                            {new Date(t.completed_at).toLocaleString("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                          </div>
                        </div>
                        <span style={{ ...mono, fontWeight: 800, fontSize: 13, color: bad ? BLOOD : secret ? GOLD : "var(--accent)" }}>
                          +{t.gas} <Gas />
                        </span>
                      </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

const BET_MARKETS: Array<{ key: string; name: string; sides: Array<[string, string]> }> = [
  { key: "match", name: "ИСХОД КАТКИ", sides: [["win", "победа"], ["lose", "поражение"]] },
  { key: "kills", name: "УБИЙСТВА", sides: [["over", "больше"], ["under", "меньше"]] },
  { key: "kda", name: "KDA", sides: [["over", "больше"], ["under", "меньше"]] },
  { key: "roshan", name: "РОШАНЫ", sides: [["over", "возьмут"], ["under", "не возьмут"]] },
  { key: "streak", name: "ВИНСТРИК", sides: [["win", "подряд"]] },
];

function betOutcomeText(b: BetOut): { text: React.ReactNode; color: string } {
  if (b.status === "won") return { text: <>✅ +{b.payout - b.stake}<Gas size={11} /></>, color: "#57f287" };
  if (b.status === "lost") return { text: <>❌ -{b.stake}<Gas size={11} /></>, color: BLOOD };
  if (b.status === "refunded") return { text: <><Icon name="reply" size={11} style={{ marginRight: 3 }} />возврат {b.stake}<Gas size={11} /></>, color: "var(--text-muted)" };
  return { text: "…", color: "var(--text-muted)" };
}

function BetsTab({ isNeo, refreshTick, currentUserId }: {
  isNeo: boolean;
  refreshTick: number;
  currentUserId: number;
}) {
  const mono = { fontFamily: "var(--font-mono)" };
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

  if (loadErr) {
    return <p style={{ ...mono, color: BLOOD, fontSize: 12 }}><Icon name="warning" size={12} style={{ marginRight: 4 }} />Не удалось загрузить ставки — тыкни вкладку ещё раз</p>;
  }
  if (!ov) {
    return <p style={{ ...mono, color: "var(--text-muted)", fontSize: 13 }}>Загружаю ставки…</p>;
  }

  const target = ov.targets.find((t) => t.user_id === targetId) || null;
  const onSelf = target?.is_me ?? false;
  const marketDef = BET_MARKETS.find((m) => m.key === market)!;
  // Анти-руин: на себя — только «за успех»
  const sides = onSelf ? marketDef.sides.filter(([k]) => k === "win" || k === "over") : marketDef.sides;
  const effSide = sides.some(([k]) => k === side) ? side : sides[0][0];
  const cap = market === "streak" ? (ov.streak_stake_max[String(streakLen)] ?? 10) : ov.stake_max;
  const mult = market === "streak" ? 2 ** streakLen : 2;
  const lineText = !target ? "" :
    market === "kills" ? `линия: ${target.kills_line} (его средняя)` :
    market === "kda" ? `линия: ${(target.kda_line / 10).toFixed(1)} (его средняя)` :
    market === "roshan" ? `линия: ${target.roshan_line} рошана своей стороны (нужен парс 📼)` :
    market === "streak" ? "победы строго подряд, любая катка" : "следующая рейтинговая катка";

  const chip = (active: boolean): React.CSSProperties => ({
    ...mono,
    background: active ? "var(--accent)" : "var(--bg-tertiary)",
    color: active ? "var(--accent-text)" : "var(--text-primary)",
    border: `1px solid ${active ? "var(--accent)" : "var(--border)"}`,
    borderRadius: isNeo ? 0 : 6,
    padding: "6px 12px", fontSize: 12, fontWeight: 700, cursor: "pointer",
  });

  const place = async (allIn: boolean) => {
    if (!target || busy) return;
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
  // Ва-банк: весь газ сезона мимо потолка, на стрик нельзя (у него свой потолок и ×2^K)
  const canAllIn = market !== "streak" && ov.my_gas >= ov.stake_min;

  const betLine = (b: BetOut, showOutcome: boolean) => (
    <div key={b.id} style={{ display: "flex", gap: 10, alignItems: "baseline", padding: "7px 12px", borderBottom: "1px solid var(--border)" }}>
      <span style={{ ...mono, fontSize: 12.5, fontWeight: 700, color: b.bettor_id === currentUserId ? "var(--accent)" : "var(--text-primary)", whiteSpace: "nowrap" }}>
        {b.bettor_id === currentUserId ? "ты" : b.bettor}
      </span>
      <span style={{ ...mono, fontSize: 12, color: "var(--text-muted)", flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
        → {b.target_id === b.bettor_id ? "себя" : b.target}: {b.label}
        {b.market === "streak" && b.status === "open" ? ` · серия ${b.progress}/${b.line}` : ""}
        {b.pending_parse ? " · 📼 ждёт парс" : ""}
      </span>
      {showOutcome ? (
        <span style={{ ...mono, fontSize: 12, fontWeight: 800, color: betOutcomeText(b).color, whiteSpace: "nowrap" }}>
          {betOutcomeText(b).text}
        </span>
      ) : (
        <span style={{ ...mono, fontSize: 12, fontWeight: 800, color: "var(--accent)", whiteSpace: "nowrap" }}>{b.stake}<Gas size={11} /></span>
      )}
    </div>
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={s.panel(isNeo)}>
        <div style={{ padding: "10px 12px", display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8, borderBottom: "1px solid var(--border)" }}>
          <span style={{ ...mono, fontWeight: 800, fontSize: 12.5, letterSpacing: "0.08em", color: "var(--accent)" }}>// НОВАЯ СТАВКА</span>
          <span style={{ ...mono, fontSize: 12, color: "var(--text-muted)" }}>твой газ: <b style={{ color: "var(--accent)" }}>{ov.my_gas} <Gas size={11} /></b></span>
        </div>
        {!ov.linked ? (
          <p style={{ ...mono, fontSize: 12.5, color: "var(--text-muted)", padding: "12px" }}>
            Ставки — только для привязанных к Dota (Профиль → DOTA 2). Смотреть чужие можно и так 👇
          </p>
        ) : (
          <div style={{ padding: 12, display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
              <span style={{ ...mono, fontSize: 11.5, color: "var(--text-muted)", minWidth: 60 }}>на кого</span>
              {ov.targets.map((t) => (
                <button key={t.user_id} style={chip(targetId === t.user_id)} onClick={() => { setTargetId(t.user_id); setPlacedOk(""); }}>
                  {t.is_me ? "на себя 💪" : t.username}
                </button>
              ))}
            </div>
            {target && (
              <>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                  <span style={{ ...mono, fontSize: 11.5, color: "var(--text-muted)", minWidth: 60 }}>рынок</span>
                  {BET_MARKETS.map((m) => (
                    <button key={m.key} style={chip(market === m.key)} onClick={() => { setMarket(m.key); setPlacedOk(""); }}>
                      {m.name}
                    </button>
                  ))}
                </div>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                  <span style={{ ...mono, fontSize: 11.5, color: "var(--text-muted)", minWidth: 60 }}>
                    {market === "streak" ? "серия" : "ставлю на"}
                  </span>
                  {market === "streak" ? (
                    [2, 3, 5].map((k) => (
                      <button key={k} style={chip(streakLen === k)} onClick={() => setStreakLen(k)}>
                        {k} побед ×{2 ** k}
                      </button>
                    ))
                  ) : (
                    sides.map(([k, label]) => (
                      <button key={k} style={chip(effSide === k)} onClick={() => setSide(k)}>{label}</button>
                    ))
                  )}
                  <span style={{ ...mono, fontSize: 11, color: "var(--text-muted)" }}>{lineText}</span>
                </div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                  <span style={{ ...mono, fontSize: 11.5, color: "var(--text-muted)", minWidth: 60 }}>газ</span>
                  <input
                    type="number" min={ov.stake_min} max={cap} value={stake}
                    onChange={(e) => setStake(e.target.value)}
                    style={{ ...mono, width: 80, padding: "6px 8px", background: "var(--bg-tertiary)", color: "var(--text-primary)", border: "1px solid var(--border)", borderRadius: isNeo ? 0 : 6, fontSize: 13 }}
                  />
                  <span style={{ ...mono, fontSize: 11, color: "var(--text-muted)" }}>от {ov.stake_min} до {cap}<Gas size={10} /> · выплата ×{mult}</span>
                  <button
                    onClick={() => place(false)}
                    disabled={busy}
                    style={{ ...mono, background: "var(--accent)", color: "var(--accent-text)", border: "none", borderRadius: isNeo ? 0 : 6, padding: "8px 18px", fontSize: 12.5, fontWeight: 800, cursor: "pointer", opacity: busy ? 0.6 : 1 }}
                  >
                    ПОСТАВИТЬ
                  </button>
                  {market !== "streak" && (
                    <button
                      onClick={() => place(true)}
                      disabled={busy || !canAllIn}
                      title="Весь газ сезона одной ставкой: потолок не действует, в компендиум-чаты уйдёт объявление"
                      style={{ ...mono, background: "transparent", color: BLOOD, border: `1px solid ${BLOOD}`, borderRadius: isNeo ? 0 : 6, padding: "7px 14px", fontSize: 12.5, fontWeight: 800, cursor: "pointer", opacity: busy || !canAllIn ? 0.5 : 1, display: "inline-flex", alignItems: "center", gap: 4 }}
                    >
                      ВА-БАНК · {ov.my_gas}<Gas size={11} />
                    </button>
                  )}
                </div>
                {onSelf && (
                  <p style={{ ...mono, fontSize: 11, color: "var(--text-muted)", margin: 0 }}>
                    На себя — только «за успех»: селф-челлендж. Руин не оплачивается 🙂
                  </p>
                )}
                {placeErr && <p style={{ ...mono, color: BLOOD, fontSize: 12, margin: 0 }}>{placeErr}</p>}
                {placedOk && <p style={{ ...mono, color: "#57f287", fontSize: 12, margin: 0 }}>{placedOk}</p>}
              </>
            )}
            <p style={{ ...mono, fontSize: 10.5, color: "var(--text-muted)", margin: 0 }}>
              Газ списывается сразу. Рассудит поллер по следующей рейтинговой катке; если ты сам
              оказался в катке цели — ставка аннулируется (анти-руин). Нет катки за 24ч (стрик — 7 дней) — газ вернётся.
            </p>
          </div>
        )}
      </div>

      <div style={s.panel(isNeo)}>
        <div style={{ ...mono, fontWeight: 800, fontSize: 12.5, letterSpacing: "0.08em", color: "var(--accent)", padding: "10px 12px", borderBottom: "1px solid var(--border)" }}>
          // ОТКРЫТЫЕ СТАВКИ · {ov.open.length}
        </div>
        {!ov.open.length ? (
          <p style={{ ...mono, fontSize: 12.5, color: "var(--text-muted)", padding: 12, margin: 0 }}>Пока тихо — стол ждёт смелых <Gas size={12} /></p>
        ) : ov.open.map((b) => betLine(b, false))}
      </div>

      <div style={s.panel(isNeo)}>
        <div style={{ ...mono, fontWeight: 800, fontSize: 12.5, letterSpacing: "0.08em", color: "var(--accent)", padding: "10px 12px", borderBottom: "1px solid var(--border)" }}>
          // МОИ ПОСЛЕДНИЕ
        </div>
        {!ov.my_recent.length ? (
          <p style={{ ...mono, fontSize: 12.5, color: "var(--text-muted)", padding: 12, margin: 0 }}>История пуста — сделай первую ставку</p>
        ) : ov.my_recent.map((b) => betLine(b, true))}
      </div>
    </div>
  );
}

// Строка косметики. НА УРОВНЕ МОДУЛЯ: объявленная внутри CosmeticsTab она
// была новым типом компонента на каждый рендер — каждая буква в поле
// «Свой титул» (setState) перемонтировала строку вместе с <input>, фокус
// слетал, титул набирался по одной букве (жалоба друзей хозяина, 02.12).
// trophy: разблокировка не уровнем, а местом в финале сезона — строка
// видна всегда, замки́ на самих кнопках.
function Row({ lvl, need, name, desc, children, trophy }: {
  lvl: number; need: number; name: React.ReactNode; desc: string; children?: React.ReactNode; trophy?: boolean;
}) {
  const mono = { fontFamily: "var(--font-mono)" };
  const locked = !trophy && lvl < need;
  return (
    <div style={{ display: "flex", gap: 14, padding: "13px 14px", borderBottom: "1px solid var(--border)", alignItems: "flex-start", opacity: locked ? 0.75 : 1 }}>
      <span style={{ ...mono, fontSize: 11, fontWeight: 800, minWidth: 44, color: locked ? "var(--text-muted)" : "var(--accent)", paddingTop: 3 }}>
        {trophy ? "🏆" : locked ? <><Icon name="lock" size={11} style={{ marginRight: 3 }} />{need}</> : `ур.${need}`}
      </span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ ...mono, fontWeight: 700, fontSize: 13, color: "var(--text-primary)" }}>{name}</div>
        <div style={{ fontSize: 12, color: "var(--text-muted)", margin: "2px 0 8px" }}>
          {locked ? `Откроется на уровне ${need} · ${desc}` : desc}
        </div>
        {!locked && children}
      </div>
    </div>
  );
}

function CosmeticsTab({ isNeo, cos, onSaved }: {
  isNeo: boolean;
  cos: CompendiumCosmetics;
  onSaved: (c: CompendiumCosmetics) => void;
}) {
  const mono = { fontFamily: "var(--font-mono)" };
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [customTitle, setCustomTitle] = useState(cos.extra?.custom_title ?? "");
  const lvl = cos.max_level;
  const U = cos.unlocks;
  const ex = cos.extra ?? {};
  const allColors = [...cos.palette, ...(cos.palette2 ?? [])];

  async function save(patch: { badge?: boolean; title?: string; color?: string; frame?: string; extra?: Record<string, unknown> }) {
    if (busy) return;
    setBusy(true);
    setErr("");
    try {
      const res = await compendiumApi.updateCosmetics(patch);
      onSaved(res.data);
    } catch (e: any) {
      setErr(e.response?.data?.detail || "Не получилось сохранить");
    } finally {
      setBusy(false);
    }
  }

  const chip = (active: boolean, locked: boolean): React.CSSProperties => ({
    ...mono,
    background: active ? "var(--accent)" : "var(--bg-tertiary)",
    color: active ? "var(--accent-text)" : locked ? "var(--text-muted)" : "var(--text-primary)",
    border: `1px solid ${active ? "var(--accent)" : "var(--border)"}`,
    borderRadius: isNeo ? 0 : 6,
    padding: "6px 12px", fontSize: 12, fontWeight: 700,
    cursor: locked ? "not-allowed" : "pointer",
    opacity: locked ? 0.55 : 1,
  });

  return (
    <div style={{ border: "1px solid var(--border)", borderRadius: isNeo ? 0 : 8, overflow: "hidden" }}>
      <div style={{ padding: "10px 14px", background: "var(--bg-secondary)", borderBottom: "1px solid var(--border)", display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
        <span style={{ ...mono, fontWeight: 800, fontSize: 12.5, letterSpacing: "0.08em", color: "var(--accent)" }}>// КОСМЕТИКА</span>
        <span style={{ ...mono, fontSize: 11, color: "var(--text-muted)" }}>
          открыто уровнем {lvl} · уровень — по лучшему сезону, проигранные ставки могут его опустить 🎲
        </span>
      </div>

      <Row lvl={lvl} need={U.badge ?? 2} name={<>Значок <Gas size={12} /> у ника</>} desc="Виден в чате, списке участников и профиле">
        <div style={{ display: "flex", gap: 6 }}>
          <button style={chip(cos.badge, false)} onClick={() => save({ badge: !cos.badge })} disabled={busy}>
            {cos.badge ? (isNeo ? "[ВКЛ]" : "Вкл") : (isNeo ? "[ВЫКЛ]" : "Выкл")}
          </button>
        </div>
      </Row>

      {/* trophy: чемпион сезона носит свой титул с любого уровня (сервер пускает) */}
      <Row lvl={lvl} need={U.title ?? 4} trophy={lvl < (U.title ?? 4) && !!cos.podium_frames?.gold} name="Титул под ником" desc="Из заработанных — прожарочные тоже считаются">
        {cos.earned_titles.length === 0 ? (
          <span style={{ ...mono, fontSize: 12, color: "var(--text-muted)", fontStyle: "italic" }}>
            Пока ни одного титула — закрывай громкие задания
          </span>
        ) : (
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <button style={chip(!cos.title, false)} onClick={() => save({ title: "" })} disabled={busy}>без титула</button>
            {/* ниже 4 уровня носибельны только чемпионские — остальные не дразним */}
            {cos.earned_titles.filter((t) => lvl >= (U.title ?? 4) || t.startsWith("Чемпион ")).map((t) => (
              <button key={t} style={chip(cos.title === t, false)} onClick={() => save({ title: t })} disabled={busy}>
                «{t}»
              </button>
            ))}
          </div>
        )}
      </Row>

      <Row lvl={lvl} need={U.color ?? 6} name="Цвет ника" desc="Палитра Гандолы — виден всем в чате">
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
          <button style={chip(!cos.color, false)} onClick={() => save({ color: "" })} disabled={busy}>обычный</button>
          {cos.palette.map((c) => (
            <button
              key={c}
              title={c}
              onClick={() => save({ color: c })}
              disabled={busy}
              style={{
                width: 26, height: 26, background: c, cursor: "pointer",
                border: cos.color === c ? "2.5px solid var(--text-primary)" : "2px solid transparent",
                borderRadius: isNeo ? 0 : "50%",
              }}
            />
          ))}
        </div>
        {/* Вторая палитра (ур.14) — тыква, кровь, яд, лёд, кость */}
        {(cos.palette2?.length ?? 0) > 0 && (
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", marginTop: 8 }}>
            <span style={{ ...mono, fontSize: 11, color: lvl < (U.palette2 ?? 14) ? "var(--text-muted)" : "var(--accent)" }}>
              {lvl < (U.palette2 ?? 14) ? <><Icon name="lock" size={10} style={{ marginRight: 3 }} />{U.palette2 ?? 14} · вторая палитра</> : "вторая палитра"}
            </span>
            {cos.palette2!.map((c) => (
              <button
                key={c}
                title={lvl < (U.palette2 ?? 14) ? `Откроется на уровне ${U.palette2 ?? 14}` : c}
                onClick={() => lvl >= (U.palette2 ?? 14) && save({ color: c })}
                disabled={busy || lvl < (U.palette2 ?? 14)}
                style={{
                  width: 26, height: 26, background: c, cursor: lvl < (U.palette2 ?? 14) ? "not-allowed" : "pointer",
                  opacity: lvl < (U.palette2 ?? 14) ? 0.35 : 1,
                  border: cos.color === c ? "2.5px solid var(--text-primary)" : "2px solid transparent",
                  borderRadius: isNeo ? 0 : "50%",
                }}
              />
            ))}
          </div>
        )}
      </Row>

      <Row lvl={lvl} need={U.frame_lime ?? 8} name="Рамка аватарки" desc="Лаймовая — «ветеран сезона», переливающаяся — 12-й, легендарная — 25-й">
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          <button style={chip(!cos.frame, false)} onClick={() => save({ frame: "" })} disabled={busy}>без рамки</button>
          <button style={chip(cos.frame === "lime", false)} onClick={() => save({ frame: "lime" })} disabled={busy}>лаймовая</button>
          <button
            style={chip(cos.frame === "animated", lvl < (U.frame_animated ?? 12))}
            onClick={() => lvl >= (U.frame_animated ?? 12) && save({ frame: "animated" })}
            disabled={busy || lvl < (U.frame_animated ?? 12)}
            title={lvl < (U.frame_animated ?? 12) ? `Откроется на уровне ${U.frame_animated ?? 12}` : ""}
          >
            переливающаяся{lvl < (U.frame_animated ?? 12) ? <> <Icon name="lock" size={10} />{U.frame_animated ?? 12}</> : ""}
          </button>
          <button
            style={chip(cos.frame === "legend", lvl < (U.frame_legend ?? 25))}
            onClick={() => lvl >= (U.frame_legend ?? 25) && save({ frame: "legend" })}
            disabled={busy || lvl < (U.frame_legend ?? 25)}
            title={lvl < (U.frame_legend ?? 25) ? `Откроется на уровне ${U.frame_legend ?? 25}` : "Золото и фиолет, пульсирует"}
          >
            легендарная{lvl < (U.frame_legend ?? 25) ? <> <Icon name="lock" size={10} />{U.frame_legend ?? 25}</> : ""}
          </button>
        </div>
      </Row>

      <Row lvl={lvl} trophy need={0} name="Рамки подиума" desc="За место в финале сезона — остаются навсегда">
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {/* Снять подиумную рамку можно и до 8 уровня — «без рамки» из
              строки выше в этом случае спрятана замком */}
          {(cos.podium_frames?.gold || cos.podium_frames?.silver || cos.podium_frames?.bronze) && (
            <button style={chip(!cos.frame, false)} onClick={() => save({ frame: "" })} disabled={busy}>без рамки</button>
          )}
          {(["gold", "silver", "bronze"] as const).map((f) => {
            const pf = cos.podium_frames || { gold: false, silver: false, bronze: false };
            const has = pf[f];
            const place = f === "gold" ? 1 : f === "silver" ? 2 : 3;
            const label = f === "gold" ? "🥇 золотая" : f === "silver" ? "🥈 серебряная" : "🥉 бронзовая";
            return (
              <button
                key={f}
                style={chip(cos.frame === f, !has)}
                disabled={busy || !has}
                onClick={() => has && save({ frame: f })}
                title={has ? "" : `За ${place}-е место в финале любого сезона`}
              >
                {label}{!has && <Icon name="lock" size={10} style={{ marginLeft: 4 }} />}
              </button>
            );
          })}
        </div>
      </Row>

      <Row lvl={lvl} need={U.dota_gold ?? 10} name="Золотой /dota" desc="Твой зов «Газуем в дотан» — с короной и золотой рамкой. Включается сам.">
        <span style={{ ...mono, fontSize: 12, color: GOLD }}>👑 активен — просто напиши /dota</span>
      </Row>

      {/* --- Октябрь 2026: уровни 13–30 --- */}
      <Row lvl={lvl} need={U.badge_emoji ?? 13} name="Свой значок у ника" desc="Вместо ⛽ — из набора; виден в чате, списке и таблице сезона">
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
          <button style={chip(!ex.badge_emoji, false)} onClick={() => save({ extra: { badge_emoji: "" } })} disabled={busy}>
            {cos.badge ? <>обычный <Gas size={11} /></> : "без значка"}
          </button>
          {(cos.badge_emojis ?? []).map((e) => (
            <button
              key={e}
              style={{ ...chip(ex.badge_emoji === e, false), padding: "4px 8px", fontSize: 15 }}
              onClick={() => save({ extra: { badge_emoji: e } })}
              disabled={busy}
            >
              <Emoji e={e} />
            </button>
          ))}
        </div>
      </Row>

      <Row lvl={lvl} need={U.card_back ?? 16} name="Рубашка карт в покере" desc="Соперники видят твои закрытые карты с ней — за столом на компе и в телефоне">
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <button style={chip(!ex.card_back, false)} onClick={() => save({ extra: { card_back: "" } })} disabled={busy}>обычная</button>
          {(cos.card_backs ?? []).map((b) => (
            <button
              key={b}
              title={CARD_BACKS[b]?.label ?? b}
              disabled={busy}
              onClick={() => save({ extra: { card_back: b } })}
              style={{ padding: 3, background: "transparent", border: `2px solid ${ex.card_back === b ? "var(--accent)" : "transparent"}`, borderRadius: isNeo ? 0 : 8, cursor: "pointer", opacity: busy ? 0.7 : 1 }}
            >
              <CardBackFace back={b} w={40} h={56} radius={isNeo ? 0 : 5} />
            </button>
          ))}
        </div>
      </Row>
      <Row lvl={lvl} need={U.glow ?? 15} name="Свечение ника" desc="Ник светится цветом ника (или акцентом) — в чате и списках">
        <div style={{ display: "flex", gap: 6 }}>
          <button style={chip(!!ex.glow, false)} onClick={() => save({ extra: { glow: !ex.glow } })} disabled={busy}>
            {ex.glow ? (isNeo ? "[ВКЛ]" : "Вкл") : (isNeo ? "[ВЫКЛ]" : "Выкл")}
          </button>
        </div>
      </Row>

      <Row lvl={lvl} need={U.bubble ?? 17} name="Обводка сообщений" desc="Цветная рамка вокруг твоих пузырей — видят все">
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
          <button style={chip(!ex.bubble, false)} onClick={() => save({ extra: { bubble: "" } })} disabled={busy}>без обводки</button>
          {allColors.map((c) => (
            <button
              key={c}
              title={c}
              onClick={() => save({ extra: { bubble: c } })}
              disabled={busy}
              style={{
                width: 26, height: 26, background: "transparent", cursor: "pointer",
                border: `2.5px solid ${c}`, boxShadow: ex.bubble === c ? `0 0 0 2px var(--text-primary)` : "none",
                borderRadius: isNeo ? 0 : "50%",
              }}
            />
          ))}
        </div>
      </Row>

      <Row lvl={lvl} need={U.custom_title ?? 19} name="Свой титул" desc="Любой текст до 20 символов — важнее заработанного">
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
          <input
            value={customTitle}
            maxLength={20}
            onChange={(e) => setCustomTitle(e.target.value)}
            placeholder="Тыквенный лорд"
            style={{ ...mono, background: "var(--bg-input)", color: "var(--text-primary)", border: "1px solid var(--border)", borderRadius: isNeo ? 0 : 6, padding: "6px 10px", fontSize: 12, width: 200 }}
          />
          <button style={chip(false, false)} onClick={() => save({ extra: { custom_title: customTitle.trim() } })} disabled={busy || !customTitle.trim()}>
            {isNeo ? "[НАДЕТЬ]" : "Надеть"}
          </button>
          {ex.custom_title && (
            <button style={chip(false, false)} onClick={() => { setCustomTitle(""); save({ extra: { custom_title: "" } }); }} disabled={busy}>снять</button>
          )}
        </div>
      </Row>

      <Row lvl={lvl} need={U.star ?? 30} name="Звезда легенды" desc="⭐ после ника — потолок Гандолиума">
        <div style={{ display: "flex", gap: 6 }}>
          <button style={chip(!!ex.star, false)} onClick={() => save({ extra: { star: !ex.star } })} disabled={busy}>
            {ex.star ? (isNeo ? "[ВКЛ]" : "Вкл") : (isNeo ? "[ВЫКЛ]" : "Выкл")}
          </button>
        </div>
      </Row>

      {err && <p style={{ ...mono, color: BLOOD, fontSize: 12, padding: "10px 14px", margin: 0 }}>{err}</p>}
    </div>
  );
}

function Stat({ mono, label, value }: { mono: React.CSSProperties; label: string; value: string }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
      <span style={{ ...mono, fontSize: 10, color: "var(--text-muted)", letterSpacing: "0.08em" }}>{label}</span>
      <span style={{ ...mono, fontSize: 18, fontWeight: 800, color: "var(--text-primary)", lineHeight: 1 }}>{value}</span>
    </div>
  );
}

// ---- Приз чемпиону сезона --------------------------------------------------
// «Секретное» в шапке Гандолиума. До финала все видят «🎁 ???» и подсказки,
// которые сервер открывает по неделям (8/15/22-го по МСК); финал сезона
// раскрывает приз вместе с чемпионом — он показывается строкой «прошлый
// сезон» (финал закрывает ПРОШЛЫЙ месяц, текущий к тому моменту уже новый).
// Пул призов и кнопка розыгрыша — только админу. Дарит хозяин руками,
// приложение только выбирает и объявляет.
function PrizePanel({ isNeo, isAdmin, refreshTick }: { isNeo: boolean; isAdmin: boolean; refreshTick: number }) {
  const mono = { fontFamily: "var(--font-mono)" };
  const [t, setT] = useState<SeasonPrizeTeaser | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [poolOpen, setPoolOpen] = useState(false);

  async function load() {
    try {
      const res = await compendiumApi.prize();
      setT(res.data);
      setErr("");
    } catch (e: any) {
      // 404 — сервер ещё не обновлён: панель просто не показываем
      if (e?.response?.status !== 404) setErr("Приз сезона не загрузился");
    }
  }
  useEffect(() => { load(); }, [refreshTick]);

  async function draw() {
    if (!window.confirm("Разыграть приз на этот сезон? Выбор случайный из пула, отменить или перекинуть нельзя.")) return;
    setBusy(true);
    try {
      const res = await compendiumApi.drawPrize();
      setT(res.data);
      setErr("");
    } catch (e: any) {
      setErr(e?.response?.data?.detail || "Розыгрыш не удался");
    } finally {
      setBusy(false);
    }
  }

  if (!t) return err ? <p style={{ ...mono, color: BLOOD, fontSize: 12, margin: "12px 0 0" }}>{err}</p> : null;
  // Обычному человеку нечего показывать, пока приз не разыгран и прошлых нет
  if (!isAdmin && !t.drawn && !t.last) return null;

  const btn = (label: string, onClick: () => void, primary?: boolean, icon?: IconName): React.ReactNode => (
    <button disabled={busy} onClick={onClick} style={{
      ...mono, padding: "6px 12px", fontSize: 12, fontWeight: 700, cursor: busy ? "wait" : "pointer",
      borderRadius: isNeo ? 0 : 6,
      background: primary ? GOLD : "transparent",
      color: primary ? "#1a1400" : GOLD,
      border: `1px solid ${primary ? GOLD : "rgba(255,210,74,0.55)"}`,
    }}>{icon && <Icon name={icon} size={13} style={{ marginRight: 5 }} />}{isNeo ? `[${label.toUpperCase()}]` : label}</button>
  );

  return (
    <div style={{
      ...s.panel(isNeo), marginTop: 12, padding: "12px 16px",
      border: "1px solid rgba(255,210,74,0.45)", borderLeft: `3px solid ${GOLD}`,
      background: "linear-gradient(90deg, rgba(255,210,74,0.10), rgba(255,210,74,0.02) 55%, var(--bg-secondary))",
      display: "flex", gap: 14, alignItems: "flex-start", flexWrap: "wrap",
    }}>
      <div style={{ flex: 1, minWidth: 240, display: "flex", flexDirection: "column", gap: 6 }}>
        <span style={{ ...mono, fontSize: 11, color: GOLD, letterSpacing: "0.08em", fontWeight: 700 }}>🎁 ПРИЗ ЧЕМПИОНУ СЕЗОНА</span>

        {t.revealed ? (
          <span style={{ ...mono, fontSize: 15, fontWeight: 800, color: "var(--text-primary)" }}>
            «{t.title}» — забирает <span style={{ color: GOLD }}>{t.winner ?? "—"}</span>
          </span>
        ) : t.drawn ? (
          <>
            <span style={{ ...mono, fontSize: 24, fontWeight: 800, color: GOLD, lineHeight: 1, textShadow: "0 0 12px rgba(255,210,74,0.35)" }}>
              ???
              <span style={{ fontSize: 11, fontWeight: 500, color: "var(--text-muted)", marginLeft: 10, textShadow: "none" }}>
                узнаем 1-го числа вместе с чемпионом
              </span>
            </span>
            {t.hints.map((h, i) => (
              <span key={i} style={{ ...mono, fontSize: 12.5, color: "var(--text-secondary)" }}>💡 {h}</span>
            ))}
            {t.next_hint_day != null && (
              <span style={{ ...mono, fontSize: 11.5, color: "var(--text-muted)" }}><Icon name="lock" size={11} style={{ marginRight: 4 }} />следующая подсказка — {t.next_hint_day}-го</span>
            )}
            {t.hints_total === 0 && (
              <span style={{ ...mono, fontSize: 11.5, color: "var(--text-muted)" }}>без подсказок — чистая интрига</span>
            )}
          </>
        ) : (
          <span style={{ ...mono, fontSize: 12.5, color: "var(--text-muted)" }}>
            в этом сезоне ещё не разыгран{isAdmin ? " — жми «Разыграть», пока люди не начали копить" : ""}
          </span>
        )}

        {t.last && (
          <span style={{ ...mono, fontSize: 12, color: t.drawn ? "var(--text-muted)" : "var(--text-secondary)", marginTop: t.drawn ? 2 : 0 }}>
            🏆 {seasonName(t.last.season)}: «{t.last.title}» — {t.last.winner ? <span style={{ color: GOLD, fontWeight: 700 }}>{t.last.winner}</span> : "чемпиона не было"}
          </span>
        )}
        {err && <span style={{ ...mono, fontSize: 12, color: BLOOD }}>{err}</span>}
      </div>

      {isAdmin && (
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          {!t.drawn && btn("Разыграть", draw, true, "dice")}
          {btn("Пул призов", () => setPoolOpen(true))}
        </div>
      )}

      {poolOpen && <PrizePoolModal isNeo={isNeo} onClose={() => setPoolOpen(false)} />}
    </div>
  );
}

type PrizeForm = { title: string; hint1: string; hint2: string; hint3: string; weight: number; active: boolean };
const EMPTY_PRIZE: PrizeForm = { title: "", hint1: "", hint2: "", hint3: "", weight: 1, active: true };

// Админский редактор пула: список с весами (и честными процентами шанса),
// форма добавления/правки, тумблер «в розыгрыше», удаление. Уже разыгранные
// сезоны хранят снапшот названия — правки и удаления их не трогают.
function PrizePoolModal({ isNeo, onClose }: { isNeo: boolean; onClose: () => void }) {
  const mono = { fontFamily: "var(--font-mono)" };
  const [list, setList] = useState<SeasonPrize[] | null>(null);
  const [form, setForm] = useState<PrizeForm>(EMPTY_PRIZE);
  const [editId, setEditId] = useState<number | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  async function load() {
    try {
      const res = await compendiumApi.prizes();
      setList(res.data);
      setErr("");
    } catch (e: any) {
      setErr(e?.response?.data?.detail || "Пул не загрузился");
    }
  }
  useEffect(() => { load(); }, []);

  async function run(fn: () => Promise<unknown>, after?: () => void) {
    setBusy(true);
    try {
      await fn();
      await load();
      after?.();
    } catch (e: any) {
      setErr(e?.response?.data?.detail || "Не получилось");
    } finally {
      setBusy(false);
    }
  }

  function startEdit(p: SeasonPrize) {
    setEditId(p.id);
    setForm({ title: p.title, hint1: p.hint1 ?? "", hint2: p.hint2 ?? "", hint3: p.hint3 ?? "", weight: p.weight, active: p.active });
  }
  function reset() { setEditId(null); setForm(EMPTY_PRIZE); }
  function submit() {
    const data: SeasonPrizeIn = { ...form, title: form.title.trim() };
    if (!data.title) { setErr("Название приза пустое"); return; }
    run(() => (editId != null ? compendiumApi.updatePrize(editId, data) : compendiumApi.createPrize(data)), reset);
  }

  const totalWeight = (list ?? []).filter((p) => p.active).reduce((acc, p) => acc + p.weight, 0);
  const field: React.CSSProperties = {
    ...mono, background: "var(--bg-input)", color: "var(--text-primary)", border: "1px solid var(--border)",
    borderRadius: isNeo ? 0 : 4, padding: "6px 8px", fontSize: 13, width: "100%", boxSizing: "border-box",
  };
  const label: React.CSSProperties = { ...mono, fontSize: 11, color: "var(--text-muted)", display: "block", marginBottom: 3 };
  const small: React.CSSProperties = {
    ...mono, padding: "3px 8px", fontSize: 11.5, cursor: "pointer", borderRadius: isNeo ? 0 : 4,
    background: "transparent", color: "var(--text-secondary)", border: "1px solid var(--border)",
  };

  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.55)", zIndex: 200, display: "flex", alignItems: "center", justifyContent: "center" }}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: "var(--bg-modal)", border: "1px solid var(--border)", borderRadius: isNeo ? 0 : 10, padding: 20, width: 560, maxWidth: "94vw", maxHeight: "88vh", overflowY: "auto", boxShadow: "var(--shadow)", boxSizing: "border-box" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
          <span style={{ ...mono, fontWeight: 800, fontSize: 14, color: GOLD, letterSpacing: isNeo ? "0.08em" : undefined }}>🎁 ПУЛ ПРИЗОВ</span>
          <button onClick={onClose} style={{ background: "none", border: "none", color: "var(--text-muted)", fontSize: 18, cursor: "pointer" }}>✕</button>
        </div>
        <p style={{ ...mono, fontSize: 11.5, color: "var(--text-muted)", margin: "0 0 12px", lineHeight: 1.5 }}>
          Розыгрыш берёт один приз из активных, шанс — по весу. Название и подсказки
          снапшотятся в момент розыгрыша: править и удалять потом можно спокойно.
          Подсказки открываются людям 8-го, 15-го и 22-го числа.
        </p>

        {list === null ? (
          <p style={{ ...mono, fontSize: 12, color: "var(--text-muted)" }}>Загрузка…</p>
        ) : list.length === 0 ? (
          <p style={{ ...mono, fontSize: 12, color: "var(--text-muted)" }}>Пусто — добавь первый приз ниже.</p>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 14 }}>
            {list.map((p) => {
              const hints = [p.hint1, p.hint2, p.hint3].filter(Boolean).length;
              const pct = p.active && totalWeight > 0 ? Math.round((p.weight / totalWeight) * 100) : 0;
              return (
                <div key={p.id} style={{
                  display: "flex", gap: 10, alignItems: "center", padding: "8px 10px",
                  background: "var(--bg-secondary)", border: `1px solid ${editId === p.id ? GOLD : "var(--border)"}`,
                  borderRadius: isNeo ? 0 : 6, opacity: p.active ? 1 : 0.55,
                }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ ...mono, fontSize: 13, fontWeight: 700, color: "var(--text-primary)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.title}</div>
                    <div style={{ ...mono, fontSize: 11, color: "var(--text-muted)" }}>
                      вес {p.weight} · шанс {p.active ? `${pct}%` : "—"} · подсказок {hints}/3{p.active ? "" : " · выключен"}
                    </div>
                  </div>
                  <button disabled={busy} onClick={() => startEdit(p)} style={small}>✎</button>
                  <button disabled={busy} onClick={() => run(() => compendiumApi.updatePrize(p.id, { active: !p.active }))} style={small} title={p.active ? "Убрать из розыгрыша" : "Вернуть в розыгрыш"}>
                    {p.active ? "вкл" : "выкл"}
                  </button>
                  <button disabled={busy} onClick={() => { if (window.confirm(`Удалить «${p.title}» из пула?`)) run(() => compendiumApi.deletePrize(p.id), () => { if (editId === p.id) reset(); }); }} style={{ ...small, color: BLOOD }}>✕</button>
                </div>
              );
            })}
          </div>
        )}

        <div style={{ borderTop: "1px solid var(--border)", paddingTop: 12 }}>
          <div style={{ ...mono, fontSize: 12, fontWeight: 700, color: "var(--text-secondary)", marginBottom: 8 }}>
            {editId != null ? "Правка приза" : "Новый приз"}
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 90px", gap: 10, marginBottom: 8 }}>
            <div><span style={label}>Название (его увидят в финале)</span><input value={form.title} maxLength={120} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Аркана на любимого героя" style={field} /></div>
            <div><span style={label}>Вес 1..100</span><input type="number" min={1} max={100} value={form.weight} onChange={(e) => setForm({ ...form, weight: Math.max(1, Math.min(100, Number(e.target.value) || 1)) })} style={field} /></div>
          </div>
          {(["hint1", "hint2", "hint3"] as const).map((k, i) => (
            <div key={k} style={{ marginBottom: 8 }}>
              <span style={label}>Подсказка {i + 1} — откроется {[8, 15, 22][i]}-го</span>
              <input value={form[k]} maxLength={200} onChange={(e) => setForm({ ...form, [k]: e.target.value })} placeholder={i === 0 ? "Оно переливается" : i === 1 ? "Стоит дороже Dota Plus" : "Нужен герой, за которого не стыдно"} style={field} />
            </div>
          ))}
          {err && <p style={{ ...mono, color: BLOOD, fontSize: 12, margin: "0 0 8px" }}>{err}</p>}
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
            {editId != null && (
              <button disabled={busy} onClick={reset} style={{ ...mono, background: "transparent", color: "var(--text-muted)", border: "1px solid var(--border)", padding: "8px 14px", borderRadius: isNeo ? 0 : 4, cursor: "pointer", fontSize: 13 }}>
                {isNeo ? "[ОТМЕНА]" : "Отмена"}
              </button>
            )}
            <button disabled={busy} onClick={submit} style={{ ...mono, background: GOLD, color: "#1a1400", border: "none", padding: "8px 16px", borderRadius: isNeo ? 0 : 4, cursor: "pointer", fontSize: 13, fontWeight: 700 }}>
              {isNeo ? (editId != null ? "[СОХРАНИТЬ]" : "[ДОБАВИТЬ]") : editId != null ? "Сохранить" : "Добавить"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function TrophyChip({ t, isNeo }: { t: CompendiumTrophy; isNeo: boolean }) {
  const bad = t.cat === "anti";
  const secret = t.cat === "secret";
  const hue = bad ? BLOOD : secret ? GOLD : "var(--accent)";
  // Клик раскрывает описание «как получить» прямо в чипе (как тап на
  // телефоне) — ховер-тултип легко не заметить. У тайных чужих — «???».
  const [open, setOpen] = useState(false);
  return (
    <span onClick={() => setOpen((o) => !o)} title={t.desc || undefined} style={{
      cursor: "pointer",
      fontFamily: "var(--font-mono)", fontSize: 11, fontWeight: 700, padding: "3px 8px",
      color: hue,
      border: `1px solid ${hue}`,
      background: bad ? "rgba(255,106,94,0.08)" : secret ? "rgba(255,210,74,0.14)" : "rgba(198,255,61,0.08)",
      boxShadow: secret ? "0 0 8px rgba(255,210,74,0.25)" : undefined,
      borderRadius: isNeo ? 0 : 999, whiteSpace: "nowrap",
    }}>
      {bad ? "💀 " : secret ? <Icon name="unlock" size={11} style={{ marginRight: 4 }} /> : ""}{t.name}
      {open && t.desc && (
        <span style={{ display: "block", fontWeight: 500, fontSize: 10.5, opacity: 0.85, marginTop: 2, maxWidth: 240, whiteSpace: "normal" }}>
          {t.desc}
        </span>
      )}
    </span>
  );
}

function QuestGroup({ isNeo, title, meta, quests, pool, blood, accent, xmas }: {
  isNeo: boolean;
  title: string;
  meta: string;
  quests: CompendiumQuest[];
  pool?: CompendiumQuest[]; // полный пул с active-флагами → появляется разворот
  blood?: boolean;
  accent?: boolean;
  xmas?: boolean;           // декабрь: гирлянда по верху заголовка секции
}) {
  const mono = { fontFamily: "var(--font-mono)" };
  const edge = blood ? BLOOD : "var(--accent)";
  const [expanded, setExpanded] = useState(false);
  if (!quests.length) return null;
  const hasPool = !!pool?.length && pool.length > quests.length;
  // Свёрнуто — активная тройка; развёрнуто — весь пул (неактивные приглушены)
  const rows = hasPool && expanded ? pool! : quests;
  return (
    <div style={{
      border: "1px solid var(--border)", marginBottom: 18,
      borderLeft: (blood || accent) ? `3px solid ${edge}` : "1px solid var(--border)",
      borderRadius: isNeo ? 0 : 8, overflow: "hidden",
    }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", padding: xmas ? "22px 14px 10px" : "10px 14px", background: "var(--bg-secondary)", borderBottom: "1px solid var(--border)", gap: 10, flexWrap: "wrap", position: "relative" }}>
        {xmas && <XmasGarland count={12} height={20} />}
        <span style={{ ...mono, fontWeight: 800, fontSize: 12.5, letterSpacing: "0.08em", color: blood ? BLOOD : "var(--accent)", position: "relative", zIndex: 2 }}>
          // {title}
        </span>
        <span style={{ display: "flex", alignItems: "baseline", gap: 12 }}>
          <span style={{ ...mono, fontSize: 11, color: "var(--text-muted)" }}>{meta}</span>
          {hasPool && (
            <button
              onClick={() => setExpanded((v) => !v)}
              style={{ ...mono, background: "none", border: "none", color: "var(--accent)", fontSize: 11, fontWeight: 700, cursor: "pointer", letterSpacing: "0.04em", padding: 0 }}
            >
              {expanded ? "свернуть ▴" : `весь пул (${pool!.length}) ▾`}
            </button>
          )}
        </span>
      </div>
      {rows.map((q) => {
        const inactive = expanded && hasPool && q.active === false;
        return (
          <div key={q.id} style={{ display: "flex", gap: 12, padding: "9px 14px", borderBottom: "1px solid var(--border)", alignItems: "baseline", opacity: inactive ? 0.45 : q.done ? 0.75 : 1 }}>
            <span style={{ ...mono, fontSize: 12, width: 18, color: q.done ? "var(--accent)" : "var(--text-muted)" }}>
              {q.done ? "✓" : String(q.num).padStart(2, "0")}
            </span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ ...mono, fontWeight: 700, fontSize: 13, color: "var(--text-primary)", textDecoration: q.done ? "line-through" : "none" }}>
                {q.name}{q.needs_parse ? <span style={{ fontSize: 10.5, marginLeft: 6, opacity: 0.7 }}>📼</span> : null}
                {q.title && <span style={{ color: GOLD, marginLeft: 8, fontSize: 11 }}>титул</span>}
                {expanded && hasPool && q.active && !q.done && (
                  <span style={{ color: "var(--accent)", marginLeft: 8, fontSize: 10.5, letterSpacing: "0.05em" }}>● активно</span>
                )}
                {inactive && (
                  <span style={{ color: "var(--text-muted)", marginLeft: 8, fontSize: 10.5 }}>не в ротации</span>
                )}
              </div>
              <div style={{ fontSize: 12.5, color: "var(--text-muted)", marginTop: 1 }}>{q.desc}</div>
              {typeof q.progress === "number" && typeof q.target === "number" && !q.done && (
                <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 5 }}>
                  <div style={{ flex: 1, maxWidth: 220, height: 5, background: "var(--bg-tertiary)", borderRadius: isNeo ? 0 : 3, overflow: "hidden" }}>
                    <div style={{ height: "100%", width: `${Math.min(100, (q.progress / q.target) * 100)}%`, background: "var(--accent)" }} />
                  </div>
                  <span style={{ ...mono, fontSize: 10.5, color: "var(--text-muted)" }}>{q.progress}/{q.target}</span>
                </div>
              )}
            </div>
            <span style={{ ...mono, fontWeight: 800, fontSize: 12.5, color: blood ? BLOOD : "var(--accent)", whiteSpace: "nowrap" }}>
              {blood && q.gas >= 0 ? "+" : ""}{q.gas} <Gas />

            </span>
          </div>
        );
      })}
    </div>
  );
}

const s = {
  root: { flex: 1, display: "flex", flexDirection: "column", background: "var(--bg-primary)", height: "100%" } as React.CSSProperties,
  header: { display: "flex", alignItems: "center", justifyContent: "space-between", padding: "16px 20px", borderBottom: "1px solid var(--border)", flexShrink: 0 } as React.CSSProperties,
  title: { fontWeight: 800, fontSize: 16 } as React.CSSProperties,
  closeBtn: { background: "none", color: "var(--text-muted)", fontSize: 18, cursor: "pointer", padding: 4, border: "none" } as React.CSSProperties,
  content: { padding: "20px 24px 40px", maxWidth: 780, width: "100%", margin: "0 auto", overflowY: "auto", boxSizing: "border-box" } as React.CSSProperties,
  panel: (isNeo: boolean): React.CSSProperties => ({
    background: "var(--bg-secondary)", border: "1px solid var(--border)",
    borderRadius: isNeo ? 0 : 8, padding: 16,
  }),
};
