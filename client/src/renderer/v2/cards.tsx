import React, { useEffect, useState } from "react";
import Icon, { Gas } from "../components/Icon";
import { Emoji } from "../components/Emoji";
import { wsService } from "../services/ws";
import { notesApi, pollsApi, PollOut, UserOut } from "../services/api";
import { V2Theme, v2Label } from "./theme";
import { Btn, Corners, Nick, V2Avatar } from "./primitives";

// Служебные карточки переписки v2 — ВСЕГДА нейтральный блок на фоне
// bgCard с цветной полосой слева, вне пузыря (макет v2/chat.jsx, V2Card):
// в классике карточка жила внутри цветного пузыря своего сообщения и
// читалась хуже, чем в чужом (жалоба из списка «что не нравится»).
// Логика (созыв, опрос, напоминание) — та же, что в ChatArea.tsx.

const GOLD = "#ffd24a";

export function isCardMessage(content: string | null | undefined, isNotes: boolean): boolean {
  if (!content) return false;
  return /^\/poll \d+$/.test(content) || /^\/poker_table \d+$/.test(content) || content === "/dota_call"
    || content.startsWith("/quest_card ") || (isNotes && content.startsWith("/reminder "))
    || /^\/call_record (completed|missed|declined|cancelled)\|\d+\|\d+\|\d+$/.test(content);
}

export function CardFrame({ t, color, title, right, children, onClick, width = 460, dense }: {
  t: V2Theme; color: string; title: React.ReactNode; right?: React.ReactNode; children: React.ReactNode;
  onClick?: () => void; width?: number; dense?: boolean;
}) {
  return (
    <div style={{ display: "flex", justifyContent: "center", padding: dense ? "6px 12px" : "6px 24px" }}>
      <div
        onClick={onClick}
        title={onClick ? "Открыть Гандолиум" : undefined}
        style={{ width: dense ? "100%" : width, maxWidth: "100%", borderRadius: t.r.lg, background: t.bgCard, border: `1px solid ${color}44`, position: "relative", overflow: "hidden", cursor: onClick ? "pointer" : "default" }}
      >
        <Corners t={t} color={color} size={8} />
        <div aria-hidden="true" style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: 3, background: color }} />
        <div style={{ padding: "10px 14px 10px 18px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
            <span style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: 0.6, color, fontFamily: t.monoFont, textTransform: "uppercase", display: "inline-flex", alignItems: "center", gap: 5 }}>{title}</span>
            {right && <span style={{ marginLeft: "auto", fontSize: 10, color: t.textMuted, fontFamily: t.monoFont }}>{right}</span>}
          </div>
          {children}
        </div>
      </div>
    </div>
  );
}

const openCompendium = () => window.dispatchEvent(new CustomEvent("set-app-mode", { detail: { mode: "compendium" } }));

// Карточка Гандолиума: задание / анти / командное / итоги недели / ставки /
// финал сезона. Те же поля payload, что в QuestCardMsg.
export function V2QuestCard({ t, payload, senderName, avatarUrl, time, dense }: { t: V2Theme; payload: any; senderName: string; avatarUrl?: string | null; time: string; dense?: boolean }) {
  const kind: string = payload.kind || "quest";
  const special: string | undefined = payload.special;
  const isAnti = kind === "anti";
  const isTeam = kind === "team";
  const items: Array<{ name: string; gas: number; title?: string; cat?: string }> = payload.items || [];
  const secretCount = items.filter((it) => it.cat === "secret").length;
  const hasSecret = secretCount > 0;
  const mono: React.CSSProperties = { fontFamily: t.monoFont };
  const ui: React.CSSProperties = { fontFamily: t.ui };

  if (kind === "week_recap") {
    const topGas: Array<{ username: string; gas: number }> = payload.top_gas || [];
    const winrate: Array<{ username: string; wins: number; games: number; pct: number }> = payload.winrate || [];
    const grammar: { username: string; errors: number } | null = payload.grammar || null;
    const medals = ["🥇", "🥈", "🥉"];
    return (
      <CardFrame t={t} color={t.gas} title={<>📅 Итоги недели</>} right={payload.week_label || time} onClick={openCompendium} dense={dense}>
        {topGas.map((r, i) => (
          <div key={i} style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "baseline", padding: "2px 0" }}>
            <span style={{ ...ui, fontSize: 13, fontWeight: 650, color: t.text }}>{medals[i] || `${i + 1}.`} {r.username}</span>
            <span style={{ ...mono, fontSize: 12.5, fontWeight: 800, color: t.gas, whiteSpace: "nowrap" }}>+{r.gas} <Gas size={12} /></span>
          </div>
        ))}
        {winrate.length > 0 && <div style={{ ...mono, fontSize: 11, color: t.textMuted, marginTop: 6 }}>🎯 Винрейт: {winrate.map((w) => `${w.username} ${w.pct}% (${w.wins}/${w.games})`).join(" · ")}</div>}
        {grammar && <div style={{ ...mono, fontSize: 11, color: t.textMuted, marginTop: 3 }}>📖 Граммар-наци недели: <b style={{ color: t.text }}>{grammar.username}</b> — {grammar.errors} очепяток</div>}
      </CardFrame>
    );
  }
  if (kind === "bet_result") {
    const m = payload.match || {};
    const bets: Array<{ bettor: string; label: string; outcome: string; delta: number; stake: number }> = payload.items || [];
    return (
      <CardFrame t={t} color={t.gas} title={<>🎲 Ставки рассужены</>} right={time} onClick={openCompendium} dense={dense}>
        <div style={{ ...mono, color: t.textMuted, fontSize: 11.5, marginBottom: 6 }}>катка {payload.target}: {m.is_win ? "победа" : "поражение"} · {m.kills}/{m.deaths}/{m.assists}</div>
        {bets.map((it, i) => (
          <div key={i} style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "baseline", padding: "2px 0" }}>
            <span style={{ ...ui, fontSize: 12.5, fontWeight: 600, color: t.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{it.bettor}: {it.label}</span>
            <span style={{ ...mono, fontSize: 12, fontWeight: 800, whiteSpace: "nowrap", color: it.outcome === "won" ? t.success : it.outcome === "lost" ? t.danger : t.textMuted }}>
              {it.outcome === "won" ? <>+{it.delta} <Gas size={11} /></> : it.outcome === "lost" ? <>−{it.stake} <Gas size={11} /></> : "возврат"}
            </span>
          </div>
        ))}
      </CardFrame>
    );
  }
  if (kind === "season_final") {
    const podium: Array<{ place: number; username: string; gas: number; level: number }> = payload.podium || [];
    const medals: Record<number, string> = { 1: "🥇", 2: "🥈", 3: "🥉" };
    const placeColor = (place: number) => place === 1 ? GOLD : place === 2 ? "#c0c6cf" : "#cd7f32";
    const theme = payload.theme === "halloween" ? " 🎃" : payload.theme === "nonut" ? " 🍆" : payload.theme === "xmas" ? " 🎄" : payload.theme === "newyear" ? " 🎆" : "";
    return (
      <CardFrame t={t} color={GOLD} title={<>🏆 Итоги сезона{theme}</>} right={time} onClick={openCompendium} dense={dense}>
        <div style={{ ...mono, color: t.textMuted, fontSize: 11.5, marginBottom: 6 }}>Сезон {payload.season_name || payload.season} закрыт · игроков: {payload.players ?? podium.length}</div>
        {podium.map((p) => (
          <div key={p.place} style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "baseline", padding: "2px 0" }}>
            <span style={{ ...ui, fontSize: p.place === 1 ? 14 : 13, fontWeight: 700, color: placeColor(p.place) }}>
              {medals[p.place] || p.place} {p.username}
              {p.place === 1 && <span style={{ ...mono, color: GOLD, fontSize: 10.5, marginLeft: 6, fontWeight: 500 }}>титул «Чемпион {payload.season_name || ""}»</span>}
            </span>
            <span style={{ ...mono, fontSize: 12.5, fontWeight: 800, color: t.gas, whiteSpace: "nowrap" }}>{p.gas} <Gas size={12} /> · ур. {p.level}</span>
          </div>
        ))}
        {payload.prize?.title && <div style={{ ...ui, fontSize: 12.5, marginTop: 6, color: GOLD, fontWeight: 700 }}>🎁 Приз сезона: {payload.prize.title} <span style={{ fontWeight: 500, color: t.textMuted }}>— достаётся {payload.prize.winner}</span></div>}
      </CardFrame>
    );
  }

  const color = special === "rampage" || isAnti ? t.danger : special === "fullstack" || hasSecret ? GOLD : t.gas;
  const header: React.ReactNode = special === "rampage" ? "🚨 Рампага!!!"
    : special === "fullstack" ? "🏆 Стак победил"
    : isAnti ? "💀 Анти-ачивка"
    : isTeam ? "🤝 Командное"
    : hasSecret && secretCount === items.length ? <><Icon name="unlock" size={12} style={{ verticalAlign: 0 }} />Тайное открыто</>
    : <><Gas size={12} />Гандолиум</>;
  const who = isTeam ? (payload.who || payload.names || []).join(" + ") : (payload.username || senderName);
  const totalGas = items.reduce((a, it) => a + (it.gas || 0), 0);
  return (
    <CardFrame t={t} color={color} title={header} right={time} onClick={openCompendium} dense={dense}>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
        <V2Avatar t={t} name={who || "?"} url={isTeam ? null : avatarUrl} size={34} />
        <div style={{ flex: 1, minWidth: 0 }}>
          {items.map((it, i) => {
            const secret = it.cat === "secret";
            return (
              <div key={i} style={{ ...ui, fontSize: 13, color: t.text, padding: "1px 0" }}>
                {i === 0 && <strong>{who}</strong>}{i === 0 ? (isAnti ? " получил " : " выполнил ") : ""}
                <span style={{ color: secret ? GOLD : t.text, fontWeight: i === 0 ? 400 : 500 }}>{secret && <Icon name="unlock" size={11} style={{ verticalAlign: 0, marginRight: 3 }} />}«{it.name}»</span>
                {it.title && <span style={{ ...mono, color: GOLD, fontSize: 10.5, marginLeft: 6 }}>титул «{it.title}»</span>}
                {items.length > 1 && <span style={{ ...mono, color: it.gas < 0 ? t.danger : t.gas, fontSize: 11, marginLeft: 6 }}>{it.gas < 0 ? "" : "+"}{it.gas}</span>}
              </div>
            );
          })}
          {(payload.new_level || payload.gas_total != null) && (
            <div style={{ ...mono, fontSize: 10.5, color: t.textMuted, marginTop: 3, display: "flex", gap: 10 }}>
              {payload.new_level && <span style={{ color: t.accent, fontWeight: 700 }}>🆙 уровень {payload.new_level}</span>}
              {payload.gas_total != null && <span>всего {payload.gas_total} ⛽ · ур. {payload.level}</span>}
            </div>
          )}
        </div>
        <span style={{ ...mono, fontSize: 15, fontWeight: 800, color: totalGas < 0 ? t.danger : color, whiteSpace: "nowrap" }}>{totalGas < 0 ? "" : "+"}{totalGas} <Gas size={13} /></span>
      </div>
    </CardFrame>
  );
}

export function V2PollCard({ t, poll, pollId, chatId, canModerate, currentUserId, onNeedLoad, onChanged, members, time, dense }: {
  t: V2Theme; poll?: PollOut; pollId: number; chatId: number; canModerate: boolean; currentUserId: number;
  onNeedLoad: (id: number) => void; onChanged: (p: PollOut) => void; members: UserOut[]; time: string; dense?: boolean;
}) {
  const [addOpen, setAddOpen] = useState(false);
  const [addText, setAddText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [showVoters, setShowVoters] = useState(false);
  useEffect(() => { if (!poll) onNeedLoad(pollId); }, [pollId, !!poll]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!poll || poll.chat_id !== chatId) return <span style={{ fontFamily: t.monoFont, fontSize: 12, color: t.textMuted, padding: "4px 24px", display: "block" }}>{`/poll ${pollId}`}</span>;
  const total = Math.max(1, ...poll.options.map((o) => o.votes));
  const votedMine = (o: { voter_ids?: number[]; mine: boolean }) => o.voter_ids ? o.voter_ids.includes(currentUserId) : o.mine;
  const act = async (fn: () => Promise<{ data: PollOut }>): Promise<boolean> => {
    if (busy) return false;
    setBusy(true); setErr("");
    try { const res = await fn(); onChanged(res.data); return true; }
    catch (e: any) { setErr(e.response?.data?.detail || "Не получилось"); return false; }
    finally { setBusy(false); }
  };
  const nameOf = (id: number) => members.find((m) => m.id === id);
  return (
    <CardFrame t={t} color={t.accent} title={<><Icon name="poll" size={12} style={{ verticalAlign: 0 }} />Опрос · {poll.creator}</>} right={`${poll.closed ? "завершён · " : poll.allow_multi ? "несколько · " : "один ответ · "}${poll.total_voters} голос${poll.total_voters === 1 ? "" : poll.total_voters < 5 ? "а" : "ов"}`} dense={dense}>
      <div style={{ fontSize: 14, fontWeight: 650, color: t.text, marginBottom: 8, fontFamily: t.ui }}>{poll.question}</div>
      {poll.options.map((o) => {
        const me = votedMine(o);
        const pct = Math.round((o.votes / total) * 100) || 0;
        return (
          <div key={o.id} onClick={() => !poll.closed && act(() => pollsApi.vote(poll.id, o.id))}
               style={{ position: "relative", marginBottom: 6, borderRadius: t.r.md, overflow: "hidden", border: `1px solid ${me ? t.accent + "66" : t.border}`, cursor: poll.closed ? "default" : "pointer", opacity: busy ? 0.7 : 1 }}>
            <div aria-hidden="true" style={{ position: "absolute", inset: 0, width: `${pct}%`, background: me ? t.accentSoft : t.bgPanel, transition: "width .25s" }} />
            <div style={{ position: "relative", display: "flex", alignItems: "center", gap: 8, padding: "7px 10px" }}>
              <span style={{ width: 14, height: 14, borderRadius: t.mono ? 0 : "50%", border: `1.5px solid ${me ? t.accent : t.textMuted}`, background: me ? t.accent : "transparent", display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>{me && <Icon name="check" size={9} strokeWidth={3} style={{ color: t.accentInk, verticalAlign: 0 }} />}</span>
              <span style={{ flex: 1, fontSize: 12.5, color: t.text, fontFamily: t.ui }}>{o.text}{o.author && <span style={{ color: t.textMuted, fontSize: 10.5 }}> · от {o.author}</span>}</span>
              {showVoters && o.voter_ids && <span style={{ display: "flex" }}>{o.voter_ids.slice(0, 4).map((id, j) => { const u = nameOf(id); return <span key={id} style={{ marginLeft: j ? -6 : 0 }}><V2Avatar t={t} name={u?.username || "?"} url={u?.avatar_url} size={16} /></span>; })}</span>}
              <span style={{ fontSize: 11, color: t.textDim, fontFamily: t.monoFont, width: 36, textAlign: "right" }}>{o.votes}</span>
            </div>
          </div>
        );
      })}
      {!poll.closed && poll.allow_add && (addOpen ? (
        <form onSubmit={(e) => { e.preventDefault(); const v = addText.trim(); if (!v) return; act(() => pollsApi.addOption(poll.id, v)).then((ok) => { if (ok) { setAddText(""); setAddOpen(false); } }); }} style={{ display: "flex", gap: 6, marginTop: 6 }}>
          <input autoFocus value={addText} onChange={(e) => setAddText(e.target.value)} placeholder="Свой вариант…" maxLength={100}
                 style={{ flex: 1, padding: "5px 8px", fontSize: 12.5, background: t.bgInput, color: t.text, border: `1px solid ${t.border}`, borderRadius: t.r.sm, fontFamily: t.ui, outline: "none" }} />
          <Btn t={t} kind="primary" size="sm" onClick={() => {}} disabled={busy}>OK</Btn>
        </form>
      ) : null)}
      <div style={{ display: "flex", gap: 8, marginTop: 6, alignItems: "center" }}>
        {!poll.closed && poll.allow_add && !addOpen && <Btn t={t} kind="ghost" size="sm" icon="plus" onClick={() => setAddOpen(true)}>Свой вариант</Btn>}
        <Btn t={t} kind="ghost" size="sm" icon="users" onClick={() => setShowVoters((v) => !v)} active={showVoters}>Кто голосовал</Btn>
        {!poll.closed && (poll.created_by === currentUserId || canModerate) && <span style={{ marginLeft: "auto" }}><Btn t={t} kind="ghost" size="sm" color={t.danger} onClick={() => act(() => pollsApi.close(poll.id))}>Закрыть опрос</Btn></span>}
      </div>
      {err && <div style={{ color: t.danger, fontSize: 11, marginTop: 4, fontFamily: t.ui }}>{err}</div>}
      <span style={{ display: "none" }}>{time}</span>
    </CardFrame>
  );
}

export function V2DotaCard({ t, msgId, chatId, senderName, ready, myId, gold, members, time, dense }: {
  t: V2Theme; msgId: number; chatId: number; senderName: string; ready: Array<{ user_id: number; username: string }>; myId: number; gold?: boolean; members: UserOut[]; time: string; dense?: boolean;
}) {
  useEffect(() => { wsService.send({ type: "dota_ready_request", chat_id: chatId, message_id: msgId }); }, [msgId, chatId]);
  const iAmReady = ready.some((r) => r.user_id === myId);
  const waiting = members.filter((m) => !ready.some((r) => r.user_id === m.id));
  const play = () => {
    wsService.send({ type: "dota_ready", chat_id: chatId, message_id: msgId });
    const url = "steam://rungameid/570";
    const electron = (window as any).electron;
    if (electron?.openExternal) electron.openExternal(url); else window.location.href = url;
  };
  const color = gold ? GOLD : t.danger;
  return (
    <CardFrame t={t} color={color} title={<>{gold ? <Emoji e="👑" /> : <Icon name="swords" size={12} style={{ verticalAlign: 0 }} />}Созыв в Доту</>} right={time} dense={dense}>
      <div style={{ fontSize: 14, fontWeight: 650, color: t.text, fontFamily: t.ui, marginBottom: 8 }}>Газуем в дотан <span style={{ fontWeight: 400, color: t.textDim }}>· {senderName} зовёт катку</span></div>
      <div style={{ display: "flex", gap: 14, marginBottom: 10 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 10.5, color: t.success, fontFamily: t.monoFont, marginBottom: 4 }}>ГОТОВЫ · {ready.length}</div>
          {ready.map((r) => { const u = members.find((m) => m.id === r.user_id); return <div key={r.user_id} style={{ display: "flex", alignItems: "center", gap: 6, padding: "2px 0" }}><Icon name="check" size={12} style={{ color: t.success, verticalAlign: 0 }} /><Nick t={t} name={r.user_id === myId ? "ты" : r.username} user={u} size={12} /></div>; })}
          {ready.length === 0 && <div style={{ fontSize: 11.5, color: t.textMuted, fontFamily: t.ui }}>пока никого</div>}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 10.5, color: t.textMuted, fontFamily: t.monoFont, marginBottom: 4 }}>ЖДЁМ · {waiting.length}</div>
          {waiting.slice(0, 6).map((u) => <div key={u.id} style={{ display: "flex", alignItems: "center", gap: 6, padding: "2px 0", opacity: 0.6 }}><Icon name="clock" size={12} style={{ color: t.textMuted, verticalAlign: 0 }} /><Nick t={t} name={u.id === myId ? "ты" : u.username} user={u} size={12} /></div>)}
        </div>
      </div>
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <Btn t={t} kind={iAmReady ? "accentSoft" : "primary"} size="sm" icon={iAmReady ? "play" : "check"} onClick={play} title="Запустить Dota 2 через Steam">{iAmReady ? "В игру →" : "Играть"}</Btn>
        <span style={{ marginLeft: "auto", fontSize: 11, color: t.textMuted, fontFamily: t.monoFont }}>нужно 5</span>
      </div>
    </CardFrame>
  );
}

export function V2PokerCard({ t, tableId, chatId, senderName, time, dense }: { t: V2Theme; tableId: number; chatId: number; senderName: string; time: string; dense?: boolean }) {
  return (
    <CardFrame t={t} color={t.warning} title={<><Icon name="cards" size={12} style={{ verticalAlign: 0 }} />Покерный стол #{tableId}</>} right={time} dense={dense}>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 13.5, fontWeight: 650, color: t.text, fontFamily: t.ui }}>{senderName} зовёт играть в покер</div>
          <div style={{ fontSize: 11, color: t.textMuted, fontFamily: t.monoFont }}>стол открывается в этом чате</div>
        </div>
        <Btn t={t} kind="primary" size="sm" icon="cards" onClick={() => window.dispatchEvent(new CustomEvent("open-poker-table", { detail: { chatId, tableId } }))}>Сесть</Btn>
      </div>
    </CardFrame>
  );
}

export function V2CallCard({ t, kind, durationSec, participants, initiatorId, currentUserId, time, onCall, dense }: {
  t: V2Theme; kind: "completed" | "missed" | "declined" | "cancelled"; durationSec: number; participants: number; initiatorId: number; currentUserId: number; time: string; onCall?: () => void; dense?: boolean;
}) {
  const initiatedByMe = initiatorId === currentUserId;
  let title = ""; let color = t.success; let icon: "phone" | "phone-off" | "x" | "reply" = "phone";
  if (kind === "completed") {
    const min = Math.floor(durationSec / 60); const sec = durationSec % 60;
    title = min > 0 ? `${min} мин ${sec.toString().padStart(2, "0")} сек` : `${sec} сек`;
  } else if (kind === "missed") { title = initiatedByMe ? "Никто не ответил" : "Пропущенный звонок"; color = t.danger; icon = "phone-off"; }
  else if (kind === "declined") { title = initiatedByMe ? "Отклонён" : "Вы отклонили звонок"; color = t.danger; icon = "x"; }
  else { title = initiatedByMe ? "Вы отменили звонок" : "Звонок отменён"; color = t.textMuted; icon = "reply"; }
  return (
    <CardFrame t={t} color={color} title={<><Icon name={icon} size={12} style={{ verticalAlign: 0 }} />Звонок</>} right={time} dense={dense}>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 13, color: t.text, fontFamily: t.ui }}>{title}{kind === "completed" && participants > 2 ? ` · ${participants} участника` : ""}</div>
          <div style={{ fontSize: 11, color: t.textMuted, fontFamily: t.monoFont }}>{kind === "completed" ? "завершён" : initiatedByMe ? "ваш звонок" : "входящий"}</div>
        </div>
        {onCall && <Btn t={t} kind="soft" size="sm" icon="phone" onClick={onCall}>Позвонить</Btn>}
      </div>
    </CardFrame>
  );
}

export function V2ReminderCard({ t, payload, dense }: { t: V2Theme; payload: { id: number; text: string; remind_at: string; fired?: boolean }; dense?: boolean }) {
  const at = new Date(payload.remind_at);
  const when = at.toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  const fired = !!payload.fired;
  const color = fired ? t.textMuted : t.info;
  return (
    <CardFrame t={t} color={color} title={<><Icon name="bell" size={12} style={{ verticalAlign: 0 }} />Напоминание</>} right={fired ? "сработало" : `на ${when}`} dense={dense}>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <span style={{ width: 18, height: 18, borderRadius: t.mono ? 0 : "50%", border: `1.5px solid ${color}`, background: fired ? color : "transparent", flexShrink: 0, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>{fired && <Icon name="check" size={11} strokeWidth={3} style={{ color: t.bg, verticalAlign: 0 }} />}</span>
        <div style={{ flex: 1, fontSize: 13.5, color: t.text, fontFamily: t.ui, fontWeight: 600, textDecoration: fired ? "line-through" : "none", opacity: fired ? 0.7 : 1 }}>{payload.text}</div>
        {!fired && <Btn t={t} kind="ghost" size="sm" icon="x" color={t.textMuted} onClick={() => notesApi.cancelReminder(payload.id).catch(() => {})}>Отменить</Btn>}
      </div>
    </CardFrame>
  );
}
