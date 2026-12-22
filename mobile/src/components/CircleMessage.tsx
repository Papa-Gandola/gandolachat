import { useEvent } from "expo";
import { useVideoPlayer, VideoView } from "expo-video";
import { useEffect, useRef, useState } from "react";
import { Image, Pressable, Text, View } from "react-native";
import Svg, { Circle } from "react-native-svg";

import { useTheme } from "../theme";

// «Кружок» — видеосообщение в ленте (хозяин 22.12). Круг 200 px, тап
// играет / останавливает, прогресс — ободком по кругу. Плеер (expo-video)
// монтируется ТОЛЬКО на время проигрывания и один на всю ленту: десяток
// смонтированных плееров = десяток декодеров (грабля 0.9.0), а у
// Pressable/Swipeable строки сообщения нет конфликтов с контролами —
// контролов у кружка нет вовсе. Файл живёт 21 день (server/app/circles.py):
// `expired` — вместо круга плитка «Всё куку» (assets/circle-dead.webp).

export const CIRCLE_SIZE = 200;
const RING = 4;

/** Имя файла кружка: circle_<ts>.mp4 (натив) | .webm (PWA/десктоп). */
export function isCircleName(name: string | null | undefined): boolean {
  return !!name && /^circle_\d+\.(mp4|webm|mov|m4v)$/i.test(name);
}

// Играет один кружок разом: старт нового останавливает предыдущий
let stopActive: (() => void) | null = null;

interface Props {
  uri: string;
  expired?: boolean;
  mine: boolean;
}

export function CircleMessage({ uri, expired, mine }: Props) {
  const theme = useTheme();
  const [active, setActive] = useState(false);
  const stopSelf = useRef(() => setActive(false)).current;

  useEffect(() => () => {
    if (stopActive === stopSelf) stopActive = null;
  }, [stopSelf]);

  if (expired) {
    return (
      <Image
        source={require("../../assets/circle-dead.webp")}
        accessibilityLabel="Кружок уже сдох и удалён с сервера"
        style={{ width: CIRCLE_SIZE, height: CIRCLE_SIZE, borderRadius: 18, marginBottom: 6 }}
      />
    );
  }

  const toggle = () => {
    if (active) {
      setActive(false);
      if (stopActive === stopSelf) stopActive = null;
      return;
    }
    if (stopActive && stopActive !== stopSelf) stopActive();
    stopActive = stopSelf;
    setActive(true);
  };

  return (
    <Pressable
      onPress={toggle}
      accessibilityRole="button"
      accessibilityLabel={active ? "Остановить кружок" : "Кружок — воспроизвести"}
      style={{
        width: CIRCLE_SIZE,
        height: CIRCLE_SIZE,
        borderRadius: CIRCLE_SIZE / 2,
        overflow: "hidden",
        backgroundColor: "#000",
        marginBottom: 6,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {active ? (
        <CirclePlayer uri={uri} onEnd={() => setActive(false)} accent={theme.colors.accent} />
      ) : (
        <>
          <View
            style={{
              width: 56,
              height: 56,
              borderRadius: 28,
              backgroundColor: mine ? "rgba(255,255,255,0.18)" : theme.colors.bgElevH,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Text style={{ color: "#fff", fontSize: 24, marginLeft: 4 }}>▶</Text>
          </View>
          <Ring progress={0} accent={theme.colors.accent} />
        </>
      )}
    </Pressable>
  );
}

function Ring({ progress, accent }: { progress: number; accent: string }) {
  const r = CIRCLE_SIZE / 2 - RING / 2;
  const c = 2 * Math.PI * r;
  const p = Math.max(0, Math.min(1, progress));
  return (
    <Svg
      width={CIRCLE_SIZE}
      height={CIRCLE_SIZE}
      pointerEvents="none"
      style={{ position: "absolute", left: 0, top: 0, transform: [{ rotate: "-90deg" }] }}
    >
      <Circle cx={CIRCLE_SIZE / 2} cy={CIRCLE_SIZE / 2} r={r} stroke="rgba(255,255,255,0.25)" strokeWidth={RING} fill="none" />
      {p > 0 ? (
        <Circle
          cx={CIRCLE_SIZE / 2}
          cy={CIRCLE_SIZE / 2}
          r={r}
          stroke={accent}
          strokeWidth={RING}
          fill="none"
          strokeLinecap="round"
          strokeDasharray={`${c} ${c}`}
          strokeDashoffset={c * (1 - p)}
        />
      ) : null}
    </Svg>
  );
}

function CirclePlayer({ uri, onEnd, accent }: { uri: string; onEnd: () => void; accent: string }) {
  const player = useVideoPlayer({ uri }, (p) => {
    p.loop = false;
    p.timeUpdateEventInterval = 0.2;
    p.play();
  });
  const { currentTime } = useEvent(player, "timeUpdate", {
    currentTime: 0,
    currentLiveTimestamp: null,
    currentOffsetFromLive: null,
    bufferedPosition: 0,
  });
  useEffect(() => {
    const sub = player.addListener("playToEnd", onEnd);
    // Веб-плеер expo-video play() из setup до монтирования VideoView
    // пропускает — дожимаем после монтирования (на нативе безвредно)
    try {
      player.play();
    } catch {
      // ещё не готов — setup уже позвал play()
    }
    return () => sub.remove();
  }, [player, onEnd]);
  const dur = player.duration || 0;
  return (
    <>
      <VideoView
        player={player}
        style={{ width: CIRCLE_SIZE, height: CIRCLE_SIZE }}
        contentFit="cover"
        nativeControls={false}
        allowsPictureInPicture={false}
        // SurfaceView не режется скруглением родителя — только TextureView
        surfaceType="textureView"
      />
      <Ring progress={dur > 0 ? currentTime / dur : 0} accent={accent} />
    </>
  );
}
