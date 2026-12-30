import React, { useEffect, useState } from "react";
import { QuestHeroesChip, questWinsOnly } from "../components/QuestHeroes";
import { UserOut, CompendiumQuest, CompendiumTrophy, SeasonPrizeTeaser, compendiumApi, BetOut, CompendiumSeasonRow } from "../services/api";
import { useCompendiumLogic, useBetsLogic, BET_MARKETS, seasonName, fmtLeft, GOLD } from "../components/useCompendiumLogic";
import { CosmeticsTab, PrizePoolModal, TrophyChip } from "../components/CompendiumPage";
import XmasTreeTab from "../components/XmasTree";
import XmasDecor from "../components/XmasDecor";
import NonutDecor from "../components/NonutDecor";
import DotaRankBadge from "../components/DotaRankBadge";
import { useDotaPlaying } from "../services/presence";
import { bubbleStyle } from "../components/cosmetics";
import Icon, { Gas } from "../components/Icon";
import { Emoji } from "../components/Emoji";
import { V2Theme, v2Label } from "./theme";
import { Bar, Btn, Chip, Corners, Nick, Pill, Scanlines, V2Avatar } from "./primitives";

// Гандолиум нового интерфейса (макет v2/gandolium.jsx, вариант 1 — выбор
// хозяина): шапка прогресса в две строки, 4 раздела ЗАДАНИЯ / СЕЗОН /
// СТАВКИ / КОЛЛЕКЦИЯ вместо 8 вкладок, фильтр-чипы заданий, колонка
// «Сегодня» справа, ёлка — баннером над заданиями (и своим разделом).
// Логика — общий хук с классикой (components/useCompendiumLogic.ts);
// заставка без изменений; редактор косметики — классический CosmeticsTab
// внутри панели (замки по уровню, свой титул), ёлка — XmasTreeTab.

type Tab = "tasks" | "season" | "bets" | "collection" | "tree";
type Filter = "all" | "daily" | "weekly" | "season" | "team" | "anti";

interface Props {
  t: V2Theme;
  currentUser: UserOut;
  onClose: () => void;
  onOpenProfile: () => void;
}

function mskNow(): Date { return new Date(Date.now() + 3 * 3600_000); }

function Garland({ t }: { t: V2Theme }) {
  const colors = [t.danger, t.gold, t.success, t.info];
  return (
    <div aria-hidden="true" style={{ height: 10, position: "relative", overflow: "hidden", background: t.bgHeader, flexShrink: 0 }}>
      <svg width="100%" height="10" preserveAspectRatio="none" viewBox="0 0 1000 10" style={{ position: "absolute", inset: 0 }}>
        <path d="M0 2 Q 50 10 100 2 T 200 2 T 300 2 T 400 2 T 500 2 T 600 2 T 700 2 T 800 2 T 900 2 T 1000 2" fill="none" stroke={t.borderStrong} strokeWidth="1" />
        {Array.from({ length: 21 }, (_, i) => <circle key={i} className="v2-blink" cx={i * 50 + 25} cy="7" r="2.2" fill={colors[i % 4]} style={{ animationDuration: `${1.6 + (i % 3) * 0.5}s`, animationDelay: `${(i % 5) * 0.3}s` }} />)}
      </svg>
    </div>
  );
}

function GroupTitle({ t, text, count, right, style }: { t: V2Theme; text: string; count?: React.ReactNode; right?: React.ReactNode; style?: React.CSSProperties }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, margin: "14px 0 6px", ...style }}>
      <span style={{ fontSize: 11, fontWeight: 700, color: t.textDim, fontFamily: t.ui, letterSpacing: t.mono ? 0.5 : 1, textTransform: "uppercase" }}>{v2Label(t, text)}</span>
      {count != null && <span style={{ fontSize: 10.5, color: t.textMuted, fontFamily: t.monoFont }}>{count}</span>}
      <span style={{ flex: 1, height: 1, background: t.border }} />
      {right}
    </div>
  );
}

function Card({ t, color, children, style }: { t: V2Theme; color?: string; children: React.ReactNode; style?: React.CSSProperties }) {
  return (
    <div style={{ padding: "10px 12px", borderRadius: t.r.md, background: t.bgCard, border: `1px solid ${color ? color + "44" : t.border}`, position: "relative", ...style }}>
      {color && <Corners t={t} color={color} size={8} />}
      {children}
    </div>
  );
}

// Карточка задания (V2GTask)
function Task({ t, q, compact, blood, inactive }: { t: V2Theme; q: CompendiumQuest; compact?: boolean; blood?: boolean; inactive?: boolean }) {
  const neg = q.gas < 0 || blood;
  const done = q.done;
  const color = neg ? t.danger : done ? t.success : t.accent;
  const hasProgress = typeof q.progress === "number" && typeof q.target === "number" && !done;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10, padding: compact ? "7px 10px" : "9px 12px", borderRadius: t.r.md, background: done ? t.bgHeader : t.bgCard, border: `1px solid ${done ? t.success + "33" : t.border}`, opacity: inactive ? 0.45 : done ? 0.75 : 1, minWidth: 0 }}>
      <span style={{ width: 22, height: 22, borderRadius: t.mono ? 0 : "50%", flexShrink: 0, display: "inline-flex", alignItems: "center", justifyContent: "center", background: done ? t.success : "transparent", border: `1.5px solid ${done ? t.success : neg ? t.danger : t.borderStrong}`, color: t.bg, fontSize: 9.5, fontFamily: t.monoFont }}>
        {done ? <Icon name="check" size={12} strokeWidth={3} style={{ verticalAlign: 0 }} /> : neg ? <Icon name="zap" size={11} style={{ color: t.danger, verticalAlign: 0 }} /> : <span style={{ color: t.textMuted }}>{String(q.num).padStart(2, "0")}</span>}
      </span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <span style={{ fontSize: 12.5, fontWeight: 600, color: t.text, fontFamily: t.ui, textDecoration: done ? "line-through" : "none", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{q.name}</span>
          {q.needs_parse && <span title="нужен парс реплея" style={{ fontSize: 11 }}><Emoji e="📼" /></span>}
          {q.title && <span style={{ fontSize: 9.5, color: GOLD, fontFamily: t.monoFont, border: `1px solid ${GOLD}55`, borderRadius: t.r.xs, padding: "0 4px" }}>титул</span>}
          {inactive && <span style={{ fontSize: 9.5, color: t.textMuted, fontFamily: t.monoFont }}>не в ротации</span>}
        </div>
        {!compact && <div style={{ fontSize: 11, color: t.textDim, fontFamily: t.ui, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={q.desc}>{q.desc}</div>}
        {q.heroes && <QuestHeroesChip heroes={q.heroes} winsOnly={questWinsOnly(q.desc)} isNeo={t.mono} accent={t.accent} muted={t.textMuted} border={t.border} bg={t.bgHeader} text={t.text} font={t.ui} />}
        {hasProgress && (
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 4 }}>
            <Bar t={t} value={q.progress!} max={q.target!} color={color} height={4} style={{ flex: 1 }} />
            <span style={{ fontSize: 10, color: t.textMuted, fontFamily: t.monoFont, whiteSpace: "nowrap" }}>{q.progress} / {q.target}</span>
          </div>
        )}
      </div>
      <span style={{ fontSize: 12.5, fontWeight: 800, color, fontFamily: t.monoFont, whiteSpace: "nowrap", display: "inline-flex", alignItems: "center", gap: 3 }}>{q.gas < 0 ? "" : "+"}{q.gas} <Gas size={12} /></span>
    </div>
  );
}

// Приз чемпиону (V2GPrize): подсказки по датам, админу — розыгрыш и пул
function PrizeCard({ t, isAdmin, refreshTick, compact }: { t: V2Theme; isAdmin: boolean; refreshTick: number; compact?: boolean }) {
  const [p, setP] = useState<SeasonPrizeTeaser | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [poolOpen, setPoolOpen] = useState(false);
  async function load() {
    try { const res = await compendiumApi.prize(); setP(res.data); setErr(""); }
    catch (e: any) { if (e?.response?.status !== 404) setErr("Приз сезона не загрузился"); }
  }
  useEffect(() => { load(); }, [refreshTick]);
  async function draw() {
    if (!window.confirm("Разыграть приз на этот сезон? Выбор случайный из пула, отменить или перекинуть нельзя.")) return;
    setBusy(true);
    try { const res = await compendiumApi.drawPrize(); setP(res.data); setErr(""); }
    catch (e: any) { setErr(e?.response?.data?.detail || "Розыгрыш не удался"); }
    finally { setBusy(false); }
  }
  if (!p) return err ? <div style={{ color: t.danger, fontSize: 11, fontFamily: t.ui }}>{err}</div> : null;
  if (!isAdmin && !p.drawn && !p.last) return null;
  return (
    <Card t={t} color={t.gold}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: compact ? 4 : 8 }}>
        <Icon name="trophy" size={15} style={{ color: t.gold, verticalAlign: 0 }} />
        <span style={{ fontSize: 12, fontWeight: 700, color: t.gold, fontFamily: t.monoFont, letterSpacing: 0.5 }}>{v2Label(t, "ПРИЗ ЧЕМПИОНА")}</span>
        {p.drawn && !p.revealed && <span style={{ marginLeft: "auto", fontSize: 10.5, color: t.textMuted, fontFamily: t.monoFont }}>узнаем 1-го</span>}
      </div>
      {p.revealed ? (
        <div style={{ fontSize: 14, fontWeight: 700, color: t.text, fontFamily: t.ui }}>«{p.title}» — забирает <span style={{ color: t.gold }}>{p.winner ?? "—"}</span></div>
      ) : p.drawn ? (
        <>
          <div style={{ fontSize: 22, fontWeight: 800, color: t.gold, fontFamily: t.monoFont, lineHeight: 1, textShadow: t.decor ? `0 0 12px ${t.gold}55` : "none", marginBottom: 6 }}>???</div>
          {(p.hints.length > 0 || p.next_hint_day != null) && (
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              {p.hints.map((h, i) => <div key={i} style={{ padding: "5px 8px", borderRadius: t.r.sm, background: t.bgPanel, border: `1px solid ${t.border}`, fontSize: 11.5, color: t.text, fontFamily: t.ui }}>💡 {h}</div>)}
              {p.next_hint_day != null && <div style={{ padding: "5px 8px", borderRadius: t.r.sm, background: t.bgPanel, opacity: 0.55, fontSize: 11, color: t.textMuted, fontFamily: t.monoFont, display: "flex", alignItems: "center", gap: 4 }}><Icon name="lock" size={10} style={{ verticalAlign: 0 }} />подсказка {p.next_hint_day}-го</div>}
              {p.hints_total === 0 && <div style={{ fontSize: 11, color: t.textMuted, fontFamily: t.monoFont }}>без подсказок — чистая интрига</div>}
            </div>
          )}
        </>
      ) : (
        <div style={{ fontSize: 11.5, color: t.textMuted, fontFamily: t.ui }}>в этом сезоне ещё не разыгран{isAdmin ? " — жми «Разыграть», пока люди не начали копить" : ""}</div>
      )}
      {p.last && !compact && (
        <div style={{ fontSize: 11.5, color: t.textDim, fontFamily: t.ui, marginTop: 6 }}>🏆 {seasonName(p.last.season)}: «{p.last.title}» — {p.last.winner ? <b style={{ color: t.gold }}>{p.last.winner}</b> : "чемпиона не было"}</div>
      )}
      {err && <div style={{ color: t.danger, fontSize: 11, fontFamily: t.ui, marginTop: 4 }}>{err}</div>}
      {isAdmin && !compact && (
        <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
          {!p.drawn && <Btn t={t} kind="primary" size="sm" icon="dice" onClick={draw} disabled={busy}>Разыграть</Btn>}
          <Btn t={t} kind="soft" size="sm" icon="gift" onClick={() => setPoolOpen(true)}>Пул призов</Btn>
        </div>
      )}
      {poolOpen && <PrizePoolModal isNeo={t.mono} onClose={() => setPoolOpen(false)} />}
    </Card>
  );
}

export default function V2CompendiumPage({ t, currentUser, onClose, onOpenProfile }: Props) {
  const {
    data, betsTick, prizeTick, seasonRows, seasonError, archive, archiveError, expandedUsers, userTrophies, resetLeft, error,
    introOff, showIntro, setShowIntro, introRef, introSrc, introVolume, setIntroVolume, introDone, setIntroOff, loadArchive, loadSeason, toggleUser, seasonTitle,
  } = useCompendiumLogic();
  const [tab, setTab] = useState<Tab>("tasks");
  const [filter, setFilter] = useState<Filter>("all");
  const [hideDone, setHideDone] = useState(false);
  const [pools, setPools] = useState<{ daily: boolean; weekly: boolean }>({ daily: false, weekly: false });
  const [openArchive, setOpenArchive] = useState<string | null>(null);
  const dotaPlaying = useDotaPlaying();
  const newYear = data?.theme === "newyear";
  const xmas = data?.theme === "xmas" || newYear; // январь — тот же зимний декор
  const treeVisible = xmas || new Date().getMonth() === 0;
  const ui: React.CSSProperties = { fontFamily: t.ui };
  const mono: React.CSSProperties = { fontFamily: t.monoFont };
  const panel: React.CSSProperties = { background: t.bgCard, border: `1px solid ${t.border}`, borderRadius: t.r.md, padding: 16 };

  useEffect(() => { if (tab === "season" && !archive) loadArchive(); }, [tab]); // eslint-disable-line react-hooks/exhaustive-deps

  // день сезона / до финала (МСК)
  const now = mskNow();
  const day = now.getUTCDate();
  const daysInMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).getUTCDate();
  const myPlace = seasonRows ? seasonRows.findIndex((r) => r.user_id === currentUser.id) + 1 : 0;
  const isMax = !!data?.level_cap && (data.level || 0) >= data.level_cap;

  const groups: Array<{ key: Filter; title: string; list: CompendiumQuest[]; pool?: CompendiumQuest[]; blood?: boolean; meta?: React.ReactNode }> = data ? [
    { key: "daily", title: "Ежедневные", list: data.daily || [], pool: data.daily_pool, meta: `сброс через ${fmtLeft(resetLeft)}` },
    { key: "weekly", title: "Недельные", list: data.weekly || [], pool: data.weekly_pool, meta: "сброс в понедельник" },
    { key: "season", title: "Сезонные марафоны", list: data.season_quests || [], meta: "висят весь месяц" },
    { key: "team", title: "Командные", list: data.team || [], meta: "катки с людьми из чата — газ всем" },
    { key: "anti", title: "Анти-ачивки", list: data.anti || [], blood: true, meta: "выдаются сами, отказаться нельзя" },
  ] : [];
  const doneCount = (l: CompendiumQuest[]) => l.filter((q) => q.done).length;

  const tabs: Array<{ id: Tab; icon: any; label: string; badge?: number }> = [
    { id: "tasks", icon: "check", label: "Задания", badge: data ? (data.daily || []).filter((q) => !q.done).length : undefined },
    { id: "season", icon: "trophy", label: "Сезон" },
    { id: "bets", icon: "zap", label: "Ставки" },
    { id: "collection", icon: "gift", label: "Коллекция" },
    ...(treeVisible ? [{ id: "tree" as Tab, icon: "sparkle", label: "Ёлка 🎄" }] : []),
  ];

  const renderSeasonRow = (r: CompendiumSeasonRow, i: number) => {
    const me = r.user_id === currentUser.id;
    return (
      <React.Fragment key={r.user_id}>
        <div className="v2-row" onClick={() => toggleUser(r.user_id)} style={{ display: "grid", gridTemplateColumns: "32px 1fr auto 60px 48px 48px 84px", alignItems: "center", gap: 8, padding: "7px 12px", background: me ? t.accentSoft : i % 2 ? t.bgCard : "transparent", borderTop: `1px solid ${t.border}`, cursor: "pointer" }}>
          <span style={{ ...mono, fontSize: 13, fontWeight: 800, color: i === 0 ? t.gold : i === 1 ? "#c0c6cf" : i === 2 ? "#cd7f32" : t.textMuted }}>{i + 1}</span>
          <span style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
            <V2Avatar t={t} name={r.username} url={r.avatar_url} size={24} inDota={dotaPlaying.has(r.user_id)} frame={r.comp_frame === "gold" ? t.gold : r.comp_frame === "silver" ? "#c0c6cf" : r.comp_frame === "bronze" ? "#cd7f32" : r.comp_frame ? "#c6ff3d" : null} />
            <Nick t={t} name={me ? `${r.username} (ты)` : r.username} user={r} size={12.5} withLevel withTitle />
          </span>
          <DotaRankBadge rankTier={r.rank_tier} leaderboardRank={r.leaderboard_rank} isNeo={t.mono} size="sm" />
          <span title="Заданий закрыто" style={{ ...mono, fontSize: 11, color: t.textDim, textAlign: "right" }}>✓{r.quests_done}</span>
          <span title="Анти-ачивки" style={{ ...mono, fontSize: 11, color: r.anti_count > 0 ? t.danger : t.textMuted, textAlign: "right" }}>{r.anti_count > 0 ? `💀${r.anti_count}` : "—"}</span>
          <span style={{ ...mono, fontSize: 11, color: t.textDim, textAlign: "right" }}>ур.{r.level}</span>
          <span style={{ ...mono, fontSize: 13, fontWeight: 800, color: t.gas, textAlign: "right", display: "inline-flex", justifyContent: "flex-end", alignItems: "center", gap: 3 }}>{r.gas} <Gas size={12} /></span>
        </div>
        {expandedUsers.has(r.user_id) && (
          <div style={{ padding: "6px 12px 12px 52px", borderTop: `1px solid ${t.border}`, background: t.bgHeader }}>
            {!userTrophies[r.user_id]?.length ? <span style={{ ...mono, fontSize: 11.5, color: t.textMuted }}>Полка пока пустая</span>
              : <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>{userTrophies[r.user_id].map((tr: CompendiumTrophy, j: number) => <TrophyChip key={j} t={tr} isNeo={t.mono} />)}</div>}
          </div>
        )}
      </React.Fragment>
    );
  };

  return (
    <div data-v2-compendium style={{ flex: 1, display: "flex", flexDirection: "column", minHeight: 0, height: "100%", position: "relative", background: t.bg }}>
      <Scanlines t={t} />
      {showIntro && (
        <div style={{ position: "fixed", inset: 0, background: "#000", zIndex: 400, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 16 }}>
          <video ref={introRef} src={introSrc} playsInline loop onError={() => setShowIntro(false)} style={{ maxWidth: "100%", maxHeight: "82vh", outline: "none" }} />
          <div style={{ display: "flex", alignItems: "center", gap: 18, flexWrap: "wrap", justifyContent: "center" }}>
            <button onClick={introDone} style={{ ...mono, background: "transparent", color: t.accent, border: `1px solid ${t.accent}`, borderRadius: t.r.sm, padding: "8px 18px", fontSize: 13, fontWeight: 700, letterSpacing: "0.06em", cursor: "pointer" }}>ПРОПУСТИТЬ →</button>
            <label style={{ ...mono, display: "flex", alignItems: "center", gap: 7, color: "rgba(255,255,255,0.75)", fontSize: 12, cursor: "pointer", userSelect: "none" }}>
              <input type="checkbox" checked={introOff} onChange={(e) => setIntroOff(e.target.checked)} style={{ accentColor: t.accent, width: 14, height: 14, cursor: "pointer" }} />больше не показывать
            </label>
            <label title="Громкость заставки" style={{ ...mono, display: "flex", alignItems: "center", gap: 7, color: "rgba(255,255,255,0.75)", fontSize: 12, userSelect: "none" }}>
              <Icon name="volume" size={14} style={{ verticalAlign: 0 }} />
              <input type="range" min={0} max={100} value={Math.round(introVolume * 100)} onChange={(e) => setIntroVolume(Number(e.target.value) / 100)} style={{ width: 110, accentColor: t.accent, cursor: "pointer" }} />
              <span style={{ minWidth: 34 }}>{Math.round(introVolume * 100)}%</span>
            </label>
          </div>
        </div>
      )}
      {xmas && <Garland t={t} />}

      {/* Шапка прогресса — две строки */}
      <div style={{ padding: "12px 20px 10px", borderBottom: `1px solid ${t.border}`, background: t.bgHeader, flexShrink: 0, position: "relative", zIndex: 2 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: data?.linked ? 10 : 0, flexWrap: "wrap" }}>
          <Gas size={18} />
          <span style={{ ...ui, fontSize: 15, fontWeight: 700, color: t.text, letterSpacing: t.mono ? 0.5 : 0 }}>{t.mono ? "ГАНДОЛИУМ" : "Гандолиум"}</span>
          <Chip t={t} icon="calendar" active>{seasonTitle}</Chip>
          {data?.theme === "xmas" && <Chip t={t}>🎄 рождество</Chip>}
          {newYear && <Chip t={t}>🎆 новый год</Chip>}
          {data?.theme === "nonut" && <Chip t={t}>🍆 недрочабрь</Chip>}
          {data?.theme === "halloween" && <Chip t={t}>🎃 хеллоуин</Chip>}
          <span style={{ ...mono, fontSize: 11, color: t.textMuted }}>день {day}/{daysInMonth} · финал через {daysInMonth - day + 1} дн</span>
          <span style={{ marginLeft: "auto", display: "flex", gap: 6, alignItems: "center" }}>
            {data && <Chip t={t} icon={data.linked ? "check" : "warning"} style={data.linked ? {} : { color: t.warning, borderColor: t.warning + "66" }} onClick={onOpenProfile}>{data.linked ? "Steam привязан" : "Steam не привязан"}</Chip>}
            <Btn t={t} kind="soft" size="sm" icon="play" title={introOff ? "Заставка отключена — включить в самой заставке" : "Показать заставку"} onClick={() => setShowIntro(true)}>Заставка</Btn>
            <Btn t={t} size="sm" icon="x" title="Выйти в чат · Esc" onClick={onClose} />
          </span>
        </div>
        {data?.linked && (
          <div style={{ display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
            <div style={{ position: "relative" }}>
              <V2Avatar t={t} name={currentUser.username} url={currentUser.avatar_url} size={44} frame={currentUser.comp_frame ? "#c6ff3d" : null} />
              <span style={{ position: "absolute", right: -8, bottom: -4 }}><Pill t={t} color={t.gas} ink="#1a1200" title="уровень сезона">{data.level ?? 1}</Pill></span>
            </div>
            <div style={{ flex: 1, minWidth: 220 }}>
              <div style={{ display: "flex", alignItems: "baseline", gap: 8, marginBottom: 5 }}>
                <Nick t={t} name={currentUser.username} user={currentUser} size={13} withTitle />
                <span style={{ marginLeft: "auto", ...mono, fontSize: 12, color: t.text }}>
                  <b style={{ color: t.gas }}>{data.gas ?? 0} ⛽</b> <span style={{ color: t.textMuted }}>{isMax ? `· МАКС, ${data.level_cap}-й уровень` : `· ${data.level_progress ?? 0} / ${data.level_target} до ур. ${(data.level || 0) + 1}`}</span>
                </span>
              </div>
              <Bar t={t} value={isMax ? 1 : (data.level_progress || 0)} max={isMax ? 1 : (data.level_target || 100)} color={t.gas} height={8} />
            </div>
            {([["каток", data.matches ?? 0], ["побед", data.wins ?? 0], ["винрейт", data.matches ? Math.round(((data.wins ?? 0) / data.matches) * 100) + "%" : "—"], ["место", myPlace ? `${myPlace} / ${seasonRows!.length}` : "—"]] as Array<[string, string | number]>).map(([l, v]) => (
              <div key={l} style={{ textAlign: "center", minWidth: 54 }}>
                <div style={{ ...mono, fontSize: 15, fontWeight: 700, color: t.text }}>{v}</div>
                <div style={{ ...ui, fontSize: 9.5, color: t.textMuted, textTransform: "uppercase", letterSpacing: 0.6 }}>{l}</div>
              </div>
            ))}
            <DotaRankBadge rankTier={data.rank_tier} leaderboardRank={data.leaderboard_rank} isNeo={t.mono} />
          </div>
        )}
      </div>

      {error && <div style={{ padding: "8px 20px", color: t.danger, fontSize: 12, ...ui }}>{error}</div>}

      {data && !data.linked && (
        <div style={{ padding: 40, display: "flex", justifyContent: "center" }}>
          <Card t={t} color={t.gas} style={{ maxWidth: 440, textAlign: "center", padding: 28 }}>
            <div style={{ marginBottom: 8 }}><Gas size={40} /></div>
            <div style={{ ...ui, fontSize: 15, fontWeight: 700, color: t.text, marginBottom: 6 }}>Steam ещё не привязан</div>
            <div style={{ ...ui, fontSize: 12.5, color: t.textDim, lineHeight: 1.5, marginBottom: 14 }}>Привяжи Steam в профиле — рейтинговые катки начнут засчитываться, газ закапает, а чат увидит твои подвиги (и позор).</div>
            <Btn t={t} kind="primary" icon="users" onClick={onOpenProfile}>Открыть профиль</Btn>
          </Card>
        </div>
      )}

      {data?.linked && (
        <>
          {/* Вкладки */}
          <div role="tablist" style={{ display: "flex", gap: 2, borderBottom: `1px solid ${t.border}`, padding: "0 20px", background: t.bgSidebar, flexShrink: 0, position: "relative", zIndex: 2, alignItems: "center" }}>
            {tabs.map((it) => {
              const a = it.id === tab;
              return (
                <button key={it.id} role="tab" aria-selected={a} type="button" onClick={() => { setTab(it.id); if (it.id === "season") loadSeason(); }}
                        style={{ display: "inline-flex", alignItems: "center", gap: 6, height: 38, padding: "0 12px", border: "none", cursor: "pointer", background: "transparent", color: a ? t.accent : t.textDim, fontFamily: t.ui, fontSize: 12, fontWeight: 650, letterSpacing: t.mono ? 0.5 : 0.2, textTransform: t.mono ? "uppercase" : "none", borderBottom: `2px solid ${a ? t.accent : "transparent"}`, marginBottom: -1 }}>
                  <Icon name={it.icon} size={14} style={{ verticalAlign: 0 }} />{it.label}
                  {it.badge != null && it.badge > 0 && <Pill t={t} color={a ? t.accent : t.bgPanel} ink={a ? t.accentInk : t.textDim}>{it.badge}</Pill>}
                </button>
              );
            })}
            <label title="Заставка при входе в Гандолиум" style={{ marginLeft: "auto", ...mono, display: "flex", alignItems: "center", gap: 6, color: t.textMuted, fontSize: 11, cursor: "pointer", userSelect: "none" }}>
              <input type="checkbox" checked={introOff} onChange={(e) => setIntroOff(e.target.checked)} style={{ accentColor: t.accent, width: 13, height: 13, cursor: "pointer" }} />отключить заставку
            </label>
          </div>

          <div style={{ flex: 1, display: "flex", minHeight: 0 }}>
            <div style={{ flex: 1, overflowY: "auto", padding: "14px 20px 24px", minWidth: 0 }}>
              {/* ЗАДАНИЯ */}
              {tab === "tasks" && (
                <>
                  {treeVisible && (
                    <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "8px 14px", marginBottom: 12, borderRadius: t.r.md, background: `linear-gradient(90deg, ${t.success}14, transparent)`, border: `1px solid ${t.success}44` }}>
                      <span style={{ fontSize: 20 }}><Emoji e="🎄" /></span>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ ...ui, fontSize: 12.5, fontWeight: 650, color: t.text }}>Ёлка сезона</div>
                        <div style={{ ...ui, fontSize: 11, color: t.textDim }}>{newYear ? "ёлки сгорели в новогоднюю ночь — «Ёлка года» стоит в архиве" : "наряжай игрушками за задания и газ, дари друзьям, 30–31 декабря — голосование «Ёлка года»"}</div>
                      </div>
                      <Btn t={t} kind="accentSoft" size="sm" icon="sparkle" onClick={() => setTab("tree")}>Моя ёлка</Btn>
                    </div>
                  )}
                  {data.theme === "nonut" && data.abstinence && <NonutDecor stats={data.abstinence} isNeo={t.mono} mono={mono} panelStyle={{ ...panel, marginBottom: 12 }} />}
                  {xmas && data.advent && <XmasDecor stats={data.advent} newYear={newYear} isNeo={t.mono} mono={mono} panelStyle={{ ...panel, marginBottom: 12 }} />}
                  <div style={{ display: "flex", gap: 5, flexWrap: "wrap", alignItems: "center" }}>
                    <Chip t={t} active={filter === "all"} onClick={() => setFilter("all")}>Все</Chip>
                    {groups.map((g) => (
                      <Chip key={g.key} t={t} active={filter === g.key} onClick={() => setFilter(g.key)} icon={g.blood ? "zap" : undefined} style={g.blood && filter !== g.key ? { color: t.danger } : undefined}>
                        {g.title.split(" ")[0]}<span style={{ ...mono, fontSize: 10, opacity: 0.8 }}>{g.blood ? g.list.length : `${doneCount(g.list)}/${g.list.length}`}</span>
                      </Chip>
                    ))}
                    <span style={{ marginLeft: "auto" }}><Chip t={t} icon="eye-off" active={hideDone} onClick={() => setHideDone((v) => !v)}>скрыть выполненные</Chip></span>
                  </div>
                  {groups.filter((g) => filter === "all" || filter === g.key).map((g) => {
                    const hasPool = !!g.pool?.length && g.pool.length > g.list.length;
                    const expanded = hasPool && !!pools[g.key as "daily" | "weekly"];
                    const rows = (expanded ? g.pool! : g.list).filter((q) => !hideDone || !q.done);
                    if (!rows.length && !g.list.length) return null;
                    return (
                      <div key={g.key} data-group={g.key}>
                        <GroupTitle t={t} text={g.title} count={g.blood ? `${g.list.length}` : `${doneCount(g.list)} / ${g.list.length}`} right={
                          <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                            <span style={{ ...mono, fontSize: 10.5, color: g.blood ? t.danger : t.textMuted }}>{g.blood ? "отрицательный газ · " : ""}{g.meta}</span>
                            {hasPool && <Chip t={t} icon={expanded ? "chevron-up" : "chevron-down"} onClick={() => setPools((p) => ({ ...p, [g.key]: !expanded }))}>{expanded ? "только ротация" : `весь пул (${g.pool!.length})`}</Chip>}
                          </span>
                        } />
                        <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 6 }}>
                          {rows.map((q) => <Task key={q.id} t={t} q={q} blood={g.blood} inactive={expanded && q.active === false} />)}
                        </div>
                        {!rows.length && <div style={{ ...ui, fontSize: 11.5, color: t.textMuted, padding: "4px 2px" }}>всё выполнено 🎉</div>}
                      </div>
                    );
                  })}
                  <p style={{ ...mono, color: t.textMuted, fontSize: 11, marginTop: 16 }}>📼 — нужен парс реплея (доезжает через пару минут после катки) · ещё есть 20 тайных пасхалок — открытые собираются в Коллекции</p>
                </>
              )}

              {/* СЕЗОН */}
              {tab === "season" && (
                <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) 300px", gap: 14 }}>
                  <div>
                    <GroupTitle t={t} text="Таблица сезона" count={seasonRows ? `${seasonRows.length} игроков` : ""} style={{ marginTop: 0 }} right={seasonError ? <span style={{ ...mono, fontSize: 10.5, color: t.danger }}>не обновилось — тыкни вкладку ещё раз</span> : <span style={{ ...mono, fontSize: 10.5, color: t.textMuted }}>финал в ночь на 1-е</span>} />
                    <div style={{ borderRadius: t.r.md, border: `1px solid ${t.border}`, overflow: "hidden" }}>
                      <div style={{ display: "grid", gridTemplateColumns: "32px 1fr auto 60px 48px 48px 84px", gap: 8, padding: "6px 12px", fontSize: 10, color: t.textMuted, ...mono, background: t.bgHeader, textTransform: "uppercase", letterSpacing: 0.5 }}>
                        <span>#</span><span>игрок</span><span>звание</span><span style={{ textAlign: "right" }}>✓</span><span style={{ textAlign: "right" }}>💀</span><span style={{ textAlign: "right" }}>ур.</span><span style={{ textAlign: "right" }}>газ</span>
                      </div>
                      {!seasonRows && !seasonError && <div style={{ ...mono, padding: 12, fontSize: 12, color: t.textMuted }}>Загружаю таблицу…</div>}
                      {seasonRows && !seasonRows.length && <div style={{ ...mono, padding: 12, fontSize: 12, color: t.textMuted }}>Пока никто не привязал Steam — таблица пустая</div>}
                      {seasonRows?.map(renderSeasonRow)}
                    </div>
                    <p style={{ ...mono, color: t.textMuted, fontSize: 11, marginTop: 10 }}>Клик по игроку — его полка трофеев. Финал в ночь на 1-е число: карточка-подиум в чат, топ-3 получают рамки навсегда, чемпион — титул месяца.</p>
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                    <PrizeCard t={t} isAdmin={!!currentUser.is_admin} refreshTick={prizeTick} />
                    <Card t={t}>
                      <div style={{ ...ui, fontSize: 11, fontWeight: 700, color: t.textDim, textTransform: "uppercase", letterSpacing: 0.8, marginBottom: 6 }}>{v2Label(t, "Архив сезонов")}</div>
                      {archiveError && <div style={{ ...mono, fontSize: 11, color: t.danger }}>не загрузился — <span style={{ cursor: "pointer", textDecoration: "underline" }} onClick={loadArchive}>ещё раз</span></div>}
                      {!archive && !archiveError && <div style={{ ...mono, fontSize: 11, color: t.textMuted }}>загружаю…</div>}
                      {archive && !archive.length && <div style={{ ...ui, fontSize: 11.5, color: t.textMuted }}>Первый сезон ещё не закрыт — финал случается сам в ночь на 1-е 🏁</div>}
                      {archive?.map((arc, i) => {
                        const champ = arc.rows.find((r) => r.place === 1);
                        const open = openArchive === arc.season;
                        return (
                          <div key={arc.season} style={{ borderTop: i ? `1px solid ${t.border}` : "none" }}>
                            <div className="v2-row" onClick={() => setOpenArchive(open ? null : arc.season)} style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 0", fontSize: 11.5, ...ui, cursor: "pointer" }}>
                              <Icon name={open ? "chevron-down" : "chevron-right"} size={12} style={{ color: t.textMuted, verticalAlign: 0 }} />
                              <span style={{ flex: 1, color: t.text }}>{arc.season_name} {arc.season.slice(0, 4)}</span>
                              <span style={{ color: t.textDim, fontSize: 10.5, ...mono }}>🏆 {champ?.username ?? "—"}</span>
                            </div>
                            {open && arc.rows.map((r) => (
                              <div key={r.user_id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "3px 0 3px 20px", fontSize: 11.5, ...ui, background: r.user_id === currentUser.id ? t.accentSoft : "transparent" }}>
                                <span style={{ ...mono, fontWeight: 800, width: 18, color: r.place === 1 ? t.gold : r.place === 2 ? "#c0c6cf" : r.place === 3 ? "#cd7f32" : t.textMuted }}>{r.place}</span>
                                <span style={{ flex: 1, color: t.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.username}{r.user_id === currentUser.id ? " (ты)" : ""}</span>
                                <span style={{ ...mono, fontSize: 10.5, color: t.textMuted }}>ур.{r.level}</span>
                                <span style={{ ...mono, fontSize: 11.5, fontWeight: 700, color: t.gas }}>{r.gas}</span>
                              </div>
                            ))}
                          </div>
                        );
                      })}
                    </Card>
                  </div>
                </div>
              )}

              {tab === "bets" && <BetsSection t={t} refreshTick={betsTick} currentUserId={currentUser.id} />}

              {/* КОЛЛЕКЦИЯ */}
              {tab === "collection" && (
                <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)", gap: 14 }}>
                  <div style={{ minWidth: 0 }}>
                    <GroupTitle t={t} text="Трофеи" count={`${data.trophies?.length ?? 0} за всё время`} style={{ marginTop: 0 }} />
                    {!data.trophies?.length ? <div style={{ ...ui, fontSize: 12, color: t.textMuted }}>Пока пусто. Иди катай — газ сам себя не заработает ⛽</div> : (
                      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 6 }}>
                        {data.trophies.map((tr, i) => {
                          const secret = tr.cat === "secret"; const bad = tr.cat === "anti";
                          const color = bad ? t.danger : secret ? t.gold : t.accent;
                          return (
                            <div key={i} title={tr.desc} style={{ padding: "10px 8px", borderRadius: t.r.md, background: t.bgCard, border: `1px solid ${secret ? t.gold + "66" : t.border}`, textAlign: "center", position: "relative", minWidth: 0 }}>
                              <Corners t={t} color={secret ? t.gold : t.border} size={6} />
                              <div style={{ width: 34, height: 34, margin: "0 auto 6px", borderRadius: t.mono ? 0 : "50%", background: secret ? t.gold : bad ? t.danger + "22" : t.accentSoft, display: "flex", alignItems: "center", justifyContent: "center", color: secret ? "#1a1200" : color }}>
                                {bad ? <Emoji e="💀" /> : secret ? <Icon name="unlock" size={16} style={{ verticalAlign: 0 }} /> : tr.cat === "team" ? <Emoji e="🤝" /> : <Icon name="trophy" size={16} style={{ verticalAlign: 0 }} />}
                              </div>
                              <div style={{ ...ui, fontSize: 11, fontWeight: 600, color: bad ? t.danger : secret ? t.gold : t.text, lineHeight: 1.3 }}>{tr.name}</div>
                              {tr.title && <div style={{ ...mono, fontSize: 9.5, color: t.gold, marginTop: 2 }}>титул «{tr.title}»</div>}
                              <div style={{ ...mono, fontSize: 9.5, color: t.textMuted, marginTop: 2 }}>{secret ? "тайный · " : ""}{new Date(tr.completed_at).toLocaleDateString("ru-RU", { day: "numeric", month: "short" })} · {tr.gas < 0 ? "" : "+"}{tr.gas} ⛽</div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                    <GroupTitle t={t} text="Бинго тайных" count={data.bingo ? `${data.bingo.filter((c) => c.open).length} / ${data.bingo.length}` : "—"} />
                    {!data.bingo ? <div style={{ ...ui, fontSize: 12, color: t.textMuted }}>Сервер ещё не обновлён — клетки появятся после деплоя</div> : (
                      <div style={{ display: "grid", gridTemplateColumns: "repeat(5, minmax(0, 1fr))", gap: 4 }}>
                        {data.bingo.map((b) => (
                          <div key={b.id} title={b.open ? `${b.name}: ${b.desc}` : "Тайное — узнаешь, когда триггернёшь"} style={{ aspectRatio: "1.4", borderRadius: t.r.sm, background: b.open ? t.gold + "1a" : t.bgPanel, border: `1px solid ${b.open ? t.gold + "88" : t.border}`, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 2, color: b.open ? t.gold : t.textMuted, padding: 4, textAlign: "center", minWidth: 0 }}>
                            {b.open ? <><span style={{ ...ui, fontSize: 9.5, fontWeight: 600, lineHeight: 1.2, overflow: "hidden" }}>{b.name}</span><span style={{ ...mono, fontSize: 9 }}>+{b.gas}</span></> : <><Icon name="lock" size={11} style={{ verticalAlign: 0 }} /><span style={{ ...mono, fontSize: 9 }}>#{b.num}</span></>}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <GroupTitle t={t} text="Косметика" count={`ур. ${data.cosmetics?.max_level ?? 0} / ${data.cosmetics?.level_cap ?? 30}`} style={{ marginTop: 0 }} />
                    <Card t={t} color={t.gas} style={{ marginBottom: 8 }}>
                      <div style={{ ...mono, fontSize: 10.5, color: t.textMuted, marginBottom: 6 }}>{v2Label(t, "ПРЕВЬЮ В ЧАТЕ")}</div>
                      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                        <V2Avatar t={t} name={currentUser.username} url={currentUser.avatar_url} size={34} frame={currentUser.comp_frame ? "#c6ff3d" : null} />
                        <div style={{ minWidth: 0 }}>
                          <Nick t={t} name={currentUser.username} user={currentUser} size={13} withLevel withTitle />
                          <div style={{ marginTop: 10, display: "inline-block", padding: "5px 10px", background: t.mine, color: t.mineInk, borderRadius: t.r.bubble, fontSize: 12, fontFamily: "var(--font-sans)", ...bubbleStyle(currentUser) }}>так выглядит твоё сообщение</div>
                        </div>
                      </div>
                    </Card>
                    {data.cosmetics && <div className="v2-cosmetics"><CosmeticsTab isNeo={t.mono} cos={data.cosmetics} onSaved={() => { /* profile_updated обновит шапку; перечитать /me */ }} /></div>}
                  </div>
                </div>
              )}

              {tab === "tree" && <XmasTreeTab isNeo={t.mono} mono={mono} panelStyle={panel} myId={currentUser.id} />}
            </div>

            {/* Колонка «Сегодня» — только у заданий */}
            {tab === "tasks" && (
              <aside style={{ width: 250, borderLeft: `1px solid ${t.border}`, background: t.bgSidebar, overflowY: "auto", padding: 12, display: "flex", flexDirection: "column", gap: 10, flexShrink: 0 }}>
                <div>
                  <div style={{ ...ui, fontSize: 11, fontWeight: 700, color: t.textDim, textTransform: "uppercase", letterSpacing: 0.8, marginBottom: 6 }}>{v2Label(t, "Сегодня")} <span style={{ color: t.textMuted, ...mono }}>{doneCount(data.daily || [])}/{(data.daily || []).length}</span></div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>{(data.daily || []).map((q) => <Task key={q.id} t={t} q={q} compact />)}</div>
                  <div style={{ ...mono, fontSize: 10.5, color: t.textMuted, marginTop: 6 }}>ротация через {fmtLeft(resetLeft)}</div>
                </div>
                <PrizeCard t={t} isAdmin={!!currentUser.is_admin} refreshTick={prizeTick} compact />
                <Card t={t}>
                  <div style={{ ...ui, fontSize: 11, fontWeight: 700, color: t.textDim, textTransform: "uppercase", letterSpacing: 0.8, marginBottom: 6 }}>{v2Label(t, "Недельные")} <span style={{ color: t.textMuted, ...mono }}>{doneCount(data.weekly || [])}/{(data.weekly || []).length}</span></div>
                  {(data.weekly || []).map((q) => (
                    <div key={q.id} style={{ display: "flex", alignItems: "center", gap: 6, padding: "3px 0", fontSize: 11.5, ...ui, color: q.done ? t.textMuted : t.text, textDecoration: q.done ? "line-through" : "none" }}>
                      <Icon name={q.done ? "check" : "clock"} size={11} style={{ color: q.done ? t.success : t.textMuted, verticalAlign: 0 }} />
                      <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{q.name}</span>
                      <span style={{ ...mono, fontSize: 10, color: t.gas }}>+{q.gas}</span>
                    </div>
                  ))}
                </Card>
              </aside>
            )}
          </div>
        </>
      )}
    </div>
  );
}

// ── СТАВКИ (V2GBets): кошелёк + конструктор слева, открытые и история справа ──
function BetsSection({ t, refreshTick, currentUserId }: { t: V2Theme; refreshTick: number; currentUserId: number }) {
  const { ov, loadErr, targetId, setTargetId, market, setMarket, setSide, streakLen, setStreakLen, stake, setStake, busy, placeErr, placedOk, setPlacedOk, target, onSelf, sides, effSide, cap, mult, lineText, canAllIn, place } = useBetsLogic(refreshTick);
  const ui: React.CSSProperties = { fontFamily: t.ui };
  const mono: React.CSSProperties = { fontFamily: t.monoFont };
  if (loadErr) return <div style={{ ...ui, color: t.danger, fontSize: 12 }}>Не удалось загрузить ставки — тыкни вкладку ещё раз</div>;
  if (!ov) return <div style={{ ...mono, color: t.textMuted, fontSize: 12 }}>Загружаю ставки…</div>;
  const stakeNum = Math.round(Number(stake) || 0);
  const outcome = (b: BetOut) => b.status === "won" ? { text: `+${b.payout - b.stake}`, color: t.success } : b.status === "lost" ? { text: `−${b.stake}`, color: t.danger } : b.status === "refunded" ? { text: "возврат", color: t.textMuted } : { text: "…", color: t.textMuted };
  const betRow = (b: BetOut, showOutcome: boolean) => (
    <div key={b.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 12px", marginBottom: 6, borderRadius: t.r.md, background: t.bgCard, border: `1px solid ${b.bettor_id === currentUserId ? t.accent + "55" : t.border}` }}>
      <V2Avatar t={t} name={b.bettor} size={26} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ ...ui, fontSize: 12.5, color: t.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}><b>{b.bettor_id === currentUserId ? "ты" : b.bettor}</b> → {b.target_id === b.bettor_id ? "себя" : b.target}: {b.label}</div>
        <div style={{ ...mono, fontSize: 10.5, color: t.textMuted }}>{b.market === "streak" && b.status === "open" ? `серия ${b.progress}/${b.line}` : b.status === "open" ? "ждёт катку" : b.status}{b.pending_parse ? " · 📼 ждёт парс" : ""}</div>
      </div>
      {showOutcome ? <span style={{ ...mono, fontSize: 12.5, fontWeight: 800, color: outcome(b).color, whiteSpace: "nowrap" }}>{outcome(b).text}</span>
        : <span style={{ ...mono, fontSize: 13, fontWeight: 700, color: t.gas, whiteSpace: "nowrap" }}>{b.stake} ⛽</span>}
    </div>
  );
  return (
    <div style={{ display: "grid", gridTemplateColumns: "300px minmax(0, 1fr)", gap: 14 }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <Card t={t} color={t.gas}>
          <div style={{ ...mono, fontSize: 10.5, color: t.textMuted, textTransform: "uppercase", letterSpacing: 0.6 }}>{v2Label(t, "Кошелёк")}</div>
          <div style={{ ...mono, fontSize: 26, fontWeight: 800, color: t.gas, lineHeight: 1.2 }}>{ov.my_gas} ⛽</div>
          <div style={{ ...ui, fontSize: 11, color: t.textDim }}>в ставках: {ov.open.filter((b) => b.bettor_id === currentUserId).reduce((a, b) => a + b.stake, 0)} ⛽ · ставка от {ov.stake_min} до {ov.stake_max}</div>
        </Card>
        <Card t={t}>
          <div style={{ ...ui, fontSize: 11, fontWeight: 700, color: t.textDim, textTransform: "uppercase", letterSpacing: 0.8, marginBottom: 8 }}>{v2Label(t, "Новая ставка")}</div>
          {!ov.linked ? <div style={{ ...ui, fontSize: 12, color: t.textMuted }}>Ставки — только для привязанных к Dota (Профиль → DOTA 2). Смотреть чужие можно и так →</div> : (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>
                {ov.targets.map((tg) => <Chip key={tg.user_id} t={t} active={targetId === tg.user_id} onClick={() => { setTargetId(tg.user_id); setPlacedOk(""); }}>{tg.is_me ? "на себя 💪" : tg.username}</Chip>)}
              </div>
              {target && (
                <>
                  <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                    {BET_MARKETS.map((m) => (
                      <div key={m.key} onClick={() => { setMarket(m.key); setPlacedOk(""); }} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "6px 10px", borderRadius: t.r.sm, background: market === m.key ? t.accentSoft : t.bgPanel, border: `1px solid ${market === m.key ? t.accent + "66" : t.border}`, cursor: "pointer", fontSize: 12, ...ui }}>
                        <span style={{ color: market === m.key ? t.accent : t.text }}>{m.name.charAt(0) + m.name.slice(1).toLowerCase()}</span>
                        <span style={{ ...mono, color: t.textDim, fontSize: 11 }}>×{m.key === "streak" ? `2^${streakLen}` : 2}</span>
                      </div>
                    ))}
                  </div>
                  <div style={{ display: "flex", gap: 5, flexWrap: "wrap", alignItems: "center" }}>
                    {market === "streak" ? [2, 3, 5].map((k) => <Chip key={k} t={t} active={streakLen === k} onClick={() => setStreakLen(k)}>{k} подряд ×{2 ** k}</Chip>)
                      : sides.map(([k, label]) => <Chip key={k} t={t} active={effSide === k} onClick={() => setSide(k)}>{label}</Chip>)}
                  </div>
                  <div style={{ ...mono, fontSize: 10.5, color: t.textMuted }}>{lineText}</div>
                  <div style={{ display: "flex", gap: 5, alignItems: "center", flexWrap: "wrap" }}>
                    {[ov.stake_min, 50, 100, cap].filter((v, i, a) => v > 0 && v <= cap && a.indexOf(v) === i).map((v) => <Chip key={v} t={t} active={stakeNum === v} onClick={() => setStake(String(v))}>{v}</Chip>)}
                    <input type="number" min={ov.stake_min} max={cap} value={stake} onChange={(e) => setStake(e.target.value)} style={{ width: 64, padding: "4px 8px", background: t.bgInput, color: t.text, border: `1px solid ${t.border}`, borderRadius: t.r.sm, fontSize: 12, ...mono, outline: "none" }} />
                    {market !== "streak" && <span style={{ marginLeft: "auto" }}><Chip t={t} icon="zap" style={{ color: t.danger, borderColor: t.danger + "66", opacity: canAllIn ? 1 : 0.5 }} onClick={() => canAllIn && place(true)}>ВА-БАНК</Chip></span>}
                  </div>
                  <Btn t={t} kind="primary" style={{ width: "100%" }} disabled={busy || stakeNum < ov.stake_min || stakeNum > cap} onClick={() => place(false)}>Поставить {stakeNum} ⛽ · выигрыш {stakeNum * mult}</Btn>
                  {onSelf && <div style={{ ...ui, fontSize: 10.5, color: t.textMuted }}>На себя — только «за успех»: селф-челлендж. Руин не оплачивается 🙂</div>}
                  {placeErr && <div style={{ ...ui, color: t.danger, fontSize: 11.5 }}>{placeErr}</div>}
                  {placedOk && <div style={{ ...ui, color: t.success, fontSize: 11.5 }}>{placedOk}</div>}
                </>
              )}
              <div style={{ ...ui, fontSize: 10.5, color: t.textMuted }}>Газ списывается сразу. Рассудит поллер по следующей рейтинговой катке; сам в катке цели — ставка аннулируется. Нет катки за 24 ч (стрик — 7 дней) — газ вернётся.</div>
            </div>
          )}
        </Card>
      </div>
      <div style={{ minWidth: 0 }}>
        <GroupTitle t={t} text="Открытые ставки" count={ov.open.length} style={{ marginTop: 0 }} />
        {!ov.open.length ? <div style={{ ...ui, fontSize: 12, color: t.textMuted }}>Пока тихо — стол ждёт смелых ⛽</div> : ov.open.map((b) => betRow(b, false))}
        <GroupTitle t={t} text="Моя история" count={ov.my_recent.length} />
        {!ov.my_recent.length ? <div style={{ ...ui, fontSize: 12, color: t.textMuted }}>История пуста — сделай первую ставку</div> : ov.my_recent.map((b) => betRow(b, true))}
      </div>
    </div>
  );
}
