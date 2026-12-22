import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Modal, Platform, Pressable, Text, View } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";

import { CircleCamera, CircleCameraHandle, CircleFacing, CircleFile } from "./CircleCamera";
import { Icon } from "../v2/Icon";
import { useTheme } from "../theme";

// Шторка записи кружка (хозяин 22.12): круглое живое превью с фронталки,
// ● — начать, ■ — закончить и отправить, × — отмена; лимит CIRCLE_MAX_SEC,
// по его истечении запись отправляется сама. Прогресс — ободком.
//
// Превью на нативе — CameraView (CameraX PreviewView = SurfaceView), а он
// НЕ режется скруглением родителя (та же история, что с RTCView), поэтому
// круг делаем МАСКОЙ: SVG с evenodd-дыркой того же цвета, что фон шторки,
// поверх квадратного превью. На вебе маска тоже работает.

export const CIRCLE_MAX_SEC = 30;
const SIZE = 260;
const BG = "#0b0f14";
const RING = 5;

interface Props {
  visible: boolean;
  onCancel: () => void;
  onDone: (file: CircleFile) => void;
}

export function CircleRecorder({ visible, onCancel, onDone }: Props) {
  const theme = useTheme();
  const camRef = useRef<CircleCameraHandle | null>(null);
  const [ready, setReady] = useState(false);
  const [recording, setRecording] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const startedAt = useRef(0);
  // Фронталка по умолчанию, основная — по 🔄 (хозяин 22.12); на время записи не меняем
  const [facing, setFacing] = useState<CircleFacing>("front");

  // Сброс при каждом открытии
  useEffect(() => {
    if (visible) {
      setReady(false);
      setFacing("front");
      setRecording(false);
      setStopping(false);
      setError(null);
      setElapsed(0);
    }
  }, [visible]);

  useEffect(() => {
    if (!recording) return;
    const id = setInterval(() => setElapsed((Date.now() - startedAt.current) / 1000), 100);
    return () => clearInterval(id);
  }, [recording]);

  const start = () => {
    if (!ready || recording) return;
    setError(null);
    startedAt.current = Date.now();
    setElapsed(0);
    setRecording(true);
    camRef.current?.start();
  };
  const stop = () => {
    if (!recording || stopping) return;
    setStopping(true);
    camRef.current?.stop();
  };
  const cancel = () => {
    camRef.current?.cancel();
    setRecording(false);
    onCancel();
  };
  const finished = (file: CircleFile) => {
    setRecording(false);
    setStopping(false);
    if (Date.now() - startedAt.current < 700) {
      setError("Слишком коротко — зажми подольше");
      return;
    }
    onDone(file);
  };

  const r = SIZE / 2 - RING / 2;
  const c = 2 * Math.PI * r;
  const p = Math.min(1, elapsed / CIRCLE_MAX_SEC);
  const left = Math.max(0, CIRCLE_MAX_SEC - Math.floor(elapsed));

  return (
    <Modal visible={visible} animationType="fade" transparent={false} onRequestClose={cancel} statusBarTranslucent>
      <View style={{ flex: 1, backgroundColor: BG, alignItems: "center", justifyContent: "center" }}>
        <Text style={{ position: "absolute", top: Platform.OS === "web" ? 24 : 56, color: "#fff", fontFamily: theme.fonts.mono, fontSize: 13, letterSpacing: 1, opacity: 0.8 }}>
          {recording ? `ЗАПИСЬ · ${left} с` : ready ? "КРУЖОК" : "КАМЕРА…"}
        </Text>

        <View style={{ width: SIZE, height: SIZE }}>
          {visible ? (
            <CircleCamera
              // смена камеры = пересоздать компонент: на нативе смена facing у
              // живой CameraView в режиме видео не срабатывала (хозяин 22.12),
              // key гарантирует новую камеру; onReady придёт заново
              key={facing}
              ref={camRef}
              size={SIZE}
              maxSec={CIRCLE_MAX_SEC}
              facing={facing}
              onReady={() => setReady(true)}
              onFinished={finished}
              onError={(m) => {
                setRecording(false);
                setStopping(false);
                setError(m);
              }}
            />
          ) : null}
          {/* маска: всё вне круга — цветом фона */}
          <Svg width={SIZE} height={SIZE} pointerEvents="none" style={{ position: "absolute", left: 0, top: 0 }}>
            <Path
              d={`M0 0H${SIZE}V${SIZE}H0Z M${SIZE / 2} ${RING} a${SIZE / 2 - RING} ${SIZE / 2 - RING} 0 1 0 0.001 0 Z`}
              fill={BG}
              fillRule="evenodd"
            />
            <Circle cx={SIZE / 2} cy={SIZE / 2} r={r} stroke="rgba(255,255,255,0.25)" strokeWidth={RING} fill="none" />
          </Svg>
          {recording ? (
            <Svg width={SIZE} height={SIZE} pointerEvents="none" style={{ position: "absolute", left: 0, top: 0, transform: [{ rotate: "-90deg" }] }}>
              <Circle
                cx={SIZE / 2}
                cy={SIZE / 2}
                r={r}
                stroke={theme.colors.accent}
                strokeWidth={RING}
                fill="none"
                strokeLinecap="round"
                strokeDasharray={`${c} ${c}`}
                strokeDashoffset={c * (1 - p)}
              />
            </Svg>
          ) : null}
          {!ready && !error ? (
            <View pointerEvents="none" style={{ position: "absolute", left: 0, top: 0, width: SIZE, height: SIZE, alignItems: "center", justifyContent: "center" }}>
              <ActivityIndicator color="#fff" />
            </View>
          ) : null}
        </View>

        {error ? (
          <Text style={{ marginTop: 16, color: theme.colors.danger, fontFamily: theme.fonts.body, fontSize: 13, textAlign: "center", paddingHorizontal: 24 }}>{error}</Text>
        ) : (
          <Text style={{ marginTop: 16, color: "rgba(255,255,255,0.6)", fontFamily: theme.fonts.body, fontSize: 12, textAlign: "center", paddingHorizontal: 24 }}>
            {recording ? "Нажми ■, чтобы отправить" : `До ${CIRCLE_MAX_SEC} секунд · живёт 21 день`}
          </Text>
        )}

        <View style={{ position: "absolute", bottom: 48, left: 0, right: 0, flexDirection: "row", alignItems: "center", justifyContent: "space-around" }}>
          <Pressable
            onPress={cancel}
            accessibilityRole="button"
            accessibilityLabel="Отменить кружок"
            style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: "rgba(255,255,255,0.12)", alignItems: "center", justifyContent: "center" }}
          >
            <Text style={{ color: "#fff", fontSize: 22, fontWeight: "700" }}>×</Text>
          </Pressable>
          <Pressable
            onPress={recording ? stop : start}
            disabled={!ready || stopping}
            accessibilityRole="button"
            accessibilityLabel={recording ? "Отправить кружок" : "Записать кружок"}
            style={{
              width: 78,
              height: 78,
              borderRadius: 39,
              borderWidth: 5,
              borderColor: "#fff",
              backgroundColor: !ready ? "rgba(255,255,255,0.25)" : recording ? theme.colors.danger : "rgba(255,255,255,0.9)",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            {stopping ? (
              <ActivityIndicator color="#fff" />
            ) : recording ? (
              <View style={{ width: 26, height: 26, borderRadius: 4, backgroundColor: "#fff" }} />
            ) : (
              <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: theme.colors.danger }} />
            )}
          </Pressable>
          <Pressable
            onPress={() => {
              setReady(false);
              setFacing((f) => (f === "front" ? "back" : "front"));
            }}
            disabled={recording || !ready}
            accessibilityRole="button"
            accessibilityLabel={facing === "front" ? "Переключить на основную камеру" : "Переключить на фронтальную камеру"}
            style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: "rgba(255,255,255,0.12)", alignItems: "center", justifyContent: "center", opacity: recording || !ready ? 0.35 : 1 }}
          >
            <Icon name="flip" size={22} color="#fff" />
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}
