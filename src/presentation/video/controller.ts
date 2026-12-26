import type { SceneVideo } from '../../core/media.js';
import { validVideoAction, type VideoAction, type VideoState, type VideoStatus } from './state.js';

export interface VideoDefinition {
  scene: string;
  title: string;
  video: SceneVideo;
}
export interface VideoPlayer {
  play(): void | Promise<void>;
  pause(): void;
  restart(): void;
  mute(muted: boolean): void;
  destroy(): void;
}
export interface VideoPlayerEvents {
  status(status: VideoStatus): void;
  muted(muted: boolean): void;
}
export type VideoPlayerFactory = (
  definition: VideoDefinition,
  events: VideoPlayerEvents,
  signal: AbortSignal,
) => Promise<VideoPlayer>;

/** Owns pending autoplay and cancellation; late player callbacks cannot revive a departed slide. */
export function createVideoController(
  load: VideoPlayerFactory,
  changed: (state?: VideoState) => void,
) {
  let current: VideoDefinition | undefined;
  let state: VideoState | undefined;
  let player: VideoPlayer | undefined;
  let pending: AbortController | undefined;
  let generation = 0;
  let wanted = false;
  let restart = false;
  let loadFailed = false;
  const update = (patch: Partial<VideoState>) => {
    if (!state) return;
    const next = { ...state, ...patch };
    if (JSON.stringify(next) === JSON.stringify(state)) return;
    state = next;
    changed({ ...state });
  };
  const play = () => {
    if (!player) return;
    const turn = generation;
    try {
      Promise.resolve(player.play()).catch((error: unknown) => {
        if (turn !== generation || !wanted) return;
        if ((error as { name?: string })?.name === 'AbortError') return;
        update({
          status: (error as { name?: string })?.name === 'NotAllowedError' ? 'blocked' : 'error',
        });
      });
    } catch {
      if (turn === generation) update({ status: 'error' });
    }
  };
  const clear = () => {
    generation++;
    pending?.abort();
    pending = undefined;
    player?.destroy();
    player = undefined;
    loadFailed = false;
    current = undefined;
    state = undefined;
  };
  const select = (definition?: VideoDefinition, force = false) => {
    if (!force && definition?.scene === current?.scene) return;
    clear();
    if (!definition) {
      changed(undefined);
      return;
    }
    current = definition;
    wanted = definition.video.autoplay ?? true;
    restart = false;
    state = {
      scene: definition.scene,
      title: definition.title,
      source: definition.video.source,
      startSeconds: definition.video.startSeconds ?? 0,
      status: 'loading',
      muted: definition.video.muted ?? true,
    };
    changed({ ...state });
    const turn = generation;
    const abort = new AbortController();
    pending = abort;
    void load(
      definition,
      {
        status: (status) => {
          if (turn === generation) update({ status });
        },
        muted: (muted) => {
          if (turn === generation) update({ muted });
        },
      },
      abort.signal,
    ).then(
      (next) => {
        if (turn !== generation) {
          next.destroy();
          return;
        }
        loadFailed = false;
        player = next;
        next.mute(state!.muted);
        if (restart) next.restart();
        if (wanted) play();
        else {
          next.pause();
          update({ status: 'paused' });
        }
      },
      (error: unknown) => {
        if (turn === generation) {
          if ((error as { name?: string })?.name !== 'AbortError') {
            loadFailed = true;
            update({ status: 'error' });
          }
        }
      },
    );
  };
  return {
    select,
    snapshot: () => (state ? { ...state } : undefined),
    dispatch(action: VideoAction): boolean {
      if (!current || !state || !validVideoAction(action)) return false;
      if (action.type === 'mute') {
        update({ muted: action.muted });
        player?.mute(action.muted);
      } else if (action.type === 'pause') {
        wanted = false;
        player?.pause();
        if (!loadFailed) update({ status: 'paused' });
      } else {
        if (state.status === 'error' || (loadFailed && !player)) select(current, true);
        wanted = true;
        if (action.type === 'restart') {
          restart = true;
          player?.restart();
        }
        play();
      }
      return true;
    },
    destroy() {
      clear();
      changed(undefined);
    },
  };
}
