import React, { useEffect, useRef, useState } from "react";
import Icon from "./Icon";
import deadImg from "../assets/circle-dead.webp";

// «Кружок» — видеосообщение (хозяин 22.12): круг 200 px, клик играет /
// ставит на паузу, прогресс — ободком. Играет один разом (как голосовые
// и видео). Файл живёт 21 день (server/app/circles.py): `expired` —
// плитка «Всё куку» вместо круга. Chromium в Electron играет и mp4 с
// телефона, и webm из MediaRecorder.

export const CIRCLE_SIZE = 200;
const RING = 4;

/** circle_<ts>.mp4 (телефон) | .webm (PWA/десктоп) */
export function isCircleName(name: string | null | undefined): boolean {
  return !!name && /^circle_\d+\.(mp4|webm|mov|m4v)$/i.test(name);
}

let current: HTMLVideoElement | null = null;

export function CircleMessage({ src, poster, expired, accent }: { src: string; poster?: string | null; expired?: boolean; accent: string }) {
  const ref = useRef<HTMLVideoElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState(false);

  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    const onPlay = () => {
      if (current && current !== v) current.pause();
      current = v;
      setPlaying(true);
    };
    const onPause = () => setPlaying(false);
    const onTime = () => {
      if (v.duration && Number.isFinite(v.duration)) setProgress(v.currentTime / v.duration);
    };
    const onEnd = () => {
      setPlaying(false);
      setProgress(0);
      v.currentTime = 0;
    };
    const onErr = () => setError(true);
    v.addEventListener("play", onPlay);
    v.addEventListener("pause", onPause);
    v.addEventListener("timeupdate", onTime);
    v.addEventListener("ended", onEnd);
    v.addEventListener("error", onErr);
    return () => {
      v.pause();
      if (current === v) current = null;
      v.removeEventListener("play", onPlay);
      v.removeEventListener("pause", onPause);
      v.removeEventListener("timeupdate", onTime);
      v.removeEventListener("ended", onEnd);
      v.removeEventListener("error", onErr);
    };
  }, [src]);

  if (expired) {
    return (
      <img
        src={deadImg}
        alt="Кружок уже сдох и удалён с сервера"
        title="Кружок живёт 21 день — этот уже удалён с сервера"
        data-circle="expired"
        style={{ width: CIRCLE_SIZE, height: CIRCLE_SIZE, borderRadius: 18, display: "block", marginTop: 4 }}
      />
    );
  }

  const toggle = () => {
    const v = ref.current;
    if (!v) return;
    if (v.paused) v.play().catch(() => setError(true));
    else v.pause();
  };

  const r = CIRCLE_SIZE / 2 - RING / 2;
  const c = 2 * Math.PI * r;

  return (
    <div
      data-circle={playing ? "playing" : "idle"}
      onClick={toggle}
      onDoubleClick={(e) => e.stopPropagation()}
      title={playing ? "Пауза" : "Кружок — воспроизвести"}
      style={{ position: "relative", width: CIRCLE_SIZE, height: CIRCLE_SIZE, marginTop: 4, cursor: "pointer", userSelect: "none" }}
    >
      <video
        ref={ref}
        src={src}
        // кадр-превью с сервера — иначе до клика круг чёрный (preload=metadata кадр не даёт)
        poster={poster ?? undefined}
        preload="metadata"
        playsInline
        style={{ width: CIRCLE_SIZE, height: CIRCLE_SIZE, borderRadius: "50%", objectFit: "cover", background: "#000", display: "block" }}
      />
      {!playing && (
        <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", pointerEvents: "none" }}>
          <div style={{ width: 56, height: 56, borderRadius: 28, background: "rgba(0,0,0,0.45)", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center" }}>
            {error ? <Icon name="warning" size={24} /> : <Icon name="play" size={26} style={{ marginLeft: 3 }} />}
          </div>
        </div>
      )}
      <svg width={CIRCLE_SIZE} height={CIRCLE_SIZE} style={{ position: "absolute", left: 0, top: 0, transform: "rotate(-90deg)", pointerEvents: "none" }}>
        <circle cx={CIRCLE_SIZE / 2} cy={CIRCLE_SIZE / 2} r={r} stroke="rgba(255,255,255,0.25)" strokeWidth={RING} fill="none" />
        {progress > 0 && (
          <circle cx={CIRCLE_SIZE / 2} cy={CIRCLE_SIZE / 2} r={r} stroke={accent} strokeWidth={RING} fill="none" strokeLinecap="round"
                  strokeDasharray={`${c} ${c}`} strokeDashoffset={c * (1 - progress)} />
        )}
      </svg>
    </div>
  );
}
