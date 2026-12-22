import { CameraView, useCameraPermissions, useMicrophonePermissions } from "expo-camera";
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";

import { useTheme } from "../theme";

// Камера для записи кружка — НАТИВ (expo-camera / CameraX). Веб-вариант —
// CircleCamera.web.tsx (MediaRecorder): на вебе expo-camera писать видео
// не умеет («record is not supported on web»).
//
// recordAsync резолвится, когда запись КОНЧИЛАСЬ — по stopRecording() или
// по maxDuration; поэтому результат уходит колбэком onFinished в обоих
// случаях, а start/stop/cancel — только команды.

export interface CircleFile {
  uri: string;
  name: string;
  type: string;
  /** PWA: сам Blob (uploadFile на вебе кладёт его в FormData) */
  blob?: Blob;
}

export interface CircleCameraHandle {
  start(): void;
  stop(): void;
  cancel(): void;
}

export type CircleFacing = "front" | "back";

export interface CircleCameraProps {
  size: number;
  maxSec: number;
  /** Какая камера: фронталка по умолчанию, основная — по кнопке 🔄 */
  facing: CircleFacing;
  onReady: () => void;
  onFinished: (file: CircleFile) => void;
  onError: (msg: string) => void;
}

export const CircleCamera = forwardRef<CircleCameraHandle, CircleCameraProps>(function CircleCamera(
  { size, maxSec, facing, onReady, onFinished, onError },
  ref,
) {
  const theme = useTheme();
  const cameraRef = useRef<CameraView | null>(null);
  const [cam, requestCam] = useCameraPermissions();
  const [mic, requestMic] = useMicrophonePermissions();
  const cancelledRef = useRef(false);
  const recordingRef = useRef(false);
  // Спрашиваем каждое разрешение ОДИН раз при открытии: после «Запретить»
  // объект разрешения обновляется, и эффект без флага спросил бы снова
  // сразу же (второй отказ на Android = «больше не спрашивать» навсегда).
  // Повторно — только по кнопке «РАЗРЕШИТЬ».
  const askedCamRef = useRef(false);
  const askedMicRef = useRef(false);

  useEffect(() => {
    if (cam && !cam.granted && cam.canAskAgain && !askedCamRef.current) {
      askedCamRef.current = true;
      void requestCam();
    }
  }, [cam, requestCam]);
  useEffect(() => {
    if (cam?.granted && mic && !mic.granted && mic.canAskAgain && !askedMicRef.current) {
      askedMicRef.current = true;
      void requestMic();
    }
  }, [cam?.granted, mic, requestMic]);

  useImperativeHandle(ref, () => ({
    start() {
      const c = cameraRef.current;
      if (!c || recordingRef.current) return;
      recordingRef.current = true;
      cancelledRef.current = false;
      c.recordAsync({ maxDuration: maxSec })
        .then((r) => {
          recordingRef.current = false;
          if (cancelledRef.current) return;
          if (!r?.uri) {
            // Система прервала запись (звонок, камера отобрана) — иначе
            // шторка зависла бы в «идёт запись» с заблокированной кнопкой
            onError("Запись не удалась — попробуй ещё раз");
            return;
          }
          onFinished({ uri: r.uri, name: `circle_${Date.now()}.mp4`, type: "video/mp4" });
        })
        .catch((e) => {
          recordingRef.current = false;
          if (!cancelledRef.current) onError(e instanceof Error ? e.message : String(e));
        });
    },
    stop() {
      cameraRef.current?.stopRecording();
    },
    cancel() {
      cancelledRef.current = true;
      cameraRef.current?.stopRecording();
    },
  }));

  const granted = !!cam?.granted && !!mic?.granted;
  if (!granted) {
    const denied = (cam && !cam.granted && !cam.canAskAgain) || (mic && !mic.granted && !mic.canAskAgain);
    return (
      <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center", padding: 20 }}>
        <Text style={{ color: "#fff", fontFamily: theme.fonts.body, fontSize: 13, textAlign: "center" }}>
          {denied ? "Камера или микрофон запрещены — разреши их в настройках Android." : "Нужны камера и микрофон."}
        </Text>
        {!denied ? (
          <Pressable
            onPress={() => {
              void requestCam().then(() => requestMic());
            }}
            style={{ marginTop: 12, paddingHorizontal: 16, paddingVertical: 8, borderRadius: 8, backgroundColor: theme.colors.accent }}
          >
            <Text style={{ fontFamily: theme.fonts.mono, fontWeight: "700", color: theme.colors.accentText }}>РАЗРЕШИТЬ</Text>
          </Pressable>
        ) : null}
      </View>
    );
  }

  return (
    <CameraView
      ref={cameraRef}
      style={{ width: size, height: size }}
      facing={facing}
      mode="video"
      videoQuality="480p"
      mute={false}
      // Превью зеркальное, запись — нет (как в Telegram)
      mirror={false}
      onCameraReady={onReady}
      onMountError={(e) => onError(e?.message ?? "Камера не открылась")}
    />
  );
});
