import { createVideoPlayer, VideoPlayer } from "expo-video";
import { useSyncExternalStore } from "react";

// Воспроизведение «кружка» — ОДИН плеер на всё приложение, живёт вне
// компонентов (хозяин 22.12: «остановить», «увеличивается, как в телеге»,
// «ушёл по чату вверх / в другую вкладку — кружок всё равно виден»).
// Плеер создаётся здесь (createVideoPlayer, не хук), а VideoView к нему
// цепляет тот, кому сейчас положено его показывать: кружок в ленте, пока
// он на экране и чат в фокусе, иначе — плавающий кружок CircleFloat над
// навигатором. Одновременно смонтирован ровно один VideoView: оба
// читают один и тот же `floating` из этого стора и перерисовываются в
// одном коммите.

export interface CircleState {
  /** id сообщения (строкой) или null — ничего не играет */
  id: string | null;
  chatId: number | null;
  uri: string | null;
  player: VideoPlayer | null;
  paused: boolean;
  /** 0..1 для ободка */
  progress: number;
  /** последняя позиция, с — веб-VideoView при перемонтировании начинает с 0 */
  time: number;
  /** активный кружок сейчас виден в ленте (меряет сам CircleMessage) */
  inView: boolean;
  /** чат, экран которого сейчас в фокусе навигации */
  focusedChat: number | null;
  /** окно ленты чата в координатах экрана — для замера видимости */
  viewport: { top: number; bottom: number } | null;
  /** растёт на каждый скролл ленты — активный кружок перемеряет себя */
  scrollTick: number;
}

let state: CircleState = {
  id: null,
  chatId: null,
  uri: null,
  player: null,
  paused: false,
  progress: 0,
  time: 0,
  inView: true,
  focusedChat: null,
  viewport: null,
  scrollTick: 0,
};
const subs = new Set<() => void>();
function emit(patch: Partial<CircleState>) {
  state = { ...state, ...patch };
  subs.forEach((f) => f());
}
function subscribe(f: () => void) {
  subs.add(f);
  return () => subs.delete(f);
}
const get = () => state;

export function useCircleState(): CircleState {
  return useSyncExternalStore(subscribe, get, get);
}

/** Кружок играет, но в ленте его не видно → рисуем плавающий. */
export function isCircleFloating(s: CircleState): boolean {
  return !!s.id && !(s.inView && s.focusedChat === s.chatId);
}

let listeners: { remove: () => void }[] = [];

export function playCircle(id: string, chatId: number, uri: string) {
  stopCircle();
  const player = createVideoPlayer({ uri });
  player.loop = false;
  player.timeUpdateEventInterval = 0.2;
  listeners.push(
    player.addListener("timeUpdate", (e) => {
      const d = player.duration;
      emit({ progress: Number.isFinite(d) && d > 0 ? Math.min(1, e.currentTime / d) : 0, time: e.currentTime });
    }),
    player.addListener("playToEnd", () => stopCircle()),
    player.addListener("statusChange", (e) => {
      if (e.status === "error") stopCircle();
    }),
  );
  emit({ id, chatId, uri, player, paused: false, progress: 0, time: 0, inView: true });
  try {
    player.play();
  } catch {
    // веб: до монтирования VideoView play() теряется — дожмёт сам VideoView
  }
}

/** Тап по играющему кружку: пауза ↔ продолжить. */
export function toggleCircle() {
  const p = state.player;
  if (!p) return;
  if (state.paused) {
    p.play();
    emit({ paused: false });
  } else {
    p.pause();
    emit({ paused: true });
  }
}

export function stopCircle() {
  listeners.forEach((l) => l.remove());
  listeners = [];
  const p = state.player;
  if (state.id) emit({ id: null, chatId: null, uri: null, player: null, paused: false, progress: 0, time: 0 });
  if (p) {
    try {
      p.pause();
    } catch {
      // уже освобождён
    }
    // VideoView отцепляется в ближайшем коммите — освобождаем после него
    setTimeout(() => {
      try {
        p.release();
      } catch {
        // уже освобождён
      }
    }, 0);
  }
}

export function setCircleInView(v: boolean) {
  if (state.inView !== v) emit({ inView: v });
}

/** ChatScreen сообщает, в фокусе ли его чат (useIsFocused). */
export function setChatFocused(chatId: number, focused: boolean) {
  if (focused) {
    if (state.focusedChat !== chatId) emit({ focusedChat: chatId });
  } else if (state.focusedChat === chatId) {
    emit({ focusedChat: null });
  }
}

export function setCircleViewport(top: number, bottom: number) {
  const v = state.viewport;
  if (!v || v.top !== top || v.bottom !== bottom) emit({ viewport: { top, bottom } });
}

let lastScroll = 0;
/** Скролл ленты: не чаще раза в 80 мс, и только пока что-то играет. */
export function noteCircleScroll() {
  if (!state.id) return;
  const now = Date.now();
  if (now - lastScroll < 80) return;
  lastScroll = now;
  emit({ scrollTick: state.scrollTick + 1 });
}
