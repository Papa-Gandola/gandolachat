import { VideoView } from "expo-video";
import { useEffect, useRef } from "react";
import { Image, LayoutAnimation, Platform, Pressable, Text, UIManager, useWindowDimensions, View } from "react-native";
import Svg, { Circle } from "react-native-svg";

import { isCircleFloating, noteCircleScroll, playCircle, setCircleInView, toggleCircle, useCircleState } from "../services/circlePlayback";
import { useTheme } from "../theme";
import { unloadAllVoicePlayers } from "./VoiceMessage";

// «Кружок» — видеосообщение в ленте (хозяин 22.12). Круг 200 px, на время
// игры растёт до CIRCLE_BIG (как в Telegram), тап — пауза/продолжить.
// Прогресс — ободком по кругу. Плеер живёт в services/circlePlayback (один
// на всё приложение): VideoView тут монтируется, только пока кружок виден
// в ленте и чат в фокусе, иначе его показывает плавающий CircleFloat.
// Десяток смонтированных плееров = десяток декодеров (грабля 0.9.0), а у
// Pressable/Swipeable строки сообщения нет конфликтов с контролами —
// контролов у кружка нет вовсе. Файл живёт 21 день (server/app/circles.py):
// `expired` — вместо круга плитка «Всё куку» (assets/circle-dead.webp).

export const CIRCLE_SIZE = 200;
export const CIRCLE_BIG = 280;
const RING = 4;

if (Platform.OS === "android" && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

/** Имя файла кружка: circle_<ts>.mp4 (натив) | .webm (PWA/десктоп). */
export function isCircleName(name: string | null | undefined): boolean {
  return !!name && /^circle_\d+\.(mp4|webm|mov|m4v)$/i.test(name);
}

interface Props {
  /** id сообщения — ключ активного кружка в сторе */
  id: string;
  chatId: number;
  uri: string;
  /** кадр-превью с сервера — вместо чёрного круга до тапа */
  poster?: string | null;
  expired?: boolean;
  mine: boolean;
}

export function CircleMessage({ id, chatId, uri, poster, expired, mine }: Props) {
  const theme = useTheme();
  const st = useCircleState();
  const active = st.id === id;
  const floating = active && isCircleFloating(st);
  const { width: winW } = useWindowDimensions();
  // Пузырь ≤78% ширины — на узком экране «большой» кружок ужимается
  const big = Math.min(CIRCLE_BIG, Math.floor(winW * 0.78));
  const size = active ? big : CIRCLE_SIZE;
  const ref = useRef<View>(null);

  // Видимость в ленте: по каждому скроллу (и смене окна) активный кружок
  // меряет себя — центр круга внутри окна ленты = виден
  useEffect(() => {
    if (!active) return;
    const vp = st.viewport;
    const node = ref.current;
    if (!vp || !node) return;
    node.measureInWindow((_x, y, _w, h) => {
      const cy = y + h / 2;
      setCircleInView(cy > vp.top && cy < vp.bottom);
    });
  }, [active, st.scrollTick, st.viewport, size]);

  // Размонтировали активный кружок (ушли из чата) — в ленте его нет
  useEffect(() => {
    if (!active) return;
    return () => setCircleInView(false);
  }, [active]);

  if (expired) {
    return (
      <Image
        source={require("../../assets/circle-dead.webp")}
        accessibilityLabel="Кружок уже сдох и удалён с сервера"
        style={{ width: CIRCLE_SIZE, height: CIRCLE_SIZE, borderRadius: 18, marginBottom: 6 }}
      />
    );
  }

  const onPress = () => {
    if (active) {
      toggleCircle();
      return;
    }
    // Живой плеер голосового держит аудиосессию — глушим, как перед записью
    unloadAllVoicePlayers();
    if (Platform.OS !== "web") LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    playCircle(id, chatId, uri);
  };

  return (
    <Pressable
      ref={ref}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={!active ? "Кружок — воспроизвести" : st.paused ? "Продолжить кружок" : "Остановить кружок"}
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        overflow: "hidden",
        backgroundColor: "#000",
        marginBottom: 6,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {poster && (!active || floating) ? (
        <Image source={{ uri: poster }} style={{ position: "absolute", left: 0, top: 0, width: size, height: size }} resizeMode="cover" />
      ) : null}
      {active && !floating && st.player ? <CircleVideo player={st.player} size={size} paused={st.paused} resumeAt={st.time} /> : null}
      {!active || floating || st.paused ? (
        <View
          style={{
            width: 56,
            height: 56,
            borderRadius: 28,
            backgroundColor: poster || active ? "rgba(0,0,0,0.45)" : mine ? "rgba(255,255,255,0.18)" : theme.colors.bgElevH,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Text style={{ color: "#fff", fontSize: 24, marginLeft: 4 }}>▶</Text>
        </View>
      ) : null}
      {active && floating ? (
        <Text style={{ position: "absolute", bottom: 18, color: "rgba(255,255,255,0.7)", fontFamily: theme.fonts.mono, fontSize: 11 }}>играет сверху</Text>
      ) : null}
      <CircleRing size={size} progress={active ? st.progress : 0} accent={theme.colors.accent} />
    </Pressable>
  );
}

/** VideoView на общем плеере. На вебе каждый VideoView — свой <video>:
 *  при переезде лента ↔ плавающий старый элемент размонтируется РАНЬШЕ,
 *  чем новый успевает с ним синхронизироваться (expo-video web берёт время
 *  и play/pause у «первого смонтированного»), и новый стоит на нуле —
 *  поэтому после коммита сами ставим позицию из стора и дожимаем play().
 *  На нативе плеер один (ExoPlayer), позиция и так на месте. */
export function CircleVideo({ player, size, paused, resumeAt = 0 }: { player: import("expo-video").VideoPlayer; size: number; paused: boolean; resumeAt?: number }) {
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  // Позиция — СНИМКОМ на момент первого рендера: как только новый <video>
  // смонтируется, таймер timeUpdate плеера пришлёт его «0», и стор затрёт
  // старую позицию раньше, чем мы успеем её поставить
  const resumeRef = useRef(resumeAt);
  useEffect(() => {
    // Веб: удалённый из DOM старый <video> асинхронно шлёт `pause`, а
    // обработчик expo-video транслирует её на все смонтированные элементы —
    // то есть на новый. Ждём, пока это событие пройдёт, и только потом
    // ставим позицию и play(); на нативе достаточно следующего тика.
    const t = setTimeout(() => {
      try {
        if (Platform.OS === "web" && resumeRef.current > 0) player.currentTime = resumeRef.current;
        if (!pausedRef.current) player.play();
      } catch {
        // ещё не готов
      }
    }, Platform.OS === "web" ? 150 : 0);
    return () => clearTimeout(t);
  }, [player]);
  return (
    <VideoView
      player={player}
      style={{ width: size, height: size }}
      contentFit="cover"
      nativeControls={false}
      allowsPictureInPicture={false}
      // SurfaceView не режется скруглением родителя — только TextureView
      surfaceType="textureView"
      // тапы — родительскому Pressable (PlayerView иначе глотает их сам)
      pointerEvents="none"
    />
  );
}

export function CircleRing({ size, progress, accent, ring = RING }: { size: number; progress: number; accent: string; ring?: number }) {
  const r = size / 2 - ring / 2;
  const c = 2 * Math.PI * r;
  const p = Math.max(0, Math.min(1, progress));
  return (
    <Svg
      width={size}
      height={size}
      pointerEvents="none"
      style={{ position: "absolute", left: 0, top: 0, transform: [{ rotate: "-90deg" }] }}
    >
      <Circle cx={size / 2} cy={size / 2} r={r} stroke="rgba(255,255,255,0.25)" strokeWidth={ring} fill="none" />
      {p > 0 ? (
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={accent}
          strokeWidth={ring}
          fill="none"
          strokeLinecap="round"
          strokeDasharray={`${c} ${c}`}
          strokeDashoffset={c * (1 - p)}
        />
      ) : null}
    </Svg>
  );
}

// noteCircleScroll реэкспортирован для ChatScreen рядом с остальным API стора
export { noteCircleScroll };
