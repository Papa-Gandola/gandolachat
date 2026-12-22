import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Text, View } from "react-native";

import type { CircleCameraHandle, CircleCameraProps, CircleFacing, CircleFile } from "./CircleCamera";

export type { CircleCameraHandle, CircleCameraProps, CircleFacing, CircleFile };

// Камера для кружка — ВЕБ (PWA, iPhone): getUserMedia + <video> для превью
// и MediaRecorder для записи. Chromium/Firefox пишут webm (VP8/VP9 +
// Opus), Safari — mp4; расширение берём из выбранного mimeType.
// Видео-элемент — настоящий DOM-элемент через React.createElement, как в
// web-stubs/react-native-webrtc.js.

const MIME_CANDIDATES = [
  "video/webm;codecs=vp9,opus",
  "video/webm;codecs=vp8,opus",
  "video/webm",
  "video/mp4",
];

function pickMime(): string | undefined {
  const MR = (globalThis as unknown as { MediaRecorder?: { isTypeSupported?: (m: string) => boolean } }).MediaRecorder;
  if (!MR || !MR.isTypeSupported) return undefined;
  return MIME_CANDIDATES.find((m) => MR.isTypeSupported!(m));
}

export const CircleCamera = forwardRef<CircleCameraHandle, CircleCameraProps>(function CircleCameraWeb(
  { size, maxSec, facing, onReady, onFinished, onError },
  ref,
) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const cancelledRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  // Поток берём заново при смене камеры (facing): старые дорожки гасим.
  // Во время записи переключатель в шторке заблокирован.
  useEffect(() => {
    let alive = true;
    const md = navigator.mediaDevices;
    if (!md?.getUserMedia || typeof MediaRecorder === "undefined") {
      setFailed("Этот браузер не умеет записывать видео.");
      onError("Этот браузер не умеет записывать видео.");
      return;
    }
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    md.getUserMedia({
      video: { facingMode: facing === "front" ? "user" : "environment", width: { ideal: 480 }, height: { ideal: 480 } },
      audio: true,
    })
      .then((stream) => {
        if (!alive) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
        onReady();
      })
      .catch((e) => {
        const msg = e instanceof Error && e.name === "NotAllowedError" ? "Камера или микрофон запрещены в браузере." : String(e?.message ?? e);
        setFailed(msg);
        onError(msg);
      });
    return () => {
      alive = false;
      // размонтирование посреди записи = отмена, обрезок не отправляем
      cancelledRef.current = true;
      if (timerRef.current) clearTimeout(timerRef.current);
      try {
        recRef.current?.state !== "inactive" && recRef.current?.stop();
      } catch {
        // уже остановлен
      }
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [facing]);

  const finish = () => {
    const rec = recRef.current;
    recRef.current = null;
    if (timerRef.current) clearTimeout(timerRef.current);
    if (!rec || cancelledRef.current) return;
    const mime = rec.mimeType || "video/webm";
    const blob = new Blob(chunksRef.current, { type: mime });
    chunksRef.current = [];
    if (!blob.size) {
      onError("Пустая запись");
      return;
    }
    const ext = mime.includes("mp4") ? "mp4" : "webm";
    onFinished({ uri: URL.createObjectURL(blob), name: `circle_${Date.now()}.${ext}`, type: mime.split(";")[0], blob });
  };

  useImperativeHandle(ref, () => ({
    start() {
      const stream = streamRef.current;
      if (!stream || recRef.current) return;
      cancelledRef.current = false;
      chunksRef.current = [];
      let rec: MediaRecorder;
      try {
        const mimeType = pickMime();
        rec = new MediaRecorder(stream, { ...(mimeType ? { mimeType } : {}), videoBitsPerSecond: 600_000, audioBitsPerSecond: 64_000 });
      } catch (e) {
        onError(e instanceof Error ? e.message : String(e));
        return;
      }
      rec.ondataavailable = (ev) => {
        if (ev.data && ev.data.size) chunksRef.current.push(ev.data);
      };
      rec.onstop = finish;
      recRef.current = rec;
      rec.start(250);
      timerRef.current = setTimeout(() => {
        try {
          rec.state !== "inactive" && rec.stop();
        } catch {
          // ignore
        }
      }, maxSec * 1000);
    },
    stop() {
      try {
        recRef.current?.state !== "inactive" && recRef.current?.stop();
      } catch {
        // ignore
      }
    },
    cancel() {
      cancelledRef.current = true;
      try {
        recRef.current?.state !== "inactive" && recRef.current?.stop();
      } catch {
        // ignore
      }
      recRef.current = null;
    },
  }));

  if (failed) {
    return (
      <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center", padding: 20 }}>
        <Text style={{ color: "#fff", fontSize: 13, textAlign: "center" }}>{failed}</Text>
      </View>
    );
  }

  return React.createElement("video", {
    ref: videoRef,
    autoPlay: true,
    playsInline: true,
    muted: true,
    "data-testid": "circle-preview",
    // зеркалим только фронталку — основная камера показывает мир как есть
    style: { width: size, height: size, objectFit: "cover", display: "block", transform: facing === "front" ? "scaleX(-1)" : "none", background: "#000" },
  });
});
