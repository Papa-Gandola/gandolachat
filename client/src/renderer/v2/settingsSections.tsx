import React, { useEffect, useRef, useState } from "react";
import Icon from "../components/Icon";
import { ChatOut } from "../services/api";
import { V2Theme } from "./theme";
import { Btn, Kbd, Pill } from "./primitives";
import { applyTheme, Theme, getNeoColors, saveNeoColors, resetNeoColors, DEFAULT_NEO_COLORS } from "../services/theme";
import { FontPref, getFontPref, saveFontPref } from "../services/prefs";
import { applyUi } from "../services/ui";
import { getNotifyPrefs, saveNotifyPrefs, getDevicePrefs, saveDevicePrefs, usePrefsVersion } from "../services/prefs";
import { useBugReport } from "../components/useProfileLogic";
import { APP_VERSION, CHANGELOG } from "../changelog";
import { chatDisplayName } from "../components/useSidebarData";
import { H2, Label, Hint, Card, Toggle, selectStyle, inputStyle } from "./settingsShared";

// Разделы экрана «Настройки» нового интерфейса (3.1.1), кроме Профиля и
// Dota 2 (те в V2Settings.tsx). Каждый — самостоятельный компонент.

// ── Уведомления ──────────────────────────────────────────────
export function NotifSection({ t, chats, currentUserId }: { t: V2Theme; chats: ChatOut[]; currentUserId: number }) {
  usePrefsVersion();
  const prefs = getNotifyPrefs();
  const [perm, setPerm] = useState<NotificationPermission>(typeof Notification !== "undefined" ? Notification.permission : "denied");
  const [mutedIds, setMutedIds] = useState<number[]>(() => {
    try { return JSON.parse(localStorage.getItem("mutedChats") || "[]"); } catch { return []; }
  });
  const unmute = (id: number) => {
    const next = mutedIds.filter((x) => x !== id);
    setMutedIds(next);
    try { localStorage.setItem("mutedChats", JSON.stringify(next)); } catch { /* ок */ }
  };
  const muted = mutedIds.map((id) => chats.find((c) => c.id === id)).filter(Boolean) as ChatOut[];
  return (
    <div style={{ maxWidth: 560 }}>
      <H2 t={t}>Уведомления</H2>
      <Toggle t={t} on={prefs.system} onChange={(v) => saveNotifyPrefs({ system: v })} label="Системные уведомления"
              sub="С превью текста, «🎤 Голосовое», «🖼 Фото». Гаснут сами, когда чат прочитан на любом устройстве" />
      <Toggle t={t} on={prefs.sound} onChange={(v) => saveNotifyPrefs({ sound: v })} label="Звук нового сообщения"
              sub="Созыв в Доту и входящий звонок звучат всегда" />
      {perm !== "granted" && (
        <Card t={t} color={t.warning} style={{ marginTop: 14, display: "flex", alignItems: "center", gap: 10 }}>
          <Icon name="warning" size={16} style={{ color: t.warning, flexShrink: 0 }} />
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 12.5, color: t.text }}>{perm === "denied" ? "Системные уведомления запрещены в настройках системы" : "Системные уведомления ещё не разрешены"}</div>
            <Hint t={t}>{perm === "denied" ? "Разреши их для GandolaChat в параметрах Windows → Уведомления" : "Нажми, чтобы разрешить — иначе о новых сообщениях скажет только звук"}</Hint>
          </div>
          {perm !== "denied" && <Btn t={t} size="sm" kind="outline" onClick={() => Notification.requestPermission().then(setPerm)}>Разрешить</Btn>}
        </Card>
      )}
      <Label t={t} style={{ margin: "18px 0 6px" }}>Замьючены</Label>
      {muted.length === 0 ? (
        <Hint t={t}>Ни один чат не замьючен. Мьют — правой кнопкой по чату в списке.</Hint>
      ) : muted.map((c) => (
        <div key={c.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "7px 0", borderBottom: `1px solid ${t.border}`, fontSize: 12.5, fontFamily: t.ui }}>
          <Icon name="bell-off" size={13} style={{ color: t.textMuted }} />
          <span style={{ flex: 1, color: t.text }}>{chatDisplayName(c, currentUserId)}</span>
          <Btn t={t} size="sm" onClick={() => unmute(c.id)}>Включить</Btn>
        </div>
      ))}
    </div>
  );
}

// ── Оформление ───────────────────────────────────────────────
export function LookSection({ t, theme }: { t: V2Theme; theme: Theme }) {
  const [neo, setNeo] = useState(getNeoColors());
  const themes: Array<{ id: Theme; name: string; sub: string; swatch: string[] }> = [
    { id: "discord", name: "Midnight Lagoon", sub: "тёмно-синий, мягкие углы, Inter", swatch: ["#0c1220", "#0f172b", "#5cc8ff", "#2f6fe0"] },
    { id: "classic", name: "Discord Classic", sub: "та же раскладка, цвета прежней темы", swatch: ["#36393f", "#2f3136", "#5865f2", "#3ba55d"] },
    { id: "neo", name: "Neo Venezia", sub: "чёрный, острые углы, моноширинный, сканлайны", swatch: [neo.bg, "#161616", neo.accent, "#ff3d6b"] },
  ];
  const [font, setFont] = useState<FontPref>(getFontPref());
  const fonts: Array<{ id: FontPref; name: string; sub: string }> = [
    { id: "inter", name: "Inter · JetBrains Mono", sub: "шрифты из сборки, одинаково у всех" },
    { id: "system", name: "Системный", sub: "Segoe UI · Consolas — как было до обновления, если Inter в системе не стоял" },
  ];
  return (
    <div style={{ maxWidth: 560 }}>
      <H2 t={t}>Оформление</H2>
      <Label t={t}>Тема</Label>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10, marginBottom: 18 }}>
        {themes.map((th) => {
          const active = theme === th.id;
          return (
            <button key={th.id} type="button" aria-pressed={active} onClick={() => applyTheme(th.id)} style={{ textAlign: "left", padding: 12, borderRadius: t.r.lg, cursor: "pointer", background: active ? t.accentSoft : t.bgCard, border: `1px solid ${active ? t.accent : t.border}`, color: t.text, fontFamily: t.ui }}>
              <div style={{ display: "flex", gap: 4, marginBottom: 8 }}>
                {th.swatch.map((c, i) => <span key={i} style={{ width: 22, height: 22, borderRadius: th.id === "neo" ? 0 : 6, background: c, border: `1px solid ${t.borderStrong}` }} />)}
              </div>
              <div style={{ fontSize: 13, fontWeight: 650 }}>{th.name}{active && <span style={{ marginLeft: 8, fontSize: 10, color: t.accent, fontFamily: t.monoFont }}>ВЫБРАНА</span>}</div>
              <Hint t={t}>{th.sub}</Hint>
            </button>
          );
        })}
      </div>
      <Label t={t}>Шрифт</Label>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 18 }}>
        {fonts.map((f) => {
          const active = font === f.id;
          return (
            <button key={f.id} type="button" aria-pressed={active} aria-label={`Шрифт: ${f.name}`} onClick={() => { saveFontPref(f.id); setFont(f.id); }} style={{ textAlign: "left", padding: 12, borderRadius: t.r.lg, cursor: "pointer", background: active ? t.accentSoft : t.bgCard, border: `1px solid ${active ? t.accent : t.border}`, color: t.text, fontFamily: f.id === "system" ? "system-ui, 'Segoe UI', sans-serif" : "Inter, sans-serif" }}>
              <div style={{ fontSize: 13, fontWeight: 650 }}>{f.name}{active && <span style={{ marginLeft: 8, fontSize: 10, color: t.accent, fontFamily: t.monoFont }}>ВЫБРАН</span>}</div>
              <Hint t={t}>{f.sub}</Hint>
            </button>
          );
        })}
      </div>
      {theme === "neo" && (
        <Card t={t} style={{ marginBottom: 18 }}>
          <Label t={t}>Цвета Neo</Label>
          <div style={{ display: "flex", gap: 18, alignItems: "center", flexWrap: "wrap" }}>
            {([["bg", "Фон"], ["accent", "Акцент"]] as const).map(([key, lbl]) => (
              <label key={key} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, color: t.text, cursor: "pointer" }}>
                <input type="color" value={neo[key]} aria-label={lbl}
                       onChange={(e) => { const next = { ...neo, [key]: e.target.value }; setNeo(next); saveNeoColors(next); }}
                       style={{ width: 32, height: 24, border: "none", background: "none", padding: 0, cursor: "pointer" }} />
                {lbl}<span style={{ fontFamily: t.monoFont, fontSize: 11, color: t.textMuted }}>{neo[key]}</span>
              </label>
            ))}
            <Btn t={t} size="sm" icon="reset" onClick={() => { resetNeoColors(); setNeo(DEFAULT_NEO_COLORS); }}>Сбросить</Btn>
          </div>
        </Card>
      )}
      <Toggle t={t} on label="Новый интерфейс" onChange={() => applyUi("classic")}
              sub="Выключишь — вернётся прежний вид целиком (список чатов, переписка, Гандолиум, звонок). Включить снова можно там же, в меню шестерёнки" />
    </div>
  );
}

// ── Звук и устройства ────────────────────────────────────────
export function AudioSection({ t }: { t: V2Theme }) {
  usePrefsVersion();
  const prefs = getDevicePrefs();
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [level, setLevel] = useState<number | null>(null);
  const [testErr, setTestErr] = useState("");
  const testRef = useRef<{ stream: MediaStream; ac: AudioContext; raf: number } | null>(null);

  const load = () => navigator.mediaDevices?.enumerateDevices().then(setDevices).catch(() => {});
  useEffect(() => {
    // Без разрешения на микрофон браузер отдаёт устройства без названий —
    // спрашиваем один раз и сразу отпускаем дорожку.
    let alive = true;
    navigator.mediaDevices?.getUserMedia({ audio: true })
      .then((s) => { s.getTracks().forEach((tr) => tr.stop()); if (alive) load(); })
      .catch(() => { if (alive) load(); });
    navigator.mediaDevices?.addEventListener?.("devicechange", load);
    return () => { alive = false; navigator.mediaDevices?.removeEventListener?.("devicechange", load); stopTest(); };
  }, []);

  function stopTest() {
    const cur = testRef.current;
    if (!cur) return;
    cancelAnimationFrame(cur.raf);
    cur.stream.getTracks().forEach((tr) => tr.stop());
    cur.ac.close().catch(() => {});
    testRef.current = null;
    setLevel(null);
  }

  async function startTest() {
    stopTest();
    setTestErr("");
    try {
      const mic = getDevicePrefs().mic;
      const stream = await navigator.mediaDevices.getUserMedia({ audio: mic ? { deviceId: { exact: mic } } : true });
      const ac = new (window.AudioContext || (window as any).webkitAudioContext)();
      const src = ac.createMediaStreamSource(stream);
      const an = ac.createAnalyser();
      an.fftSize = 512;
      src.connect(an);
      const buf = new Uint8Array(an.frequencyBinCount);
      const tick = () => {
        an.getByteTimeDomainData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i++) { const v = (buf[i] - 128) / 128; sum += v * v; }
        setLevel(Math.min(1, Math.sqrt(sum / buf.length) * 3));
        if (testRef.current) testRef.current.raf = requestAnimationFrame(tick);
      };
      testRef.current = { stream, ac, raf: requestAnimationFrame(tick) };
    } catch (e: any) {
      setTestErr("Микрофон не отвечает — проверь, что он не занят другой программой");
    }
  }

  const mics = devices.filter((d) => d.kind === "audioinput" && d.deviceId !== "default" && d.deviceId !== "communications");
  const cams = devices.filter((d) => d.kind === "videoinput");
  const outs = devices.filter((d) => d.kind === "audiooutput" && d.deviceId !== "default" && d.deviceId !== "communications");
  const defMic = devices.find((d) => d.kind === "audioinput" && d.deviceId === "default");
  const defLabel = defMic?.label ? ` (${defMic.label.replace(/^default\s*-\s*/i, "")})` : "";

  const row = (label: string, key: "mic" | "cam" | "speaker", list: MediaDeviceInfo[], defText: string) => (
    <div style={{ marginBottom: 14 }}>
      <Label t={t}>{label}</Label>
      <select value={prefs[key]} aria-label={label} style={selectStyle(t)} onChange={(e) => saveDevicePrefs({ [key]: e.target.value })}>
        <option value="">{defText}</option>
        {list.map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label || label}</option>)}
      </select>
    </div>
  );

  return (
    <div style={{ maxWidth: 560 }}>
      <H2 t={t}>Звук и устройства</H2>
      <Hint t={t} style={{ marginBottom: 14 }}>Выбор применяется к следующему звонку. В идущем звонке устройства меняются через шестерёнку в его шапке — и запоминаются здесь.</Hint>
      {row("Микрофон", "mic", mics, `По умолчанию${defLabel}`)}
      <Card t={t} style={{ marginBottom: 14 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <Btn t={t} size="sm" kind={level == null ? "outline" : "danger"} icon={level == null ? "mic" : "mic-off"} onClick={() => (level == null ? startTest() : stopTest())}>
            {level == null ? "Проверить микрофон" : "Стоп"}
          </Btn>
          <div style={{ flex: 1, height: 8, borderRadius: t.r.pill, background: t.bgPanel, overflow: "hidden" }}>
            <div style={{ width: `${Math.round((level ?? 0) * 100)}%`, height: "100%", background: (level ?? 0) > 0.6 ? t.warning : t.success, transition: "width .08s" }} />
          </div>
        </div>
        <Hint t={t} style={{ marginTop: 6 }}>{testErr || (level == null ? "Скажи что-нибудь — полоса покажет уровень" : "Слышно. Полоса дёргается — микрофон живой")}</Hint>
      </Card>
      {row("Камера", "cam", cams, "Любая доступная")}
      {outs.length > 0 && row("Динамик", "speaker", outs, "По умолчанию системы")}
    </div>
  );
}

// ── Горячие клавиши ──────────────────────────────────────────
export function KeysSection({ t }: { t: V2Theme }) {
  const groups: Array<[string, Array<[string[], string]>]> = [
    ["Везде", [
      [["Ctrl", "K"], "поиск по чатам и людям"],
      [["Esc"], "закрыть настройки / выйти из Гандолиума и столов / снять выбранный чат"],
    ]],
    ["В поле ввода", [
      [["Enter"], "отправить"],
      [["Shift", "Enter"], "новая строка (Ctrl+Enter — тоже)"],
      [["Ctrl", "B"], "жирный"],
      [["Ctrl", "I"], "курсив"],
      [["Ctrl", "U"], "подчёркнутый"],
      [["Ctrl", "Shift", "X"], "зачёркнутый"],
      [["Esc"], "снять ответ или отменить правку"],
    ]],
    ["В звонке", [
      [["Esc"], "выйти из полного экрана, потом из «Фокуса»"],
    ]],
  ];
  return (
    <div style={{ maxWidth: 560 }}>
      <H2 t={t}>Горячие клавиши</H2>
      {groups.map(([title, rows]) => (
        <div key={title} style={{ marginBottom: 18 }}>
          <Label t={t}>{title}</Label>
          {rows.map(([keys, desc], i) => (
            <div key={i} style={{ display: "flex", alignItems: "center", gap: 12, padding: "7px 0", borderBottom: `1px solid ${t.border}` }}>
              <span style={{ display: "inline-flex", gap: 4, minWidth: 150 }}>
                {keys.map((k, j) => <React.Fragment key={j}>{j > 0 && <span style={{ color: t.textMuted, fontSize: 11 }}>+</span>}<Kbd t={t}>{k}</Kbd></React.Fragment>)}
              </span>
              <span style={{ fontSize: 12.5, color: t.text, fontFamily: t.ui }}>{desc}</span>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

// ── Обновления ───────────────────────────────────────────────
export function UpdatesSection({ t, status, percent, isDeb, onCheck }: { t: V2Theme; status: string | null; percent: number; isDeb: boolean; onCheck: () => void }) {
  const electron = (window as any).electron;
  const versions = Object.keys(CHANGELOG);
  const [open, setOpen] = useState<string | null>(APP_VERSION);
  const statusLine = (() => {
    switch (status) {
      case "checking": return ["Проверяю…", t.textDim];
      case "available": return [isDeb ? "Есть новая версия — для deb-установки скачай её со страницы релиза" : "Есть новая версия, скачиваю…", t.info];
      case "downloading": return [`Загрузка обновления… ${percent}%`, t.warning];
      case "ready": return ["Обновление скачано — установится при перезапуске", t.success];
      case "not-available": return ["Всё свежее — у тебя последняя версия", t.success];
      case "error": return ["Не удалось проверить — сервер обновлений не ответил", t.danger];
      default: return [electron ? "Приложение проверяет обновления само при запуске" : "Автообновление работает только в приложении", t.textDim];
    }
  })();
  return (
    <div style={{ maxWidth: 560 }}>
      <H2 t={t}>Обновления</H2>
      <Card t={t} style={{ display: "flex", alignItems: "center", gap: 14, marginBottom: 14 }}>
        <div style={{ fontSize: 30, fontWeight: 800, color: t.text, fontFamily: t.monoFont, letterSpacing: -1 }}>{APP_VERSION}</div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 12.5, color: statusLine[1], fontFamily: t.ui }}>{statusLine[0]}</div>
          <Hint t={t}>GandolaChat для Windows · {electron ? "Electron" : "браузер"}</Hint>
        </div>
        {status === "ready" ? (
          <Btn t={t} kind="primary" size="sm" icon="download" onClick={() => electron?.installUpdate?.()}>Установить</Btn>
        ) : (
          <Btn t={t} kind="outline" size="sm" icon="flip" onClick={onCheck} disabled={!electron || status === "checking" || status === "downloading"}>Проверить сейчас</Btn>
        )}
      </Card>
      <Label t={t}>Что нового</Label>
      {versions.map((v) => {
        const isOpen = open === v;
        return (
          <div key={v} style={{ borderBottom: `1px solid ${t.border}` }}>
            <button type="button" onClick={() => setOpen(isOpen ? null : v)} aria-expanded={isOpen} style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", padding: "9px 0", background: "none", border: "none", color: t.text, cursor: "pointer", textAlign: "left", fontFamily: t.ui }}>
              <Icon name={isOpen ? "chevron-down" : "chevron-right"} size={13} style={{ color: t.textMuted }} />
              <span style={{ fontFamily: t.monoFont, fontSize: 13, fontWeight: 700 }}>{v}</span>
              {v === APP_VERSION && <Pill t={t} color={t.accent} ink={t.accentInk}>текущая</Pill>}
              <span style={{ marginLeft: "auto", fontSize: 11, color: t.textMuted, fontFamily: t.monoFont }}>{CHANGELOG[v].length}</span>
            </button>
            {isOpen && (
              <ul style={{ margin: "0 0 10px 23px", padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 6 }}>
                {CHANGELOG[v].map((line, i) => <li key={i} style={{ fontSize: 12.5, lineHeight: 1.45, color: t.textDim, fontFamily: t.ui }}>{line}</li>)}
              </ul>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ── Нашёл баг ────────────────────────────────────────────────
export function BugSection({ t }: { t: V2Theme }) {
  const b = useBugReport();
  return (
    <div style={{ maxWidth: 560 }}>
      <H2 t={t}>Нашёл баг</H2>
      <Hint t={t} style={{ marginBottom: 12 }}>Что случилось и что делал перед этим? Хвост логов приложения приложится сам и уйдёт файлом хозяину в личку — ничего выкачивать не надо.</Hint>
      {b.done ? (
        <Card t={t} color={t.success}>
          <div style={{ fontSize: 13, color: t.success, fontFamily: t.ui }}>Ушло: {b.done} лежит у хозяина в личке. Спасибо!</div>
          <Btn t={t} size="sm" style={{ marginTop: 10 }} onClick={b.reset}>Отправить ещё один</Btn>
        </Card>
      ) : (
        <>
          <textarea
            value={b.note} onChange={(e) => b.setNote(e.target.value)} maxLength={500} rows={4}
            placeholder={t.mono ? "> нажал_присоединиться_а_звука_нет" : "Например: нажал «Присоединиться» к звонку, а звука нет"}
            aria-label="Описание бага"
            style={{ ...inputStyle(t), height: "auto", padding: "10px 12px", resize: "vertical", lineHeight: 1.45, marginBottom: 10 }}
          />
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <Btn t={t} kind="primary" icon="bug" onClick={b.send} disabled={b.busy}>{b.busy ? "Отправляю…" : "Отправить логи"}</Btn>
            {b.err && <span style={{ fontSize: 12, color: t.danger }}>{b.err}</span>}
            <span style={{ marginLeft: "auto", fontSize: 11, color: t.textMuted, fontFamily: t.monoFont }}>{b.note.length}/500</span>
          </div>
        </>
      )}
    </div>
  );
}
