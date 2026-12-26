import { gsap } from 'gsap';
import { Stage } from '../core/stage.js';
import { resolveStageSize, type StageSize } from '../core/size.js';
import type { Scene, Subtitles } from '../core/types.js';
import type { ContinuityDecision, TransitionReport } from '../core/diagnostics.js';
import { captureScene, type SceneSnapshot } from '../core/transition/snapshot.js';
import { playSceneTransition } from '../core/transition/play.js';
import { loadStageFonts } from './fonts.js';

export interface RenderTiming {
  scene?: string;
  /** When rendering a single `scene`, also capture the transition arriving from the prior scene. */
  leadIn?: boolean;
  fps: number;
  hold?: number;
  transitions: boolean;
}

interface BeatRef {
  scene: string;
  beat: string;
}

/** Repeat this frame a fixed number of times or until the current cues have been read.
 * `{ repeat }` extends the already-captured previous frame when no timeline animation is active. */
export type RenderEvent =
  | number
  | 'auto'
  | { repeat: number | 'auto' }
  | { subtitles: Subtitles }
  | { transition: TransitionReport }
  | { begin: BeatRef }
  | { stop: BeatRef & { motionSec: number } };

export interface Renderer {
  size: StageSize;
  scenes: readonly string[];
  frames(timing: RenderTiming): AsyncGenerator<RenderEvent, void>;
}

export type RenderWindow = Window & { __explanimRender?: Renderer };

export type ActiveRange = readonly [start: number, end: number];
const EPS = 1e-6;

/** Collect time intervals where any tween or callback in `timeline` can change the stage. */
export function activeRanges(timeline: gsap.core.Timeline): ActiveRange[] {
  if (typeof timeline.vars?.onUpdate === 'function') return [[0, Infinity]];
  const ranges: ActiveRange[] = [];
  const walk = (item: gsap.core.Animation, offset: number, scale: number) => {
    const start = offset + item.startTime() / scale;
    const total = item.totalDuration();
    const end = Number.isFinite(total) ? start + total / scale : Infinity;
    if ('getChildren' in item && typeof item.getChildren === 'function') {
      const group = item as gsap.core.Timeline;
      if (group.repeat() === 0 && !group.reversed() && typeof group.vars?.onUpdate !== 'function') {
        const inner = scale * (group.timeScale() || 1);
        for (const child of group.getChildren(false, true, true)) walk(child, start, inner);
        return;
      }
    }
    ranges.push([start, end]);
  };
  for (const child of timeline.getChildren(false, true, true)) walk(child, 0, 1);
  return ranges;
}

/** True when any active range overlaps `[prev, next]` (within rounding tolerance). */
export const hasActivity = (ranges: readonly ActiveRange[], prev: number, next: number): boolean =>
  ranges.some(([start, end]) => next >= start - EPS && prev < end + EPS);

function* sample(
  seconds: number,
  hold: number | undefined,
  fps: number,
  paint: (progress: number) => void,
) {
  const count = Math.round(seconds * fps);
  if (!Number.isSafeInteger(count) || count < 0) throw new Error('Invalid video interval');
  // Count back from the label so the router's subframe gaps do not stretch a move.
  for (let remaining = count - 1; remaining > 0; remaining--) {
    paint(1 - remaining / (seconds * fps));
    yield 1;
  }
  // Paint first so even a callback-only beat can supply the text for its own pause.
  paint(1);
  if (hold === undefined) {
    yield 'auto';
  } else {
    const still = Math.round(hold * fps);
    if (!Number.isSafeInteger(still) || still < 0) throw new Error('Invalid video hold');
    if (count || still) yield (count ? 1 : 0) + still;
  }
}

async function ready(root: HTMLElement) {
  const images = Array.from(root.querySelectorAll('img'));
  await Promise.all(images.map((image) => image.decode()));
  // Force layout so newly inserted text starts loading its fonts before we measure a handoff.
  root.getBoundingClientRect();
  await document.fonts.ready;
}

/** Only loaded for ?view=render. Each scene builds once, then advances strictly forward. */
export function mountRenderer(
  host: HTMLElement,
  scenes: readonly Scene[],
  size?: Partial<StageSize>,
) {
  const dimensions = resolveStageSize(size);
  const root = host.querySelector<HTMLElement>('.stage-mount') ?? host;

  async function* frames({
    scene: id,
    leadIn = false,
    fps,
    hold,
    transitions,
  }: RenderTiming): AsyncGenerator<RenderEvent, void> {
    if (new Set(scenes.map((scene) => scene.id)).size !== scenes.length)
      throw new Error('Video scene identities must be unique');
    const selected = id === undefined ? scenes : scenes.filter((scene) => scene.id === id);
    if (!selected.length) throw new Error(id === undefined ? 'Empty deck' : `Unknown scene ${id}`);
    const priorIndex =
      id !== undefined && leadIn && transitions ? scenes.findIndex((s) => s.id === id) - 1 : -1;
    const prior = priorIndex >= 0 ? scenes[priorIndex] : undefined;
    const media = [...(prior ? [prior] : []), ...selected].find((scene) => scene.video);
    if (media)
      throw new Error(`Cannot animate embedded media in ${media.id}. Use a timeline scene.`);
    const scale = Math.min(innerWidth / dimensions.width, innerHeight / dimensions.height);
    root.style.setProperty('--fit', String(scale));
    await loadStageFonts(root);
    let previous: { id: string; board: SceneSnapshot } | undefined;

    if (prior) {
      const prevScene = prior.instantiate?.() ?? prior;
      const prevStage = new Stage(root, false, dimensions);
      const prevTl = gsap.timeline({ paused: true });
      try {
        await prevScene.build({
          tl: prevTl,
          stage: prevStage.ctx(),
          reduced: false,
          onSubtitles: () => {},
        });
        if (!prevTl.paused()) throw new Error('Leave the scene timeline paused during setup');
        await ready(root);
        for (let i = 0; i < prevScene.steps; i++) {
          const to = prevTl.labels[`step${i}`];
          if (!Number.isFinite(to)) throw new Error(`Missing or out-of-order label step${i}`);
          prevTl.time(to, false);
        }
        await ready(root);
        previous = { id: prevScene.id, board: captureScene(prevStage.svg, prevStage.dom) };
      } finally {
        prevTl.kill();
        try {
          prevScene.teardown?.();
        } finally {
          prevStage.destroy();
        }
      }
    }

    for (const [index, definition] of selected.entries()) {
      const scene = definition.instantiate?.() ?? definition;
      const stage = new Stage(root, false, dimensions);
      const tl = gsap.timeline({ paused: true });
      // Follow actual beat callbacks, including beats inside a grouped presenter stop.
      let pending: Subtitles | undefined = false;
      const onSubtitles = (value: Subtitles) => {
        pending = value;
      };
      try {
        await scene.build({
          tl,
          stage: stage.ctx(),
          reduced: false,
          onSubtitles,
        });
        if (!tl.paused()) throw new Error('Leave the scene timeline paused during setup');
        await ready(root);
        if (previous) {
          yield { subtitles: false };
          const decisions: ContinuityDecision[] = [];
          const handoff = playSceneTransition(previous.board, stage.svg, stage.dom, root, 1, (d) =>
            decisions.push(d),
          );
          yield { transition: { from: previous.id, to: scene.id, decisions } };
          previous = undefined;
          try {
            yield* sample(handoff.duration, 0, fps, handoff.sample);
          } finally {
            handoff.finish();
          }
        }
        const active = activeRanges(tl);
        let hasCaptured = false;
        let lastPainted = 0;
        let from = 0;
        for (let i = 0; i < scene.steps; i++) {
          const to = tl.labels[`step${i}`];
          if (!Number.isFinite(to) || to < from)
            throw new Error(`Missing or out-of-order label step${i}`);
          const at = { scene: scene.id, beat: scene.beatNames?.[i] ?? `step${i}` };
          yield { begin: at };
          const seconds = to - from;
          const beatHold = scene.holds?.[i] ?? hold;
          const count = Math.round(seconds * fps);
          if (!Number.isSafeInteger(count) || count < 0) throw new Error('Invalid video interval');
          let idle = 0;
          // Count back from the label so the router's subframe gaps do not stretch a move.
          for (let remaining = count - 1; remaining > 0; remaining--) {
            const t = from + (1 - remaining / (seconds * fps)) * seconds;
            if (!hasCaptured || hasActivity(active, lastPainted, t)) {
              if (idle) {
                yield { repeat: idle };
                idle = 0;
              }
              tl.time(t, false);
              lastPainted = t;
              hasCaptured = true;
              if (pending !== undefined) {
                yield { subtitles: pending };
                pending = undefined;
              }
              yield 1;
            } else {
              idle++;
            }
          }
          if (idle) {
            yield { repeat: idle };
            idle = 0;
          }
          const endDirty = !hasCaptured || count === 0 || hasActivity(active, lastPainted, to);
          if (endDirty) {
            tl.time(to, false);
            lastPainted = to;
          }
          const emitPending = function* () {
            if (pending !== undefined) {
              yield { subtitles: pending };
              pending = undefined;
            }
          };
          if (beatHold === undefined) {
            yield* emitPending();
            if (endDirty) hasCaptured = true;
            yield endDirty ? 'auto' : { repeat: 'auto' };
          } else {
            const still = Math.round(beatHold * fps);
            if (!Number.isSafeInteger(still) || still < 0) throw new Error('Invalid video hold');
            const copies = (count ? 1 : 0) + still;
            if (copies) {
              yield* emitPending();
              if (endDirty) hasCaptured = true;
              yield endDirty ? copies : { repeat: copies };
            }
          }
          yield { stop: { ...at, motionSec: seconds } };
          from = to;
        }
        if (transitions && index < selected.length - 1)
          previous = { id: scene.id, board: captureScene(stage.svg, stage.dom) };
      } catch (error) {
        throw new Error(`Rendering ${scene.id} at ${tl.time()}s failed. ${error}`, {
          cause: error,
        });
      } finally {
        tl.kill();
        try {
          scene.teardown?.();
        } finally {
          stage.destroy();
        }
      }
    }
  }

  (window as RenderWindow).__explanimRender = {
    size: dimensions,
    scenes: scenes.map((scene) => scene.id),
    frames,
  };
}
