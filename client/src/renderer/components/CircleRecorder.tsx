import React, { useEffect, useRef, useState } from "react";
import Icon from "./Icon";
import { getDevicePrefs } from "../services/prefs";

// Запись кружка с вебки (хозяин 22.12): оверлей с круглым живым превью,
// ● — начать, ■ — закончить и отправить, × — отмена; до CIRCLE_MAX_SEC,
// по истечении уходит сам. MediaRecorder → webm (VP8/VP9 + Opus), 480p,
// ~600 кбит/с — кружок на 30 с весит 2–3 МБ. Камера и микрофон — из
// настроек «Звук и устройства», если выбраны.

export const CIRCLE_MAX_SEC = 30;
const SIZE = 280;
const RING = 5;
const MIMES = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm", "video/mp4"];

export function CircleRecorder({ accent, isNeo, onCancel, onDone }: {
  accent: string;
  isNeo: boolean;
  onCancel: () => void;
  onDone: (file: File) => void;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const cancelledRef = useRef(false);
  const startedAt = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [ready, setReady] = useState(false);
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    let alive = true;
    const prefs = getDevicePrefs();
    const video: MediaTrackConstraints = { width: { ideal: 480 }, height: { ideal: 480 }, ...(prefs.cam ? { deviceId: { exact: prefs.cam } } : { facingMode: "user" }) };
    const audio: MediaTrackConstraints | boolean = prefs.mic ? { deviceId: { exact: prefs.mic } } : true;
    const ask = (v: MediaTrackConstraints, a: MediaTrackConstraints | boolean) => navigator.mediaDevices.getUserMedia({ video: v, audio: a });
    ask(video, audio)
      // выбранное в настройках устройство могло пропасть — обычный запрос
      .catch(() => ask({ width: { ideal: 480 }, height: { ideal: 480 } }, true))
      .then((stream) => {
        if (!alive) { stream.getTracks().forEach((t) => t.stop()); return; }
        streamRef.current = stream;
        if (videoRef.current) { videoRef.current.srcObject = stream; videoRef.current.play().catch(() => {}); }
        setReady(true);
      })
      .catch((e: unknown) => {
        const name = (e as { name?: string })?.name;
        setError(name === "NotAllowedError" ? "Нет доступа к камере или микрофону" : name === "NotFoundError" ? "Камера не найдена" : String((e as Error)?.message ?? e));
      });
    return () => {
      alive = false;
      // Размонтирование посреди записи (сменили чат, открыли Гандолиум) —
      // это отмена: иначе onstop собрал бы обрезок и отправил его в чат
      cancelledRef.current = true;
      if (timerRef.current) clearTimeout(timerRef.current);
      try { if (recRef.current && recRef.current.state !== "inactive") recRef.current.stop(); } catch { /* ignore */ }
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!recording) return;
    const id = setInterval(() => setElapsed((Date.now() - startedAt.current) / 1000), 100);
    return () => clearInterval(id);
  }, [recording]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); cancel(); }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const start = () => {
    const stream = streamRef.current;
    if (!stream || recording) return;
    const mimeType = typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported ? MIMES.find((m) => MediaRecorder.isTypeSupported(m)) : undefined;
    let rec: MediaRecorder;
    try {
      rec = new MediaRecorder(stream, { ...(mimeType ? { mimeType } : {}), videoBitsPerSecond: 600_000, audioBitsPerSecond: 64_000 });
    } catch (e) {
      setError(String((e as Error)?.message ?? e));
      return;
    }
    chunksRef.current = [];
    cancelledRef.current = false;
    rec.ondataavailable = (ev) => { if (ev.data && ev.data.size) chunksRef.current.push(ev.data); };
    rec.onstop = () => {
      recRef.current = null;
      if (timerRef.current) clearTimeout(timerRef.current);
      setRecording(false);
      if (cancelledRef.current) return;
      if (Date.now() - startedAt.current < 700) { setError("Слишком коротко"); return; }
      const mime = rec.mimeType || "video/webm";
      const blob = new Blob(chunksRef.current, { type: mime });
      chunksRef.current = [];
      if (!blob.size) { setError("Пустая запись"); return; }
      const ext = mime.includes("mp4") ? "mp4" : "webm";
      onDone(new File([blob], `circle_${Date.now()}.${ext}`, { type: mime.split(";")[0] }));
    };
    recRef.current = rec;
    startedAt.current = Date.now();
    setElapsed(0);
    setError(null);
    setRecording(true);
    rec.start(250);
    timerRef.current = setTimeout(() => { try { if (rec.state !== "inactive") rec.stop(); } catch { /* ignore */ } }, CIRCLE_MAX_SEC * 1000);
  };
  const stop = () => { try { if (recRef.current && recRef.current.state !== "inactive") recRef.current.stop(); } catch { /* ignore */ } };
  const cancel = () => {
    cancelledRef.current = true;
    stop();
    onCancel();
  };

  const r = SIZE / 2 - RING / 2;
  const c = 2 * Math.PI * r;
  const p = Math.min(1, elapsed / CIRCLE_MAX_SEC);
  const left = Math.max(0, CIRCLE_MAX_SEC - Math.floor(elapsed));
  const btn: React.CSSProperties = { border: "none", cursor: "pointer", display: "inline-flex", alignItems: "center", justifyContent: "center", color: "#fff", fontFamily: "inherit" };

  return (
    <div data-circle-recorder onMouseDown={(e) => { if (e.target === e.currentTarget) cancel(); }}
         style={{ position: "fixed", inset: 0, zIndex: 1200, background: "rgba(5,8,12,0.92)", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 18 }}>
      <div style={{ color: "#fff", fontSize: 12, letterSpacing: 1.5, opacity: 0.8, fontWeight: 700 }}>
        {recording ? `ЗАПИСЬ · ${left} с` : ready ? "КРУЖОК" : "КАМЕРА…"}
      </div>
      <div style={{ position: "relative", width: SIZE, height: SIZE }}>
        <video ref={videoRef} autoPlay playsInline muted data-testid="circle-preview"
               style={{ width: SIZE, height: SIZE, objectFit: "cover", borderRadius: "50%", background: "#000", transform: "scaleX(-1)", display: "block" }} />
        <svg width={SIZE} height={SIZE} style={{ position: "absolute", left: 0, top: 0, transform: "rotate(-90deg)", pointerEvents: "none" }}>
          <circle cx={SIZE / 2} cy={SIZE / 2} r={r} stroke="rgba(255,255,255,0.25)" strokeWidth={RING} fill="none" />
          {recording && (
            <circle cx={SIZE / 2} cy={SIZE / 2} r={r} stroke={accent} strokeWidth={RING} fill="none" strokeLinecap="round"
                    strokeDasharray={`${c} ${c}`} strokeDashoffset={c * (1 - p)} />
          )}
        </svg>
      </div>
      <div style={{ color: error ? "#ff6b6b" : "rgba(255,255,255,0.6)", fontSize: 12, minHeight: 16 }}>
        {error ?? (recording ? "Нажми ■, чтобы отправить" : `До ${CIRCLE_MAX_SEC} секунд · живёт 21 день · Esc — отмена`)}
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 28 }}>
        <button type="button" onClick={cancel} title="Отменить" aria-label="Отменить кружок"
                style={{ ...btn, width: 48, height: 48, borderRadius: isNeo ? 0 : 24, background: "rgba(255,255,255,0.12)" }}>
          <Icon name="x" size={20} />
        </button>
        <button type="button" onClick={recording ? stop : start} disabled={!ready} title={recording ? "Отправить" : "Записать"}
                aria-label={recording ? "Отправить кружок" : "Записать кружок"}
                style={{ ...btn, width: 72, height: 72, borderRadius: isNeo ? 0 : 36, border: "4px solid #fff", background: !ready ? "rgba(255,255,255,0.25)" : recording ? "#e0262e" : "rgba(255,255,255,0.9)", cursor: ready ? "pointer" : "default" }}>
          {recording ? <span style={{ width: 24, height: 24, background: "#fff", borderRadius: 3 }} /> : <span style={{ width: 26, height: 26, background: "#e0262e", borderRadius: 13 }} />}
        </button>
        <span style={{ width: 48 }} />
      </div>
    </div>
  );
}
