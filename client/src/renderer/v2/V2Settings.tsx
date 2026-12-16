import React, { useEffect, useState } from "react";
import Icon, { Gas } from "../components/Icon";
import { IconName } from "../components/icons";
import { ChatOut, CompendiumMe, UserOut, chatApi } from "../services/api";
import { Theme } from "../services/theme";
import { V2Theme, v2Label } from "./theme";
import { Btn, Chip, Corners, Kbd, Nick, Pill, Scanlines, V2Avatar } from "./primitives";
import { H2, Label, Hint, Card, Toggle, Switch, EditField, inputStyle } from "./settingsShared";
import { NotifSection, LookSection, AudioSection, KeysSection, UpdatesSection, BugSection } from "./settingsSections";
import {
  APK_URL, PWA_URL, useProfileEditor, useDotaLink, useApkInfo, useQrDataUrl, formatLastSeen,
} from "../components/useProfileLogic";
import { AdminCleanup } from "../components/ProfilePage";
import DotaRankBadge from "../components/DotaRankBadge";
import { frameStyle } from "../components/cosmetics";
import {
  INTRO_OFF_KEY, INTRO_VOLUME_KEY, readIntroOffRaw, readIntroVersion, readIntroVolume,
} from "../components/useCompendiumLogic";
import { APP_VERSION } from "../changelog";

// Экран «Настройки» нового интерфейса (3.1.1, макет v2/screens.jsx
// V2Settings): полноэкранный оверлей с левым меню — Профиль / Dota 2 и
// Steam / Уведомления / Оформление / Звук и устройства / Горячие клавиши /
// Обновления / Нашёл баг, внизу «Выйти». Esc закрывает (ловит Main).
// Свой профиль в v2 живёт здесь; чужие — по-прежнему ProfilePage.

export type SettingsSection = "profile" | "dota" | "notif" | "look" | "audio" | "keys" | "updates" | "bug";

const NAV: Array<[SettingsSection, string, IconName]> = [
  ["profile", "Профиль", "users"], ["dota", "Dota 2 и Steam", "pad"], ["notif", "Уведомления", "bell"], ["look", "Оформление", "palette"],
  ["audio", "Звук и устройства", "headphones"], ["keys", "Горячие клавиши", "square"], ["updates", "Обновления", "flip"], ["bug", "Нашёл баг", "bug"],
];

export default function V2Settings({ t, section, onSection, currentUser, onUserUpdate, chats, onChatsUpdate, compMe, theme, onClose, onLogout, onPlayIntro }: {
  t: V2Theme;
  section: SettingsSection;
  onSection: (s: SettingsSection) => void;
  currentUser: UserOut;
  onUserUpdate: (u: UserOut) => void;
  chats: ChatOut[];
  onChatsUpdate: (chats: ChatOut[]) => void;
  compMe: CompendiumMe | null;
  theme: Theme;
  onClose: () => void;
  onLogout: () => void;
  onPlayIntro: () => void;
}) {
  // Статус автообновления — своя подписка (preload зовёт все колбэки)
  const [updStatus, setUpdStatus] = useState<string | null>(null);
  const [updPercent, setUpdPercent] = useState(0);
  const [isDeb, setIsDeb] = useState(false);
  useEffect(() => {
    const electron = (window as any).electron;
    electron?.isDebInstall?.().then((v: boolean) => setIsDeb(v));
    electron?.onUpdateStatus?.((status: string, info?: any) => {
      setUpdStatus(status);
      if (status === "downloading") setUpdPercent(info?.percent || 0);
    });
  }, []);
  const checkUpdates = () => {
    setUpdStatus("checking");
    window.dispatchEvent(new CustomEvent("gandola-check-updates"));
  };

  return (
    <div data-v2-settings role="dialog" aria-label="Настройки" style={{ position: "absolute", inset: 0, background: t.bg, display: "flex", zIndex: 40, fontFamily: t.ui }}>
      <Scanlines t={t} />
      <nav aria-label="Разделы настроек" style={{ width: 230, flexShrink: 0, background: t.bgSidebar, borderRight: `1px solid ${t.border}`, padding: "16px 10px", display: "flex", flexDirection: "column", gap: 2, position: "relative", zIndex: 1 }}>
        <div style={{ padding: "0 10px 12px", fontSize: 11, color: t.textMuted, fontFamily: t.monoFont, letterSpacing: 0.5 }}>{v2Label(t, "НАСТРОЙКИ")}</div>
        {NAV.map(([id, label, icon]) => {
          const a = id === section;
          return (
            <button key={id} type="button" className="v2-row" aria-current={a ? "page" : undefined} onClick={() => onSection(id)}
                    style={{ display: "flex", alignItems: "center", gap: 10, height: 34, padding: "0 10px", border: "none", cursor: "pointer", textAlign: "left", borderRadius: t.r.md, background: a ? t.accentSoft : "transparent", color: a ? t.accent : t.textDim, fontFamily: t.ui, fontSize: 12.5, fontWeight: 600, borderLeft: t.mono ? `2px solid ${a ? t.accent : "transparent"}` : "none" }}>
              <Icon name={icon} size={15} style={{ verticalAlign: 0 }} />{label}
              {id === "updates" && (
                <span style={{ marginLeft: "auto" }}>
                  <Pill t={t} color={updStatus === "ready" || updStatus === "available" ? t.success : t.info} ink="#061428">{updStatus === "ready" ? "новая" : APP_VERSION}</Pill>
                </span>
              )}
            </button>
          );
        })}
        <div style={{ flex: 1 }} />
        <button type="button" className="v2-row" onClick={onLogout} style={{ display: "flex", alignItems: "center", gap: 10, height: 34, padding: "0 10px", border: "none", cursor: "pointer", textAlign: "left", borderRadius: t.r.md, background: "transparent", color: t.danger, fontFamily: t.ui, fontSize: 12.5, fontWeight: 600 }}>
          <Icon name="logout" size={15} style={{ verticalAlign: 0 }} />Выйти
        </button>
        <div style={{ padding: "8px 10px 0", fontSize: 10, color: t.textMuted, fontFamily: t.monoFont }}>GandolaChat {APP_VERSION} · {(window as any).electron ? "Electron" : "браузер"}</div>
      </nav>
      <div style={{ flex: 1, minWidth: 0, overflowY: "auto", padding: "20px 40px 40px", position: "relative" }}>
        <div style={{ position: "absolute", right: 20, top: 16, display: "flex", flexDirection: "column", alignItems: "center", gap: 4 }}>
          <Btn t={t} kind="outline" icon="x" title="Закрыть настройки" onClick={onClose} style={{ width: 36, height: 36, borderRadius: t.mono ? 0 : "50%", padding: 0 }} />
          <Kbd t={t}>Esc</Kbd>
        </div>
        {section === "profile" && <ProfileSection t={t} currentUser={currentUser} onUserUpdate={onUserUpdate} compMe={compMe} onGoDota={() => onSection("dota")} />}
        {section === "dota" && <DotaSection t={t} currentUser={currentUser} onUserUpdate={onUserUpdate} chats={chats} onChatsUpdate={onChatsUpdate} compMe={compMe} onPlayIntro={onPlayIntro} />}
        {section === "notif" && <NotifSection t={t} chats={chats} currentUserId={currentUser.id} />}
        {section === "look" && <LookSection t={t} theme={theme} />}
        {section === "audio" && <AudioSection t={t} />}
        {section === "keys" && <KeysSection t={t} />}
        {section === "updates" && <UpdatesSection t={t} status={updStatus} percent={updPercent} isDeb={isDeb} onCheck={checkUpdates} />}
        {section === "bug" && <BugSection t={t} />}
      </div>
    </div>
  );
}

// ── Профиль ──────────────────────────────────────────────────
function ProfileSection({ t, currentUser, onUserUpdate, compMe, onGoDota }: {
  t: V2Theme; currentUser: UserOut; onUserUpdate: (u: UserOut) => void; compMe: CompendiumMe | null; onGoDota: () => void;
}) {
  const p = useProfileEditor(currentUser, currentUser, onUserUpdate);
  const d = useDotaLink(p.user, (u) => { p.setUser(u); onUserUpdate(u); });
  const user = p.user;
  const apkInfo = useApkInfo();
  const qrApk = useQrDataUrl(APK_URL);
  const qrPwa = useQrDataUrl(PWA_URL);
  const [dotaProc, setDotaProc] = useState<boolean | null>(null);
  useEffect(() => {
    const electron = (window as any).electron;
    if (!electron?.getDotaRunning) return;
    electron.getDotaRunning().then((v: boolean) => setDotaProc(!!v)).catch(() => {});
  }, []);
  const level = compMe?.linked ? compMe.level ?? null : null;
  const frame = frameStyle(user as any);
  const metrics: Array<[string, React.ReactNode, string?]> = [
    ["последний визит", user.last_seen ? formatLastSeen(user.last_seen) : "сейчас"],
    ["ошибок за всё время", String(user.grammar_errors || 0), (user.grammar_errors || 0) > 0 ? t.danger : t.success],
  ];
  if (level != null) metrics.push(["уровень", <>{level} · {compMe?.gas ?? 0} <Gas size={12} /></>, t.gas]);

  return (
    <div style={{ maxWidth: 560 }}>
      <H2 t={t}>Профиль</H2>
      <Card t={t} style={{ display: "flex", alignItems: "center", gap: 18, marginBottom: 20, padding: 16 }}>
        <Corners t={t} size={8} />
        <div style={{ position: "relative", flexShrink: 0 }}>
          <span style={{ display: "inline-block", borderRadius: t.r.avatar, ...(frame.boxShadow ? { boxShadow: frame.boxShadow } : {}) }}>
            <V2Avatar t={t} name={user.username} url={user.avatar_url} size={88} />
          </span>
          <label title="Сменить аватар" style={{ position: "absolute", right: -4, bottom: -4, cursor: "pointer" }}>
            <span style={{ width: 28, height: 28, borderRadius: t.mono ? 0 : "50%", background: t.accent, color: t.accentInk, display: "flex", alignItems: "center", justifyContent: "center", boxShadow: `0 0 0 3px ${t.bgCard}` }}><Icon name="edit" size={13} /></span>
            <input type="file" accept="image/*" style={{ display: "none" }} onChange={p.uploadAvatar} aria-label="Сменить аватар" />
          </label>
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <Nick t={t} name={user.username} user={user} size={16} withTitle />
          <div style={{ fontSize: 12, color: t.textDim, marginTop: 2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{user.status || (t.mono ? "// статус не задан" : "статус не задан")}</div>
          <div style={{ display: "flex", gap: 16, marginTop: 10, flexWrap: "wrap" }}>
            {metrics.map(([l, v, c]) => (
              <div key={l}>
                <div style={{ fontSize: 13, fontWeight: 700, color: c || t.text, fontFamily: t.monoFont, display: "flex", alignItems: "center", gap: 3 }}>{v}</div>
                <div style={{ fontSize: 9.5, color: t.textMuted, textTransform: "uppercase", letterSpacing: 0.5 }}>{l}</div>
              </div>
            ))}
          </div>
        </div>
      </Card>

      <EditField t={t} label="Никнейм" value={user.username} maxLength={50}
                 editing={p.editingName} draft={p.nameVal} setDraft={p.setNameVal}
                 onEdit={() => { p.setNameVal(user.username); p.setEditingName(true); }} onSave={p.saveName} onCancel={() => p.setEditingName(false)}
                 error={p.error} />
      <EditField t={t} label="Статус" value={user.status || ""} placeholder="отдыхаю нафиг" maxLength={50} hint="Виден всем в списке чатов и в профиле"
                 editing={p.editingStatus} draft={p.statusVal} setDraft={p.setStatusVal}
                 onEdit={() => { p.setStatusVal(user.status || ""); p.setEditingStatus(true); }} onSave={p.saveStatus} onCancel={() => p.setEditingStatus(false)} />
      <EditField t={t} label="О себе" value={user.about || ""} placeholder="ничего не заполнено" maxLength={500} multiline
                 editing={p.editingAbout} draft={p.aboutVal} setDraft={p.setAboutVal}
                 onEdit={() => { p.setAboutVal(user.about || ""); p.setEditingAbout(true); }} onSave={p.saveAbout} onCancel={() => p.setEditingAbout(false)} />

      <Label t={t}>Статус «в Доте»</Label>
      {d.linked ? (
        <div style={{ display: "flex", gap: 8, marginBottom: 6, flexWrap: "wrap" }}>
          <Chip t={t} active icon="pad">по Steam</Chip>
          <Chip t={t} active={dotaProc != null} icon="screen">{dotaProc == null ? "по процессу — только в приложении" : "по процессу на ПК"}</Chip>
          <Chip t={t} active={user.dota_presence_visible === false} icon="eye-off" onClick={() => d.setPresenceVisible(user.dota_presence_visible === false)}>невидимка</Chip>
        </div>
      ) : (
        <Hint t={t} style={{ marginBottom: 6 }}>Значок «в Доте» у ника появится после привязки Steam — <span style={{ color: t.accent, cursor: "pointer" }} onClick={onGoDota}>раздел Dota 2 и Steam</span>.</Hint>
      )}
      <Hint t={t} style={{ marginBottom: 18 }}>Невидимка прячет значок 🎮 от всех: катать незаметно. Определение идёт и через Steam, и по запущенной Доте на этом компе.</Hint>

      <Label t={t}>Мобильная версия</Label>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        {[["APK для Android", qrApk, apkInfo || "ставится поверх старого", "QR: скачать APK"], ["PWA для iPhone", qrPwa, "Safari → Поделиться → «На экран „Домой“»", "QR: открыть веб-версию"]].map(([l, src, sub, alt]) => (
          <div key={l} style={{ display: "flex", alignItems: "center", gap: 10, padding: 10, borderRadius: t.r.md, background: t.bgCard, border: `1px solid ${t.border}` }}>
            <div style={{ width: 84, height: 84, borderRadius: t.r.sm, background: "#fff", padding: 4, boxSizing: "border-box", flexShrink: 0 }}>
              {src && <img src={src as string} alt={alt as string} width={76} height={76} style={{ display: "block" }} />}
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 12.5, fontWeight: 600, color: t.text }}>{l}</div>
              <Hint t={t}>наведи камеру телефона</Hint>
              <Hint t={t} style={{ marginTop: 4, opacity: 0.85 }}>{sub}</Hint>
            </div>
          </div>
        ))}
      </div>
      <Hint t={t} style={{ marginTop: 6 }}>Если APK качается плохо — попробуй с включённым VPN.</Hint>

      {user.is_admin && <AdminCleanup isNeo={t.mono} />}
    </div>
  );
}

// ── Dota 2 и Steam ───────────────────────────────────────────
function readIntroOn(): boolean {
  return !readIntroOffRaw();
}

function DotaSection({ t, currentUser, onUserUpdate, chats, onChatsUpdate, compMe, onPlayIntro }: {
  t: V2Theme; currentUser: UserOut; onUserUpdate: (u: UserOut) => void; chats: ChatOut[]; onChatsUpdate: (c: ChatOut[]) => void; compMe: CompendiumMe | null; onPlayIntro: () => void;
}) {
  const [user, setUser] = useState(currentUser);
  useEffect(() => setUser(currentUser), [currentUser]);
  const d = useDotaLink(user, (u) => { setUser(u); onUserUpdate(u); });
  const [introOn, setIntroOn] = useState(readIntroOn);
  const [volume, setVolume] = useState(readIntroVolume);
  const [busyChat, setBusyChat] = useState<number | null>(null);
  const groups = chats.filter((c) => c.is_group && !c.is_notes);

  function toggleIntro(on: boolean) {
    setIntroOn(on);
    try {
      if (on) localStorage.removeItem(INTRO_OFF_KEY);
      else {
        const v = readIntroVersion();
        localStorage.setItem(INTRO_OFF_KEY, v ? JSON.stringify({ v }) : "1");
      }
    } catch { /* ок */ }
  }
  function changeVolume(v: number) {
    setVolume(v);
    try { localStorage.setItem(INTRO_VOLUME_KEY, String(v)); } catch { /* ок */ }
  }
  async function toggleCards(c: ChatOut, on: boolean) {
    if (busyChat) return;
    setBusyChat(c.id);
    try {
      const res = await chatApi.update(c.id, { compendium_enabled: on });
      onChatsUpdate(chats.map((x) => (x.id === c.id ? { ...x, ...res.data, last_message: x.last_message } : x)));
    } catch { /* chat_updated по WS всё равно придёт или нет прав */ }
    finally { setBusyChat(null); }
  }

  return (
    <div style={{ maxWidth: 560 }}>
      <H2 t={t}>Dota 2 и Steam</H2>
      {d.linked ? (
        <Card t={t} color={t.success} style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 16 }}>
          <Corners t={t} color={t.success} size={8} />
          <Icon name="pad" size={28} style={{ color: t.text, flexShrink: 0 }} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 13, fontWeight: 650, color: t.text }}>Steam привязан · <span style={{ color: t.success }}>катки засчитываются</span></div>
            <div style={{ fontSize: 11, color: t.textMuted, fontFamily: t.monoFont, marginTop: 2 }}>Friend ID {user.dota_account_id}{compMe?.linked && compMe.gas != null ? ` · ${compMe.gas} ⛽ в этом сезоне` : ""}</div>
            <div style={{ marginTop: 8 }}>
              {user.dota_rank_tier ? (
                <DotaRankBadge rankTier={user.dota_rank_tier} leaderboardRank={user.dota_leaderboard_rank} isNeo={t.mono} />
              ) : (
                <Hint t={t}>Звание пока не видно. Проверь в Доте: Настройки → Приватность → «Сделать общедоступной статистику матчей», сыграй катку и нажми «Обновить»</Hint>
              )}
            </div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6, alignItems: "stretch" }}>
            <Btn t={t} kind="outline" size="sm" icon="flip" onClick={d.refresh} disabled={d.busy}>{d.busy ? "…" : "Обновить"}</Btn>
            {!d.confirmUnlink ? (
              <Btn t={t} size="sm" onClick={() => d.setConfirmUnlink(true)} disabled={d.busy}>Отвязать</Btn>
            ) : (
              <>
                <Btn t={t} kind="danger" size="sm" onClick={d.unlink} disabled={d.busy}>Точно отвязать</Btn>
                <Btn t={t} size="sm" onClick={() => d.setConfirmUnlink(false)}>Отмена</Btn>
              </>
            )}
          </div>
        </Card>
      ) : (
        <Card t={t} style={{ marginBottom: 16 }}>
          <div style={{ fontSize: 13, color: t.text, marginBottom: 8 }}>Привяжи Steam — в профиле появится звание, а катки начнут засчитываться в Гандолиум <Gas size={12} /></div>
          <div style={{ display: "flex", gap: 6 }}>
            <input style={inputStyle(t)} value={d.input} onChange={(e) => d.setInput(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") d.link(); }}
                   placeholder={t.mono ? "> ссылка_на_профиль_или_friend_id" : "Ссылка на Steam-профиль или Friend ID"} disabled={d.busy} aria-label="Ссылка на профиль или Friend ID" />
            <Btn t={t} kind="primary" onClick={d.link} disabled={d.busy} style={{ height: 36, flexShrink: 0 }}>{d.busy ? "…" : "Привязать"}</Btn>
          </div>
          <Hint t={t} style={{ marginTop: 6 }}>Подойдёт: steamcommunity.com/profiles/…, ссылка Dotabuff/OpenDota или Friend ID из Доты. Сервер раз в 20 минут опрашивает OpenDota и начисляет газ за рейтинговые катки</Hint>
        </Card>
      )}
      {d.err && <div style={{ fontSize: 12, color: t.danger, marginBottom: 12 }}>{d.err}</div>}

      {d.linked && (
        <Toggle t={t} on={user.dota_presence_visible !== false} onChange={(v) => d.setPresenceVisible(v)} label="Показывать чату, что я сейчас в Доте"
                sub="Значок 🎮 у ника. Определяется через Steam и по запущенной Доте на этом компе — сработает даже при стим-невидимке" />
      )}

      <Label t={t} style={{ marginTop: 18 }}>Гандолиум постит карточки в</Label>
      {groups.length === 0 ? (
        <Hint t={t}>Групп пока нет</Hint>
      ) : groups.map((c) => {
        const mine = c.created_by === currentUser.id;
        return (
          <div key={c.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 0", borderBottom: `1px solid ${t.border}` }}>
            <V2Avatar t={t} name={c.name || "Группа"} url={c.avatar_url} size={24} kind="group" />
            <span style={{ flex: 1, fontSize: 12.5, color: t.text }}>{c.name || "Группа"}</span>
            {mine ? (
              <Switch t={t} on={!!c.compendium_enabled} onChange={(v) => toggleCards(c, v)} label={`Карточки в ${c.name || "группу"}`} disabled={busyChat === c.id} />
            ) : (
              <span style={{ fontSize: 11, color: c.compendium_enabled ? t.success : t.textMuted, fontFamily: t.monoFont }}>{c.compendium_enabled ? "включено" : "выключено"} · меняет создатель</span>
            )}
          </div>
        );
      })}
      <Hint t={t} style={{ marginTop: 6 }}>Карточки заданий, ставок и итогов недели приходят в группы с включённым Гандолиумом. Включает создатель группы.</Hint>

      <Label t={t} style={{ marginTop: 18 }}>Заставка Гандолиума</Label>
      <Toggle t={t} on={introOn} onChange={toggleIntro} label="Играть при входе в Гандолиум" sub="Новый ролик всё равно покажется один раз каждому" />
      <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 0", borderBottom: `1px solid ${t.border}` }}>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 13, color: t.text, fontWeight: 500 }}>Громкость заставки · {Math.round(volume * 100)}%</div>
        </div>
        <input type="range" min={0} max={100} value={Math.round(volume * 100)} aria-label="Громкость заставки" onChange={(e) => changeVolume(Number(e.target.value) / 100)} style={{ width: 160, accentColor: t.accent }} />
      </div>
      <div style={{ marginTop: 12 }}>
        <Btn t={t} kind="outline" size="sm" icon="play" onClick={onPlayIntro}>Посмотреть сейчас</Btn>
      </div>
    </div>
  );
}
