import React from "react";
import Icon from "../components/Icon";
import { useV2Theme, v2Label, V2Theme } from "./theme";
import { Btn, Corners, Kbd, Scanlines } from "./primitives";
import { useAuthLogic } from "../pages/useAuthLogic";

// Экран входа нового интерфейса (макет v2/screens.jsx V2Login, обе темы):
// сетка с радиальной маской на фоне, карточка 400 px, логотип, форма
// вход / заявка, и новый экран «Заявка ждёт одобрения» с ником, временем
// подачи и кнопкой «Проверить статус». Логика — общий useAuthLogic.

function Field({ t, label, children }: { t: V2Theme; label: string; children: React.ReactNode }) {
  return (
    <div style={{ marginBottom: 12 }}>
      <label style={{ display: "block", fontSize: 10.5, fontWeight: 700, color: t.textDim, fontFamily: t.ui, textTransform: "uppercase", letterSpacing: 0.8, marginBottom: 5 }}>{v2Label(t, label)}</label>
      {children}
    </div>
  );
}

function inputStyle(t: V2Theme): React.CSSProperties {
  return {
    flex: 1, minWidth: 0, height: "100%", background: "transparent", border: "none", outline: "none",
    fontSize: 13, color: t.text, fontFamily: t.mono ? t.monoFont : t.ui, padding: 0,
  };
}

function inputBox(t: V2Theme): React.CSSProperties {
  return { display: "flex", alignItems: "center", gap: 8, height: 38, padding: "0 12px", borderRadius: t.r.md, background: t.bgInput, border: `1px solid ${t.borderStrong}` };
}

function fmtAgo(iso: string): string {
  const diff = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diff < 60) return "только что";
  if (diff < 3600) return `${Math.floor(diff / 60)} мин назад`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} ч назад`;
  return new Date(iso).toLocaleDateString("ru-RU");
}

export default function V2Auth({ onLogin }: { onLogin: (token: string, user: any) => void }) {
  const t = useV2Theme();
  const a = useAuthLogic(onLogin);
  const isLogin = a.mode === "login";
  const showPending = !!a.pending;

  return (
    <div data-v2-auth style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: t.id === "neo" ? "#040404" : t.id === "classic" ? "#202225" : "#070b14", color: t.text, fontFamily: t.ui, position: "relative", overflow: "hidden" }}>
      {/* Тонкая полоса сверху — за неё окно можно таскать, справа закрыть */}
      <div style={{ height: 32, display: "flex", alignItems: "center", justifyContent: "flex-end", padding: "0 8px", WebkitAppRegion: "drag" } as React.CSSProperties}>
        <button
          type="button"
          title="Закрыть"
          onClick={() => (window as any).electron?.close()}
          style={{ WebkitAppRegion: "no-drag", width: 28, height: 28, border: "none", background: "transparent", color: t.textMuted, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", borderRadius: t.r.sm } as React.CSSProperties}
        ><Icon name="x" size={14} /></button>
      </div>
      <Scanlines t={t} opacity={0.035} />
      <div aria-hidden="true" style={{ position: "absolute", inset: 0, pointerEvents: "none", backgroundImage: `linear-gradient(${t.border} 1px, transparent 1px), linear-gradient(90deg, ${t.border} 1px, transparent 1px)`, backgroundSize: "40px 40px", maskImage: "radial-gradient(ellipse at center, #000 20%, transparent 70%)", WebkitMaskImage: "radial-gradient(ellipse at center, #000 20%, transparent 70%)" }} />
      <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", position: "relative", padding: 16 }}>
        <div style={{ width: 400, maxWidth: "100%", padding: 28, borderRadius: t.r.xl, background: t.bgSidebar, border: `1px solid ${t.borderStrong}`, boxShadow: t.decor ? t.glow(t.accent) : t.shadow, position: "relative", boxSizing: "border-box" }}>
          <Corners t={t} />
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 18 }}>
            <span style={{ width: 34, height: 34, borderRadius: t.r.sm, border: `2px solid ${t.accent}`, color: t.accent, display: "inline-flex", alignItems: "center", justifyContent: "center", fontWeight: 800, fontFamily: t.monoFont, fontSize: 17 }}>G</span>
            <span style={{ fontSize: 18, fontWeight: 700, fontFamily: t.mono ? t.monoFont : t.ui }}>Gandola<span style={{ color: t.accent }}>Chat</span></span>
          </div>

          {showPending ? (
            <>
              <div style={{ width: 56, height: 56, margin: "4px auto 14px", borderRadius: t.mono ? 0 : "50%", background: t.accentSoft, border: `1px solid ${t.accent}66`, display: "flex", alignItems: "center", justifyContent: "center", color: t.accent }}>
                <Icon name="clock" size={26} />
              </div>
              <h1 style={{ margin: "0 0 6px", fontSize: 20, fontWeight: 700, textAlign: "center", fontFamily: t.mono ? t.monoFont : t.ui }}>{t.mono ? "> Заявка_отправлена" : "Заявка отправлена"}</h1>
              <p style={{ margin: "0 0 18px", textAlign: "center", fontSize: 12.5, lineHeight: 1.5, color: t.textDim }}>
                Админ увидит её в списке чатов и одобрит — обычно это занимает до пары часов. Окно можно закрыть: заявка никуда не денется.
              </p>
              <div style={{ padding: "10px 12px", borderRadius: t.r.md, background: t.bgCard, border: `1px solid ${t.border}`, marginBottom: 14 }}>
                {[["никнейм", a.pending!.username, t.text], ["отправлена", fmtAgo(a.pending!.at), t.text], ["статус", "ждёт одобрения", t.warning]].map(([k, v, c]) => (
                  <div key={k} style={{ display: "flex", justifyContent: "space-between", gap: 12, fontSize: 12, padding: "3px 0" }}>
                    <span style={{ color: t.textMuted }}>{k}</span>
                    <span style={{ color: c, fontFamily: t.monoFont, textAlign: "right" }}>{v}</span>
                  </div>
                ))}
              </div>
              <Field t={t} label="Пароль от заявки">
                <div style={inputBox(t)}>
                  {t.mono && <span style={{ color: t.accent, fontFamily: t.monoFont }}>&gt;</span>}
                  <input
                    style={inputStyle(t)}
                    type={a.showPassword ? "text" : "password"}
                    value={a.password}
                    onChange={(e) => a.setPassword(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") a.checkStatus(); }}
                    placeholder="••••••••"
                    aria-label="Пароль от заявки"
                  />
                  <button type="button" title={a.showPassword ? "Скрыть" : "Показать"} onClick={() => a.setShowPassword(!a.showPassword)} style={{ background: "none", border: "none", color: t.textMuted, cursor: "pointer", display: "flex", padding: 0 }}>
                    <Icon name={a.showPassword ? "eye-off" : "eye"} size={14} />
                  </button>
                </div>
              </Field>
              {a.checkNote && <p style={{ margin: "0 0 10px", fontSize: 12, color: a.checkNote.startsWith("Всё ещё") ? t.textDim : t.danger }}>{a.checkNote}</p>}
              <Btn t={t} kind="outline" size="lg" icon="flip" style={{ width: "100%" }} onClick={() => a.checkStatus()} disabled={a.loading}>
                {a.loading ? "Проверяю…" : "Проверить статус"}
              </Btn>
              <div style={{ marginTop: 12, textAlign: "center", fontSize: 12, color: t.textMuted }}>
                Знаешь кого-то из админов? Напомни ему лично.
              </div>
              <div style={{ marginTop: 8, textAlign: "center", fontSize: 12, color: t.textMuted }}>
                <span style={{ color: t.accent, cursor: "pointer" }} onClick={a.leavePending}>{t.mono ? "[войти другим аккаунтом]" : "Войти другим аккаунтом"}</span>
              </div>
            </>
          ) : (
            <>
              <h1 style={{ margin: "0 0 4px", fontSize: 22, fontWeight: 700, fontFamily: t.mono ? t.monoFont : t.ui }}>
                {t.mono ? (isLogin ? "> Добро_пожаловать" : "> Новый_аккаунт") : (isLogin ? "Добро пожаловать" : "Новый аккаунт")}
                {t.mono && <span className="v2-blink" style={{ color: t.accent }}>_</span>}
              </h1>
              <p style={{ margin: "0 0 18px", fontSize: 12, color: t.textDim }}>
                {t.mono ? (isLogin ? "// рады видеть тебя снова" : "// заявку одобряет админ") : (isLogin ? "Рады видеть тебя снова" : "Заявку одобряет админ, потом можно войти")}
              </p>
              <form onSubmit={a.handleSubmit}>
                <Field t={t} label="Имя пользователя">
                  <div style={inputBox(t)}>
                    {t.mono && <span style={{ color: t.accent, fontFamily: t.monoFont }}>&gt;</span>}
                    <input style={inputStyle(t)} value={a.username} onChange={(e) => a.setUsername(e.target.value)} placeholder="gandola" required minLength={2} maxLength={50} autoFocus aria-label="Имя пользователя" />
                  </div>
                </Field>
                <Field t={t} label="Пароль">
                  <div style={inputBox(t)}>
                    {t.mono && <span style={{ color: t.accent, fontFamily: t.monoFont }}>&gt;</span>}
                    <input style={{ ...inputStyle(t), letterSpacing: a.showPassword ? 0 : 2 }} type={a.showPassword ? "text" : "password"} value={a.password} onChange={(e) => a.setPassword(e.target.value)} placeholder="••••••••" required minLength={4} aria-label="Пароль" />
                    <button type="button" title={a.showPassword ? "Скрыть" : "Показать"} onClick={() => a.setShowPassword(!a.showPassword)} style={{ background: "none", border: "none", color: t.textMuted, cursor: "pointer", display: "flex", padding: 0 }}>
                      <Icon name={a.showPassword ? "eye-off" : "eye"} size={14} />
                    </button>
                  </div>
                </Field>
                <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, color: t.textDim, marginBottom: 16, cursor: "pointer", userSelect: "none" }}>
                  <input type="checkbox" checked={a.rememberMe} onChange={(e) => a.setRememberMe(e.target.checked)} style={{ position: "absolute", opacity: 0, width: 0, height: 0 }} />
                  <span aria-hidden="true" style={{ width: 15, height: 15, borderRadius: t.r.xs, background: a.rememberMe ? t.accent : t.bgInput, border: `1px solid ${a.rememberMe ? t.accent : t.borderStrong}`, display: "inline-flex", alignItems: "center", justifyContent: "center", color: t.accentInk }}>
                    {a.rememberMe && <Icon name="check" size={11} strokeWidth={3} />}
                  </span>
                  {t.mono ? "запомнить_меня" : "Запомнить меня"}
                </label>
                {a.error && <p role="alert" style={{ margin: "0 0 12px", fontSize: 12, lineHeight: 1.45, color: t.danger }}>{t.mono ? `! ${a.error}` : a.error}</p>}
                <button
                  type="submit"
                  disabled={a.loading}
                  style={{ width: "100%", height: 40, border: "1px solid transparent", borderRadius: t.r.md, background: t.accent, color: t.accentInk, fontWeight: 700, fontSize: 13.5, cursor: a.loading ? "default" : "pointer", opacity: a.loading ? 0.7 : 1, fontFamily: t.mono ? t.monoFont : t.ui, boxShadow: t.decor ? t.glow(t.accent) : "none" }}
                >
                  {a.loading ? (t.mono ? "[ ... ]" : "Загрузка…") : t.mono ? (isLogin ? "[ Войти ]" : "[ Подать заявку ]") : (isLogin ? "Войти" : "Подать заявку")}
                </button>
              </form>
              <div style={{ marginTop: 14, textAlign: "center", fontSize: 12, color: t.textMuted, fontFamily: t.mono ? t.monoFont : t.ui }}>
                {isLogin ? (
                  <>{t.mono ? "// нет аккаунта? " : "Нет аккаунта? "}<span style={{ color: t.accent, cursor: "pointer" }} onClick={() => { a.setMode("register"); a.setError(""); }}>{t.mono ? "[подать заявку]" : "Подать заявку"}</span></>
                ) : (
                  <>{t.mono ? "// уже есть аккаунт? " : "Уже есть аккаунт? "}<span style={{ color: t.accent, cursor: "pointer" }} onClick={() => { a.setMode("login"); a.setError(""); }}>{t.mono ? "[войти]" : "Войти"}</span></>
                )}
              </div>
            </>
          )}
        </div>
      </div>
      {/* Гондола-талисман в углу — остаётся и в новом интерфейсе */}
      <div aria-hidden="true" style={{ position: "absolute", right: 40, bottom: 24, opacity: 0.55, pointerEvents: "none" }}>
        <svg width="120" height="50" viewBox="0 0 120 50">
          <path d="M6 30 Q 30 24, 60 24 L 104 24 Q 114 30, 114 34 Q 90 42, 60 42 Q 30 40, 6 36 Z" fill={t.bgCard} stroke={t.borderStrong} />
          <rect x="52" y="16" width="20" height="8" rx="1" fill={t.accent} />
          <path d="M22 20 L22 6 L26 6 L26 4 L20 4 L20 20 Z" fill={t.bgElevated} />
          <circle cx="96" cy="14" r="3" fill={t.gas} />
          <line x1="96" y1="17" x2="96" y2="24" stroke={t.textMuted} />
        </svg>
      </div>
      <div style={{ position: "absolute", left: 16, bottom: 16, display: "flex", alignItems: "center", gap: 6, fontSize: 10.5, color: t.textMuted, fontFamily: t.monoFont }}>
        <Kbd t={t}>Enter</Kbd> войти
      </div>
    </div>
  );
}
